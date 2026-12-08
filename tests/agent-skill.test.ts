import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SKILL_PATH = resolve(ROOT, "skills/contentforge-verify/SKILL.md");
const FIXTURE_PATH = resolve(ROOT, "skills/contentforge-verify/fixtures/sample-payload.json");
const WRAPPER_PATH = resolve(ROOT, "scripts/verify-fixture.mjs");

describe("Agent Skill End-to-End Workflow", () => {
  it("documents trigger paragraph, at least 5 executable steps, and file-change approval gate", () => {
    expect(existsSync(SKILL_PATH)).toBe(true);
    const md = readFileSync(SKILL_PATH, "utf-8");

    expect(md).toContain("Use this skill whenever");
    expect(md).toContain("approval");
    for (let step = 1; step <= 6; step++) {
      expect(md).toMatch(new RegExp(`^${step}\\.\\s+`, "m"));
    }
    expect(md).toContain("Good result:");
    expect(md).toContain("scripts/verify-fixture.mjs");

    const readme = readFileSync(resolve(ROOT, "README.md"), "utf-8");
    expect(readme).toContain("## Use it from an agent");
    expect(readme).toContain("skills/contentforge-verify");
  });

  it("runs the skill verification and repair commands end to end on the fixture without mutating it", () => {
    expect(existsSync(WRAPPER_PATH)).toBe(true);
    const beforeFixture = readFileSync(FIXTURE_PATH, "utf-8");

    // Step 2: strict verification should fail on unformatted fixture (exit code 2)
    let verifyStdout = "";
    let verifyExit = 0;
    try {
      verifyStdout = execFileSync(process.execPath, [WRAPPER_PATH, FIXTURE_PATH], {
        cwd: ROOT,
        encoding: "utf-8",
      });
    } catch (err: unknown) {
      const e = err as { status?: number; stdout?: string };
      verifyExit = e.status ?? 1;
      verifyStdout = e.stdout ?? "";
    }

    expect(verifyExit).toBe(2);
    const verifyReport = JSON.parse(verifyStdout);
    expect(verifyReport.initial.passed).toBe(false);
    expect(verifyReport.initial.score).toBeLessThan(80);
    expect(verifyReport.initial.failures.length).toBeGreaterThan(0);

    // Step 3: dry-run --repair should remediate defects cleanly and exit 0
    const repairStdout = execFileSync(
      process.execPath,
      [WRAPPER_PATH, FIXTURE_PATH, "--repair"],
      {
        cwd: ROOT,
        encoding: "utf-8",
      }
    );
    const repairReport = JSON.parse(repairStdout);
    expect(repairReport.repaired.passed).toBe(true);
    expect(repairReport.repaired.score).toBe(100);
    expect(repairReport.repaired.rounds).toBeLessThanOrEqual(3);
    expect(repairReport.repaired.escalatedFaults).toEqual([]);
    expect(repairReport.repaired.content.twitter).toEqual([
      "Deterministic agent verification prevents broken drafts from shipping.",
      "Run rubric checks and automated mechanical repair in milliseconds #ai #qa",
    ]);
    expect(repairReport.repaired.content.linkedin).toBe(
      "ContentForge-AI validates social and document outputs using #engineering."
    );

    // Fixture must stay untouched during dry-run verification/repair
    expect(readFileSync(FIXTURE_PATH, "utf-8")).toBe(beforeFixture);
  });
});
