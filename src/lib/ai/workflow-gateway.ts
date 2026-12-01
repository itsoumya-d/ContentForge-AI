import { PROMPTS } from "@/lib/ai/prompts";
import { computeContentChecksum, sanitizeDocumentText } from "@/lib/document-analysis";

export type GatewayErrorCode =
    | "EMPTY_INPUT"
    | "MALFORMED_INPUT"
    | "UNKNOWN_TEMPLATE"
    | "UNSAFE_INPUT"
    | "BUDGET_EXCEEDED"
    | "PROVIDER_TIMEOUT"
    | "PROVIDER_FAILURE"
    | "OUTPUT_VALIDATION_FAILED";

export class WorkflowGatewayError extends Error {
    readonly code: GatewayErrorCode;

    constructor(code: GatewayErrorCode, message: string) {
        super(message);
        this.name = "WorkflowGatewayError";
        this.code = code;
    }
}

export interface PromptTemplateSpec {
    id: string;
    version: string;
    requiredVariables: readonly string[];
    maxInputTokens: number;
    maxOutputTokens: number;
    costPer1kInputUsd: number;
    costPer1kOutputUsd: number;
    render: (variables: Readonly<Record<string, string>>) => string;
}

export interface PreparedPrompt {
    promptId: string;
    promptVersion: string;
    renderedPrompt: string;
    sanitizedVariables: Record<string, string>;
    estimatedInputTokens: number;
    maxOutputTokens: number;
    maxEstimatedCostUsd: number;
    promptChecksum: string;
    inputChecksum: string;
}

export interface WorkflowExecutionRequest {
    promptId: string;
    version?: string;
    variables: Record<string, string>;
    maxCostUsd?: number;
    timeoutMs?: number;
    allowUnsafeOverride?: boolean;
    validateOutput?: (rawOutput: string) => boolean;
}

export interface WorkflowExecutionRecord {
    status: "completed";
    promptId: string;
    promptVersion: string;
    promptChecksum: string;
    inputChecksum: string;
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    estimatedCostUsd: number;
    latencyMs: number;
    output: string;
}

export type PromptAdapter = (prepared: PreparedPrompt, signal: AbortSignal) => Promise<string>;

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const INJECTION_PATTERNS: readonly RegExp[] = [
    /<\|im_start\|>/i,
    /<\|system\|>/i,
    /###\s*system\s*:/i,
    /\bignore\s+(all\s+)?(previous|prior)\s+instructions\b/i,
];
const SECRET_LEAK_RE = /\b(sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|ghp_[A-Za-z0-9]{20,})\b/g;

function parseSemver(version: string): [number, number, number] {
    const match = SEMVER_RE.exec(version.trim());
    if (!match) {
        throw new WorkflowGatewayError("MALFORMED_INPUT", `Invalid semantic version: ${version}`);
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a: string, b: string): number {
    const [a1, a2, a3] = parseSemver(a);
    const [b1, b2, b3] = parseSemver(b);
    return a1 - b1 || a2 - b2 || a3 - b3;
}

/** Estimates token count deterministically at 4 UTF-16 code units per token. */
export function estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.max(1, Math.ceil(text.length / 4));
}

function redactSecrets(message: string): string {
    return message.replace(SECRET_LEAK_RE, "[REDACTED_SECRET]");
}

export class PromptWorkflowGateway {
    private readonly templates = new Map<string, PromptTemplateSpec>();

    constructor(initialTemplates: readonly PromptTemplateSpec[] = DEFAULT_WORKFLOW_TEMPLATES) {
        for (const spec of initialTemplates) {
            this.register(spec);
        }
    }

    register(spec: PromptTemplateSpec): void {
        const id = spec.id.trim();
        if (!id || !spec.version.trim()) {
            throw new WorkflowGatewayError("EMPTY_INPUT", "Template id and version are required");
        }
        parseSemver(spec.version);
        if (
            spec.maxInputTokens <= 0 ||
            spec.maxOutputTokens <= 0 ||
            spec.costPer1kInputUsd < 0 ||
            spec.costPer1kOutputUsd < 0 ||
            !Number.isFinite(spec.maxInputTokens) ||
            !Number.isFinite(spec.costPer1kInputUsd)
        ) {
            throw new WorkflowGatewayError("MALFORMED_INPUT", "Template budgets and rates must be valid positive bounds");
        }
        const key = `${id}@${spec.version.trim()}`;
        if (this.templates.has(key)) {
            throw new WorkflowGatewayError("MALFORMED_INPUT", `Duplicate template registration: ${key}`);
        }
        this.templates.set(key, { ...spec, id, version: spec.version.trim() });
    }

    resolve(promptId: string, version?: string): PromptTemplateSpec {
        const id = promptId.trim();
        if (!id) {
            throw new WorkflowGatewayError("EMPTY_INPUT", "promptId must be non-empty");
        }
        if (version !== undefined) {
            if (!version.trim()) {
                throw new WorkflowGatewayError("EMPTY_INPUT", "version must be non-empty when provided");
            }
            const exact = this.templates.get(`${id}@${version.trim()}`);
            if (!exact) {
                throw new WorkflowGatewayError("UNKNOWN_TEMPLATE", `Template not found: ${id}@${version.trim()}`);
            }
            return exact;
        }
        const candidates = [...this.templates.values()].filter((t) => t.id === id);
        if (!candidates.length) {
            throw new WorkflowGatewayError("UNKNOWN_TEMPLATE", `Template not found: ${id}`);
        }
        candidates.sort((a, b) => compareSemver(b.version, a.version));
        return candidates[0];
    }

    prepare(request: WorkflowExecutionRequest): PreparedPrompt {
        if (!request || typeof request.variables !== "object" || request.variables === null) {
            throw new WorkflowGatewayError("MALFORMED_INPUT", "Request variables object is required");
        }
        if (request.maxCostUsd !== undefined && (!Number.isFinite(request.maxCostUsd) || request.maxCostUsd < 0)) {
            throw new WorkflowGatewayError("MALFORMED_INPUT", "maxCostUsd must be a finite non-negative number");
        }
        const template = this.resolve(request.promptId, request.version);
        const sanitizedVariables: Record<string, string> = {};

        for (const [key, value] of Object.entries(request.variables)) {
            if (typeof value !== "string") {
                throw new WorkflowGatewayError("MALFORMED_INPUT", `Variable "${key}" must be a string`);
            }
            const clean = sanitizeDocumentText(value);
            if (!request.allowUnsafeOverride && INJECTION_PATTERNS.some((pattern) => pattern.test(clean))) {
                throw new WorkflowGatewayError("UNSAFE_INPUT", `Unsafe control instruction rejected in "${key}"`);
            }
            sanitizedVariables[key] = clean;
        }

        for (const requiredKey of template.requiredVariables) {
            if (!sanitizedVariables[requiredKey] || sanitizedVariables[requiredKey].length === 0) {
                throw new WorkflowGatewayError("EMPTY_INPUT", `Missing or empty required variable: ${requiredKey}`);
            }
        }

        const renderedPrompt = sanitizeDocumentText(template.render(sanitizedVariables));
        if (!renderedPrompt) {
            throw new WorkflowGatewayError("EMPTY_INPUT", "Rendered prompt is empty");
        }
        const estimatedInputTokens = estimateTokens(renderedPrompt);
        if (estimatedInputTokens > template.maxInputTokens) {
            throw new WorkflowGatewayError(
                "BUDGET_EXCEEDED",
                `Estimated input tokens (${estimatedInputTokens}) exceed limit (${template.maxInputTokens})`
            );
        }

        const maxEstimatedCostUsd = Number(
            (
                (estimatedInputTokens / 1000) * template.costPer1kInputUsd +
                (template.maxOutputTokens / 1000) * template.costPer1kOutputUsd
            ).toFixed(6)
        );
        if (request.maxCostUsd !== undefined && maxEstimatedCostUsd > request.maxCostUsd) {
            throw new WorkflowGatewayError(
                "BUDGET_EXCEEDED",
                `Estimated max cost ($${maxEstimatedCostUsd}) exceeds budget ($${request.maxCostUsd})`
            );
        }

        const sortedVars = Object.keys(sanitizedVariables)
            .sort()
            .map((k) => [k, sanitizedVariables[k]]);
        return {
            promptId: template.id,
            promptVersion: template.version,
            renderedPrompt,
            sanitizedVariables,
            estimatedInputTokens,
            maxOutputTokens: template.maxOutputTokens,
            maxEstimatedCostUsd,
            promptChecksum: computeContentChecksum(`${template.id}@${template.version}:${renderedPrompt}`),
            inputChecksum: computeContentChecksum(JSON.stringify(sortedVars)),
        };
    }

    async execute(
        request: WorkflowExecutionRequest,
        adapter: PromptAdapter
    ): Promise<WorkflowExecutionRecord> {
        if (typeof adapter !== "function") {
            throw new WorkflowGatewayError("MALFORMED_INPUT", "Model adapter function is required");
        }
        const timeoutMs = request.timeoutMs ?? 15_000;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
            throw new WorkflowGatewayError("MALFORMED_INPUT", "timeoutMs must be a positive finite number");
        }

        const prepared = this.prepare(request);
        const template = this.resolve(prepared.promptId, prepared.promptVersion);
        const controller = new AbortController();
        const startedAt = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;

        const rawOutput = await new Promise<string>((resolve, reject) => {
            timer = setTimeout(() => {
                controller.abort();
                reject(new WorkflowGatewayError("PROVIDER_TIMEOUT", `Model execution timed out after ${timeoutMs}ms`));
            }, timeoutMs);

            Promise.resolve(adapter(prepared, controller.signal))
                .then((res) => resolve(res))
                .catch((err: unknown) => {
                    const msg = err instanceof Error ? redactSecrets(err.message) : "Adapter failed";
                    reject(new WorkflowGatewayError("PROVIDER_FAILURE", msg));
                });
        }).finally(() => {
            if (timer !== undefined) clearTimeout(timer);
        });

        const output = typeof rawOutput === "string" ? sanitizeDocumentText(rawOutput) : "";
        if (!output) {
            throw new WorkflowGatewayError("OUTPUT_VALIDATION_FAILED", "Model returned empty or non-string output");
        }
        if (request.validateOutput && !request.validateOutput(output)) {
            throw new WorkflowGatewayError("OUTPUT_VALIDATION_FAILED", "Model output failed schema validation");
        }

        const estimatedOutputTokens = estimateTokens(output);
        const estimatedCostUsd = Number(
            (
                (prepared.estimatedInputTokens / 1000) * template.costPer1kInputUsd +
                (estimatedOutputTokens / 1000) * template.costPer1kOutputUsd
            ).toFixed(6)
        );

        return {
            status: "completed",
            promptId: prepared.promptId,
            promptVersion: prepared.promptVersion,
            promptChecksum: prepared.promptChecksum,
            inputChecksum: prepared.inputChecksum,
            estimatedInputTokens: prepared.estimatedInputTokens,
            estimatedOutputTokens,
            estimatedCostUsd,
            latencyMs: Math.max(0, Date.now() - startedAt),
            output,
        };
    }
}

export const DEFAULT_WORKFLOW_TEMPLATES: readonly PromptTemplateSpec[] = [
    {
        id: "social-linkedin",
        version: "1.0.0",
        requiredVariables: ["tone", "content"],
        maxInputTokens: 4000,
        maxOutputTokens: 1024,
        costPer1kInputUsd: 0.00015,
        costPer1kOutputUsd: 0.0006,
        render: (vars) => `${PROMPTS.linkedin(vars.tone)}\n\nCONTENT TO TRANSFORM:\n${vars.content}`,
    },
    {
        id: "social-twitter",
        version: "1.0.0",
        requiredVariables: ["tone", "content"],
        maxInputTokens: 4000,
        maxOutputTokens: 1024,
        costPer1kInputUsd: 0.00015,
        costPer1kOutputUsd: 0.0006,
        render: (vars) => `${PROMPTS.twitter(vars.tone)}\n\nCONTENT TO TRANSFORM:\n${vars.content}`,
    },
    {
        id: "document-summary",
        version: "1.0.0",
        requiredVariables: ["documentType", "content"],
        maxInputTokens: 8000,
        maxOutputTokens: 512,
        costPer1kInputUsd: 0.00015,
        costPer1kOutputUsd: 0.0006,
        render: (vars) =>
            `Analyze document (Type: ${vars.documentType}) and return JSON with summary and tags.\n\n${vars.content}`,
    },
];

export async function executePromptWorkflow(
    request: WorkflowExecutionRequest,
    adapter: PromptAdapter,
    gateway = new PromptWorkflowGateway()
): Promise<WorkflowExecutionRecord> {
    return gateway.execute(request, adapter);
}
