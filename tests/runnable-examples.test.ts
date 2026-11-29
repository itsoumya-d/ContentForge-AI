import { describe, expect, it } from "vitest";
import { runContentVerificationExample } from "../examples/content-verification-pipeline";

describe("Runnable Examples Suite", () => {
  it("executes content-verification-pipeline example end-to-end and verifies repair convergence", () => {
    const result = runContentVerificationExample();

    // Verify initial detection of defects
    expect(result.initialVerification.passed).toBe(false);
    expect(result.initialVerification.score).toBeLessThan(80);
    expect(result.initialVerification.failures.length).toBeGreaterThan(0);

    // Verify repair loop convergence
    expect(result.passed).toBe(true);
    expect(result.finalScore).toBe(100);
    expect(result.totalRounds).toBeLessThanOrEqual(2);

    // Verify sanitized outputs
    expect(result.repairedResult.content.twitter).toEqual([
      "Leading announcement tweet with extra whitespace",
      "Key takeaways from our benchmark evaluation #performance #ai",
    ]);
    expect(result.repairedResult.content.linkedin).toBe(
      "Executive summary on autonomous evaluation pipelines with #engineering."
    );
    expect(result.repairedResult.content.instagram).toBe(
      "Visual digest of today's release #tech"
    );

    // Verify ledger audit records
    expect(result.repairedResult.ledger.length).toBeGreaterThanOrEqual(1);
    for (const record of result.repairedResult.ledger) {
      expect(record.round).toBeGreaterThanOrEqual(1);
      expect(record.timestamp).toBeDefined();
      expect(typeof record.score).toBe("number");
      expect(typeof record.passed).toBe("boolean");
      expect(Array.isArray(record.repaired)).toBe(true);
    }
  });
});
