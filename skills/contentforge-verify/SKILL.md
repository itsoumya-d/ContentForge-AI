---
name: contentforge-verify
description: Run ContentForge-AI provider-free rubric verification, mechanical self-repair, runnable pipeline examples, SLA benchmarks, and lint/build checks without reading the README.
---

# ContentForge-AI Agent Skill

Use this skill whenever an agent (Claude Code, Codex, or Cursor) needs to verify multi-platform content payloads, remediate mechanical formatting defects, validate compliance/benchmark invariants, or run the full provider-free regression and build pipeline in ContentForge-AI without manually inspecting the repository documentation.

## Steps

1. Install dependencies once from the repository root so local Vite, Vitest, ESLint, and Next.js binaries are available.
   ```bash
   npm ci
   ```
   Good result: exits `0` cleanly and installs `node_modules` without missing peer or optional dependency errors.

2. Run a read-only rubric check on a JSON content fixture using the thin CLI wrapper (no files are modified).
   ```bash
   node scripts/verify-fixture.mjs skills/contentforge-verify/fixtures/sample-payload.json
   ```
   Good result: prints structured JSON with `initial.score`, `initial.passed`, `initial.checksEvaluated`, and `initial.failures`; exits `0` when `initial.passed` is `true` or exits `2` when defects remain so failing drafts are never mistaken for passing ones.

3. Run the deterministic self-repair loop in dry-run mode (prints repaired content and audit ledger to stdout; stop and ask for explicit user approval before passing `--write <outPath>` or changing any repository file).
   ```bash
   node scripts/verify-fixture.mjs skills/contentforge-verify/fixtures/sample-payload.json --repair
   ```
   Good result: exits `0` and prints JSON with `repaired.passed: true`, `repaired.score: 100`, `repaired.rounds <= 3`, `repaired.escalatedFaults: []`, and normalized hashtags/whitespace in `repaired.content`.

4. Execute the built-in runnable verification pipeline example to confirm core rubric convergence on the codebase's reference workflow.
   ```bash
   npx vitest run tests/runnable-examples.test.ts
   ```
   Good result: exits `0` with `1 passed` confirming initial defect detection (`score < 80`) and clean repair convergence (`score = 100`).

5. Run the deterministic SLA performance benchmark suite (note: `npm run bench` updates `results/2026-11-28.md`; ask the user for approval before committing or overwriting tracked report files).
   ```bash
   npm run bench
   ```
   Good result: Vitest exits `0` (`1 passed`), reporting `sanitizationThroughputMBps > 20`, `verificationThroughputOpsSec > 1000`, `repairConvergenceRatePct === 100`, and `escalationAccuracyPct === 100`.

6. Run the full provider-free regression test suite, linter, and Next.js production build before proposing a commit or PR.
   ```bash
   npm test && npm run lint && npm run build
   ```
   Good result: every Vitest file passes without skipped assertions, `eslint` prints zero errors, and `next build` exits `0`.
