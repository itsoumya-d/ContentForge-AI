import { createHash } from "node:crypto";

export interface LegalDocumentInput {
  documentId: string;
  title: string;
  jurisdiction?: string;
  content: string;
  requiredClauses?: string[];
}

export interface ClauseMatch {
  clauseName: string;
  found: boolean;
  preview?: string;
  matchedLine?: number;
}

export interface RedactionViolation {
  category: "email" | "phone" | "tax_id" | "secret_key" | "payment_card";
  tokenPreview: string;
  lineNumber: number;
}

export interface LegalComplianceResult {
  documentId: string;
  status: "compliant" | "requires_review" | "rejected";
  score: number;
  passed: boolean;
  clauses: ClauseMatch[];
  violations: RedactionViolation[];
  auditChecksum: string;
  verifiedAt: string;
  error?: string;
}

export interface ValidatorOptions {
  minScoreThreshold?: number;
  strictRedaction?: boolean;
}

const DEFAULT_CLAUSE_PATTERNS: Record<string, RegExp> = {
  confidentiality: /(?:confidentiality|non-disclosure|proprietary\s+information)/i,
  governing_law: /(?:governing\s+law|jurisdiction|laws\s+of)/i,
  dispute_resolution: /(?:dispute\s+resolution|arbitration|mediation|litigation)/i,
  limitation_of_liability: /(?:limitation\s+of\s+liability|indirect\s+or\s+consequential|aggregate\s+liability)/i,
  termination: /(?:termination\s+for\s+convenience|notice\s+of\s+termination|immediate\s+termination)/i,
};

const REDACTION_PATTERNS: Array<{ category: RedactionViolation["category"]; regex: RegExp }> = [
  { category: "email", regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/ },
  { category: "phone", regex: /(?:\+?64|0064|0)\s*(?:[2-9]\d{1,2}|[3-9])\s*\d{3,4}\s*\d{3,4}\b/ },
  { category: "tax_id", regex: /\b(?:IRD|TAX|GST)[-\s:]*(?:\d{2,3}[-\s]?\d{3}[-\s]?\d{3})\b/i },
  { category: "secret_key", regex: /\b(?:sk_live[a-zA-Z0-9_]*|azure_key[a-zA-Z0-9_]*|bearer\s+[a-zA-Z0-9_\-\.]{16,}|ghp_[a-zA-Z0-9]{36})\b/i },
  { category: "payment_card", regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/ },
];

export class LegalComplianceValidator {
  private readonly minScore: number;
  private readonly strict: boolean;

  constructor(options: ValidatorOptions = {}) {
    this.minScore = options.minScoreThreshold ?? 80;
    this.strict = options.strictRedaction ?? true;
  }

  public verify(input: LegalDocumentInput): LegalComplianceResult {
    const verifiedAt = new Date().toISOString();

    if (!input || typeof input !== "object") {
      return this.rejectResult("unknown", "Invalid payload: document input must be an object", verifiedAt);
    }

    if (!input.documentId || typeof input.documentId !== "string" || !input.documentId.trim()) {
      return this.rejectResult("unknown", "Invalid input: documentId must be a non-empty string", verifiedAt);
    }

    if (typeof input.content !== "string" || !input.content.trim()) {
      return this.rejectResult(input.documentId, "Invalid input: document content cannot be empty", verifiedAt);
    }

    const lines = input.content.split(/\r?\n/);
    const violations: RedactionViolation[] = [];

    lines.forEach((line, index) => {
      for (const pattern of REDACTION_PATTERNS) {
        const match = line.match(pattern.regex);
        if (match) {
          const raw = match[0];
          const masked = raw.length > 4 ? `${raw.slice(0, 2)}***${raw.slice(-2)}` : "***";
          violations.push({
            category: pattern.category,
            tokenPreview: masked,
            lineNumber: index + 1,
          });
        }
      }
    });

    const targetClauses = input.requiredClauses && Array.isArray(input.requiredClauses) && input.requiredClauses.length > 0
      ? input.requiredClauses.filter(c => typeof c === "string" && c.trim().length > 0)
      : Object.keys(DEFAULT_CLAUSE_PATTERNS);

    const clauses: ClauseMatch[] = targetClauses.map((clauseName) => {
      const normalizedKey = clauseName.toLowerCase().replace(/[-\s]/g, "_");
      const pattern = DEFAULT_CLAUSE_PATTERNS[normalizedKey] || new RegExp(clauseName, "i");

      let found = false;
      let preview: string | undefined;
      let matchedLine: number | undefined;

      for (let i = 0; i < lines.length; i++) {
        if (pattern.test(lines[i])) {
          found = true;
          preview = lines[i].trim().slice(0, 120);
          matchedLine = i + 1;
          break;
        }
      }

      return { clauseName, found, preview, matchedLine };
    });

    const foundClausesCount = clauses.filter((c) => c.found).length;
    const clauseScore = targetClauses.length > 0 ? (foundClausesCount / targetClauses.length) * 70 : 70;
    const redactionPenalty = violations.length * (this.strict ? 25 : 15);
    const baseScore = Math.max(0, Math.min(100, Math.round(clauseScore + 30 - redactionPenalty)));

    let status: LegalComplianceResult["status"] = "compliant";
    if (violations.length > 0 && this.strict) {
      status = "requires_review";
    } else if (baseScore < this.minScore) {
      status = "requires_review";
    }

    const passed = baseScore >= this.minScore && (this.strict ? violations.length === 0 : true);
    if (!passed && status === "compliant") {
      status = "requires_review";
    }

    const auditHash = createHash("sha256")
      .update(JSON.stringify({
        id: input.documentId,
        contentLen: input.content.length,
        score: baseScore,
        violationsCount: violations.length,
        clauses: clauses.map(c => ({ name: c.clauseName, found: c.found })),
      }))
      .digest("hex");

    return {
      documentId: input.documentId,
      status,
      score: baseScore,
      passed,
      clauses,
      violations,
      auditChecksum: auditHash,
      verifiedAt,
    };
  }

  private rejectResult(documentId: string, error: string, verifiedAt: string): LegalComplianceResult {
    const auditHash = createHash("sha256").update(JSON.stringify({ documentId, error })).digest("hex");
    return {
      documentId,
      status: "rejected",
      score: 0,
      passed: false,
      clauses: [],
      violations: [],
      auditChecksum: auditHash,
      verifiedAt,
      error,
    };
  }
}

export function verifyLegalDocumentCompliance(
  input: LegalDocumentInput,
  options?: ValidatorOptions
): LegalComplianceResult {
  const validator = new LegalComplianceValidator(options);
  return validator.verify(input);
}
