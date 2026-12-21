import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  verifyContent,
  type ContentPayload,
  type VerificationResult,
} from "../../src/lib/verify";

export const VALID_SURFACE_COMPONENTS = [
  "button",
  "card",
  "form",
  "modal",
  "table",
  "input",
  "chart",
] as const;

export type SurfaceComponentType = (typeof VALID_SURFACE_COMPONENTS)[number];

export type SurfaceBridgeErrorCode = "EMPTY_INPUT" | "MALFORMED_INPUT" | "CLI_FAILURE";

export class SurfaceKaryaBridgeError extends Error {
  constructor(
    public readonly code: SurfaceBridgeErrorCode,
    message: string
  ) {
    super(`${code}: ${message}`);
    this.name = "SurfaceKaryaBridgeError";
  }
}

export interface ContentSurfaceInput {
  surfaceId: string;
  componentType: SurfaceComponentType;
  title: string;
  confidenceScore: number;
  content: ContentPayload;
  props: Record<string, unknown>;
}

export interface SurfaceEnvelope {
  surface_id: string;
  component_type: SurfaceComponentType;
  status: "ready" | "blocked";
  title: string;
  confidence_score: number;
  props: Record<string, unknown>;
}

export interface SurfaceCliVerdict {
  score: number;
  threshold: number;
  passed: boolean;
  rawExitCode: number;
}

export interface SurfaceCliExecOutput {
  exitCode: number;
  stdout: string;
}

export type SurfaceKaryaCliRunner = (
  envelope: SurfaceEnvelope
) => SurfaceCliExecOutput;

export interface SurfaceBridgeItemResult {
  surfaceId: string;
  outcome: "approved" | "held" | "failed";
  envelope: SurfaceEnvelope;
  contentScore: number;
  surfaceScore: number;
}

export interface SurfaceBatchReport {
  totalItems: number;
  approvedCount: number;
  heldCount: number;
  failedCount: number;
  results: SurfaceBridgeItemResult[];
}

const VALID_COMPONENT_SET = new Set<string>(VALID_SURFACE_COMPONENTS);
const UNSAFE_PROP_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]+/g;

function cleanTitle(raw: string): string {
  return raw.replace(CONTROL_CHAR_RE, " ").replace(/\s+/g, " ").trim();
}

function sanitizeProps(raw: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SurfaceKaryaBridgeError(
      "MALFORMED_INPUT",
      "props must be a plain object dictionary"
    );
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!UNSAFE_PROP_KEYS.has(key)) {
      clean[key] = raw[key];
    }
  }
  return clean;
}

export function buildSurfaceEnvelope(
  item: ContentSurfaceInput,
  verification?: VerificationResult
): SurfaceEnvelope {
  if (!item || typeof item !== "object") {
    throw new SurfaceKaryaBridgeError("EMPTY_INPUT", "surface item is required");
  }
  if (typeof item.surfaceId !== "string" || !item.surfaceId.trim()) {
    throw new SurfaceKaryaBridgeError("EMPTY_INPUT", "surfaceId must be non-empty");
  }
  const title = typeof item.title === "string" ? cleanTitle(item.title) : "";
  if (!title) {
    throw new SurfaceKaryaBridgeError("EMPTY_INPUT", "title must be non-empty");
  }
  if (!VALID_COMPONENT_SET.has(item.componentType)) {
    throw new SurfaceKaryaBridgeError(
      "MALFORMED_INPUT",
      `componentType '${String(item.componentType)}' is outside the supported surface catalog`
    );
  }
  if (
    typeof item.confidenceScore !== "number" ||
    !Number.isFinite(item.confidenceScore) ||
    item.confidenceScore < 0 ||
    item.confidenceScore > 1
  ) {
    throw new SurfaceKaryaBridgeError(
      "MALFORMED_INPUT",
      "confidenceScore must be a finite number within [0.0, 1.0]"
    );
  }

  const contentCheck = verification ?? verifyContent(item.content ?? {});
  const props = sanitizeProps(item.props);
  props.contentforge_score = contentCheck.score;
  props.contentforge_passed = contentCheck.passed;

  return {
    surface_id: item.surfaceId.trim(),
    component_type: item.componentType,
    status: contentCheck.passed ? "ready" : "blocked",
    title,
    confidence_score: item.confidenceScore,
    props,
  };
}

export function runSurfaceKaryaPythonCli(
  envelope: SurfaceEnvelope,
  pythonBin = "python3"
): SurfaceCliExecOutput {
  const dir = mkdtempSync(join(tmpdir(), "cf-surface-karya-"));
  const filePath = join(dir, "envelope.json");
  try {
    writeFileSync(filePath, `${JSON.stringify(envelope, null, 2)}\n`, "utf-8");
    const env = { ...process.env };
    if (process.env.SURFACE_KARYA_PYTHONPATH) {
      env.PYTHONPATH = process.env.SURFACE_KARYA_PYTHONPATH;
    }
    const stdout = execFileSync(
      pythonBin,
      ["-m", "surface_karya.cli", "verify", filePath],
      { encoding: "utf-8", env, timeout: 10000 }
    );
    return { exitCode: 0, stdout };
  } catch (err) {
    const execErr = err as {
      status?: number;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const stdout =
      typeof execErr.stdout === "string"
        ? execErr.stdout
        : execErr.stdout?.toString("utf-8") ?? "";
    if (execErr.status === 1 && stdout.trim()) {
      return { exitCode: 1, stdout };
    }
    const stderr =
      typeof execErr.stderr === "string"
        ? execErr.stderr
        : execErr.stderr?.toString("utf-8") ?? execErr.message ?? "unknown error";
    return { exitCode: execErr.status ?? 127, stdout: stdout || stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function verifySurfaceWithCli(
  envelope: SurfaceEnvelope,
  runner: SurfaceKaryaCliRunner = (env) => runSurfaceKaryaPythonCli(env)
): SurfaceCliVerdict {
  const execResult = runner(envelope);
  if (execResult.exitCode !== 0 && execResult.exitCode !== 1) {
    throw new SurfaceKaryaBridgeError(
      "CLI_FAILURE",
      `surface_karya CLI exited with ${execResult.exitCode}; install surface-karya or set SURFACE_KARYA_PYTHONPATH. Output: ${execResult.stdout.slice(0, 160)}`
    );
  }
  let parsed: { score?: unknown; threshold?: unknown; passed?: unknown };
  try {
    parsed = JSON.parse(execResult.stdout) as {
      score?: unknown;
      threshold?: unknown;
      passed?: unknown;
    };
  } catch {
    throw new SurfaceKaryaBridgeError(
      "CLI_FAILURE",
      "surface_karya CLI returned malformed JSON output"
    );
  }
  if (typeof parsed.score !== "number" || typeof parsed.passed !== "boolean") {
    throw new SurfaceKaryaBridgeError(
      "CLI_FAILURE",
      "surface_karya CLI JSON missing numeric 'score' or boolean 'passed'"
    );
  }
  return {
    score: parsed.score,
    threshold: typeof parsed.threshold === "number" ? parsed.threshold : 80,
    passed: parsed.passed,
    rawExitCode: execResult.exitCode,
  };
}

export function evaluateContentSurfaceBatch(
  items: readonly ContentSurfaceInput[],
  runner?: SurfaceKaryaCliRunner
): SurfaceBatchReport {
  if (!Array.isArray(items) || items.length === 0) {
    throw new SurfaceKaryaBridgeError("EMPTY_INPUT", "items batch must be non-empty");
  }

  let approvedCount = 0;
  let heldCount = 0;
  let failedCount = 0;
  const results: SurfaceBridgeItemResult[] = [];

  for (const item of items) {
    const contentVerdict = verifyContent(item.content ?? {});
    const envelope = buildSurfaceEnvelope(item, contentVerdict);
    const surfaceVerdict = verifySurfaceWithCli(envelope, runner);

    let outcome: "approved" | "held" | "failed";
    if (envelope.status === "blocked") {
      outcome = "held";
      heldCount += 1;
    } else if (surfaceVerdict.passed) {
      outcome = "approved";
      approvedCount += 1;
    } else {
      outcome = "failed";
      failedCount += 1;
    }

    results.push({
      surfaceId: envelope.surface_id,
      outcome,
      envelope,
      contentScore: contentVerdict.score,
      surfaceScore: surfaceVerdict.score,
    });
  }

  return {
    totalItems: items.length,
    approvedCount,
    heldCount,
    failedCount,
    results,
  };
}
