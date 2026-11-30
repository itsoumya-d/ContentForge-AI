import { describe, expect, it } from "vitest";
import {
  LegalComplianceValidator,
  verifyLegalDocumentCompliance,
  type LegalDocumentInput,
} from "@/lib/legal-compliance-redaction";

describe("Legal & Enterprise Document Compliance and Redaction Engine", () => {
  const sampleCompliantContract: LegalDocumentInput = {
    documentId: "DOC-CTR-2026-001",
    title: "Master Enterprise Services Agreement",
    jurisdiction: "New Zealand",
    content: `
1. CONFIDENTIALITY AND PROPRIETARY INFORMATION
Each party agrees that all confidential information disclosed shall remain proprietary.

2. GOVERNING LAW AND JURISDICTION
This agreement is governed by the laws of New Zealand, and both parties submit to the exclusive jurisdiction.

3. DISPUTE RESOLUTION AND MEDIATION
Any dispute arising under this agreement shall be submitted to binding arbitration or mediation.

4. LIMITATION OF LIABILITY
Neither party shall be liable for indirect or consequential loss. Aggregate liability is capped at fees paid.

5. TERMINATION FOR CONVENIENCE
Either party may issue a notice of termination with thirty days written notice.
    `.trim(),
  };

  it("verifies normal contract with complete clauses and clean redaction", () => {
    const result = verifyLegalDocumentCompliance(sampleCompliantContract);

    expect(result.status).toBe("compliant");
    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
    expect(result.violations).toHaveLength(0);
    expect(result.clauses.every((c) => c.found)).toBe(true);
    expect(result.auditChecksum).toHaveLength(64);
  });

  it("rejects empty document content with explicit invalid input error", () => {
    const emptyDoc: LegalDocumentInput = {
      documentId: "DOC-EMPTY-001",
      title: "Blank Agreement",
      content: "   \n\t   ",
    };

    const result = verifyLegalDocumentCompliance(emptyDoc);

    expect(result.status).toBe("rejected");
    expect(result.passed).toBe(false);
    expect(result.score).toBe(0);
    expect(result.error).toMatch(/empty/i);
    expect(result.auditChecksum).toHaveLength(64);
  });

  it("handles malformed input payload and invalid object structure gracefully", () => {
    // @ts-expect-error test malformed non-object input
    const resultNull = verifyLegalDocumentCompliance(null);
    expect(resultNull.status).toBe("rejected");
    expect(resultNull.error).toMatch(/invalid payload/i);

    // @ts-expect-error test empty documentId
    const resultNoId = verifyLegalDocumentCompliance({ content: "valid content" });
    expect(resultNoId.status).toBe("rejected");
    expect(resultNoId.error).toMatch(/documentId/i);
  });

  it("evaluates boundary score at exact minimum passing threshold cutoff", () => {
    const validator80 = new LegalComplianceValidator({ minScoreThreshold: 80, strictRedaction: false });

    // 4 out of 5 default clauses present -> clauseScore = (4/5)*70 = 56 + 30 = 86 (>= 80 passes)
    const partialDoc: LegalDocumentInput = {
      documentId: "DOC-BOUND-001",
      title: "Partial Agreement",
      content: `
1. CONFIDENTIALITY: Proprietary information shall be protected.
2. GOVERNING LAW: Laws of New Zealand apply.
3. DISPUTE RESOLUTION: Resolved via arbitration.
4. TERMINATION: Notice of termination in writing.
      `.trim(),
    };

    const res86 = validator80.verify(partialDoc);
    expect(res86.score).toBe(86);
    expect(res86.passed).toBe(true);

    // Set threshold to 90 -> score 86 falls below boundary
    const validator90 = new LegalComplianceValidator({ minScoreThreshold: 90 });
    const resUnderBoundary = validator90.verify(partialDoc);
    expect(resUnderBoundary.passed).toBe(false);
    expect(resUnderBoundary.status).toBe("requires_review");
  });

  it("fails compliance check when unredacted tax IDs and private credentials leak", () => {
    const leakingDoc: LegalDocumentInput = {
      documentId: "DOC-LEAK-001",
      title: "Unsanitized Contract Draft",
      content: `
CONFIDENTIALITY: Information is private.
Client contact: legal.counsel@enterprise-partner.co.nz
Client New Zealand IRD number: IRD 123-456-789
API connection credentials: sk_live_99887766554433221100
      `.trim(),
    };

    const result = verifyLegalDocumentCompliance(leakingDoc, { strictRedaction: true });

    expect(result.status).toBe("requires_review");
    expect(result.passed).toBe(false);
    expect(result.violations.length).toBeGreaterThanOrEqual(3);

    const categories = result.violations.map((v) => v.category);
    expect(categories).toContain("email");
    expect(categories).toContain("tax_id");
    expect(categories).toContain("secret_key");

    for (const v of result.violations) {
      expect(v.tokenPreview).toContain("***");
    }
  });

  it("flags missing mandatory governing law and dispute clauses as requiring review", () => {
    const missingClausesDoc: LegalDocumentInput = {
      documentId: "DOC-INCOMPLETE-001",
      title: "Incomplete Informal Note",
      content: "This is just an informal handshake note with no legal clauses whatsoever.",
      requiredClauses: ["governing_law", "dispute_resolution"],
    };

    const result = verifyLegalDocumentCompliance(missingClausesDoc);

    expect(result.passed).toBe(false);
    expect(result.status).toBe("requires_review");
    expect(result.score).toBeLessThan(80);
    expect(result.clauses.every((c) => !c.found)).toBe(true);
  });

  it("guarantees deterministic audit checksum property across identical document executions", () => {
    const run1 = verifyLegalDocumentCompliance(sampleCompliantContract);
    const run2 = verifyLegalDocumentCompliance(sampleCompliantContract);

    expect(run1.auditChecksum).toBe(run2.auditChecksum);
    expect(run1.score).toBe(run2.score);
    expect(run1.status).toBe(run2.status);
  });
});
