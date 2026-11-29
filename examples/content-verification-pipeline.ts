import { verifyContent, type ContentPayload, type VerificationResult } from "@/lib/verify";
import { repairContent, type RepairResult } from "@/lib/repair";

export interface ExamplePipelineResult {
  initialVerification: VerificationResult;
  repairedResult: RepairResult;
  passed: boolean;
  finalScore: number;
  totalRounds: number;
}

/**
 * Runs the content verification and self-repair pipeline end-to-end.
 * Demonstrates initial failure detection, iterative mechanical fixes, and audit logging.
 */
export function runContentVerificationExample(): ExamplePipelineResult {
  // Input: Unnormalized multi-platform social payload with mechanical defects
  const unformattedPayload: ContentPayload = {
    twitter: [
      "  Leading announcement tweet with extra whitespace   ",
      "", // Empty thread item (mechanical defect)
      "Key takeaways from our benchmark evaluation tag:performance tag:ai  ",
    ],
    linkedin: "Executive summary on autonomous evaluation pipelines with hash_engineering.",
    instagram: "Visual digest of today's release tag:tech",
  };

  // Step 1: Initial verification against rubric
  const initialVerification = verifyContent(unformattedPayload);

  // Step 2: Run automated self-repair loop (max 3 rounds)
  const repairedResult = repairContent(unformattedPayload, 3);

  return {
    initialVerification,
    repairedResult,
    passed: repairedResult.passed,
    finalScore: repairedResult.score,
    totalRounds: repairedResult.rounds,
  };
}

// Runnable directly if invoked as main entrypoint
if (typeof process !== "undefined" && process.argv[1]?.includes("content-verification-pipeline")) {
  const result = runContentVerificationExample();
  console.log("=== ContentForge-AI Verification & Repair Pipeline ===");
  console.log(`Initial Score: ${result.initialVerification.score} (Passed: ${result.initialVerification.passed})`);
  console.log(`Final Score: ${result.finalScore} (Passed: ${result.passed}) in ${result.totalRounds} round(s)`);
  console.log("Repaired Content:", JSON.stringify(result.repairedResult.content, null, 2));
  console.log("Audit Ledger:", JSON.stringify(result.repairedResult.ledger, null, 2));
}
