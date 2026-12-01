# Changelog

All notable changes to **ContentForge-AI** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-01

### Added
- **Legal document compliance & redaction verification engine** ([PR #13](https://github.com/itsoumya-d/ContentForge-AI/pull/13)): Added `src/lib/legal-compliance-redaction.ts` and unit coverage in `tests/legal-compliance-redaction.test.ts`.
- **Runnable content verification example** ([PR #12](https://github.com/itsoumya-d/ContentForge-AI/pull/12)): Added standalone runnable example `examples/content-verification-pipeline.ts` and regression coverage in `tests/runnable-examples.test.ts`.
- **Technical deliverable verification engine** ([PR #11](https://github.com/itsoumya-d/ContentForge-AI/pull/11)): Added `src/lib/deliverable-verification.ts` and specification verification checks in `tests/technical-deliverable-verification.test.ts`.
- **Enterprise document reporting & CRM pipeline** ([PR #10](https://github.com/itsoumya-d/ContentForge-AI/pull/10)): Added `src/lib/enterprise-reporting-pipeline.ts` and pipeline tests in `tests/enterprise-reporting-pipeline.test.ts`.
- **Deterministic evaluation benchmark suite** ([PR #9](https://github.com/itsoumya-d/ContentForge-AI/pull/9)): Added `bench/run_eval.ts`, baseline evaluation results in `results/2026-11-28.md`, and `npm run bench` script (`tests/eval-benchmark.test.ts`).
- **Verify-and-repair quality loop** ([PR #8](https://github.com/itsoumya-d/ContentForge-AI/pull/8)): Added configurable scoring rubric (`src/config/rubric.json`), verification/repair modules (`src/lib/verify.ts`, `src/lib/repair.ts`), and tests (`tests/verify-repair-loop.test.ts`, `tests/test_rubric.py`).
- **Document extraction pipeline with provenance checksums** ([PR #7](https://github.com/itsoumya-d/ContentForge-AI/pull/7)): Added provenance checksums and boundary-aware chunking in `src/lib/document-analysis.ts` (`tests/document-extraction-pipeline.test.ts`).
- **CI pipeline & regression test runner** ([PR #1](https://github.com/itsoumya-d/ContentForge-AI/pull/1), [PR #2](https://github.com/itsoumya-d/ContentForge-AI/pull/2)): Added GitHub Actions workflow (`.github/workflows/ci.yml` across Node 22.x and 24.x), Vitest suite (`vitest.config.mts`), and missing shadcn/Radix UI primitives.

### Fixed
- **Honest dashboard analysis & upload provenance gating** ([PR #5](https://github.com/itsoumya-d/ContentForge-AI/pull/5)): Gated dashboard completion indicators on verified provenance in `document-list-client.tsx`, `stats-cards.tsx`, and `upload-zone.tsx` (`tests/dashboard-analysis.test.tsx`).
- **Filename-only document analysis guard** ([PR #4](https://github.com/itsoumya-d/ContentForge-AI/pull/4)): Prevented filename-only submissions in `src/lib/actions/documents.ts`, `src/lib/gemini.ts`, and `document-detail.tsx` from reporting completed analysis without extracted content.
- **Social transformation validation & partial-result preservation** ([PR #3](https://github.com/itsoumya-d/ContentForge-AI/pull/3)): Updated `src/lib/actions/transform.ts` and `src/app/dashboard/transform/page.tsx` to report transformation failures accurately while preserving valid partial outputs.
- **Cancellable and recoverable streamed chat** ([PR #2](https://github.com/itsoumya-d/ContentForge-AI/pull/2)): Added chunked stream utilities (`src/lib/chat/create-text-stream.ts`, `src/lib/chat/read-text-stream.ts`) and cancellation/recovery handling in `src/components/dashboard/chat-interface.tsx` and `/api/chat`.

### Documentation & Licensing
- **Architecture specification & verification test** ([PR #14](https://github.com/itsoumya-d/ContentForge-AI/pull/14)): Added `docs/ARCHITECTURE.md` with system dataflow diagram, key architectural decisions, and load failure modes (`tests/architecture-doc.test.ts`).
- **MIT License** ([PR #6](https://github.com/itsoumya-d/ContentForge-AI/pull/6)): Added `LICENSE`.

[0.1.0]: https://github.com/itsoumya-d/ContentForge-AI/releases/tag/v0.1.0
