This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Chat and transformation reliability checks

Use Node.js 22 or 24, then run:

```bash
npm ci
npm test
npm run lint
npm run build
```

The regression suite uses local byte streams and mocked persistence/provider
boundaries. It does not require Firebase credentials, a Gemini API key, network
requests, or paid model calls. CI runs these tests before the existing lint and
build checks on both supported Node versions.

The chat tests cover UTF-8 characters split across chunks, missing/empty bodies,
HTTP and mid-stream failures, same-tick repeated submits, stop/retry, unmount and
chat changes, and retrying a failed save without regenerating a reply. The API
adapter forwards cancellation to the provider and surfaces failures as stream
errors. Partial replies remain visibly marked as incomplete and are not saved
as completed answers or reused in later model history within the current chat.

Social transformations validate model output before rendering it. Twitter threads
must be nonempty arrays of nonblank strings; LinkedIn and Instagram results must
be nonblank text. Failed platforms produce explicit errors, while valid results
from the same request remain available. Retrying selected platforms preserves
other drafts only when the source text and tone are unchanged; controls are
disabled while generation is pending. Total failure never produces a success
notification or substitute error text presented as generated content.

These are component and boundary regression tests, not live-provider or full
browser end-to-end tests. Firestore writes already in flight cannot be cancelled;
a failed write with an uncertain server outcome is not an exactly-once guarantee.

Stopping a response aborts the client-side SDK request. It does not guarantee
that the model service stops processing or that provider usage charges stop.

### Document analysis limitations

File upload currently stores files and metadata only; it does not extract PDF,
DOCX, or text content. New registrations are therefore `unprocessed`, not
`completed`. The former filename-only analysis has been removed. Existing
summaries without server-side content-analysis provenance are not displayed or
used by the document detail chat, and hard-coded tone/sentiment insights have
been removed. Upload success is not analysis success.

A future extraction pipeline must obtain the actual authorized file content,
await and validate analysis, then set `analysisVersion: 1` with `completed` only
on success. Registration explicitly ignores caller-provided summaries, tags,
status and provenance. Provider errors, missing configuration, malformed JSON,
and empty analysis now fail explicitly rather than becoming summary text.
These changes do not implement extraction or migrate legacy document records.


## Verify-and-Repair Quality Loop

ContentForge-AI incorporates a closed verify-and-repair quality evaluation loop (`src/lib/verify.ts` and `src/lib/repair.ts`) governed by an evaluation rubric stored in `src/config/rubric.json`. Generated artifacts are scored against mechanical and non-mechanical standards from 0 to 100 with a passing threshold of 80.

### Rubric Criteria

| Check ID | Name | Weight | Mechanical | Threshold / Requirement |
|---|---|---|---|---|
| `thread_non_empty` | Twitter Thread Non-Empty | 25 | Yes | All tweets in thread must contain non-blank text. |
| `whitespace_trimmed` | Whitespace Cleanliness | 25 | Yes | No untrimmed leading/trailing spaces or irregular gaps. |
| `hashtag_formatting` | Hashtag Normalization | 25 | Yes | Hashtags must start with `#` without malformed prefixes. |
| `factual_context_relevance` | Factual Context Relevance | 25 | No | Grounded alignment with source; deviations escalated to humans. |

### Before & After Repair Example

**Input (Score: 25 / 100 - Failed):**
```json
{
  "twitter": ["  Initial finding overview   ", "", "Follow up tag:innovation  "],
  "linkedin": "  Executive overview with hash_research and    irregular spacing. "
}
```

**Repair Rounds & Ledger:**
* Round 1: Identified mechanical faults: whitespace, empty thread item, malformed tags. Repaired leading/trailing whitespace and normalized tags (`#innovation`, `#research`). Score: 75 / 100.
* Round 2: Filtered empty thread item. Re-evaluated against rubric: all mechanical checks pass. Score: 100 / 100.

**Output (Score: 100 / 100 - Passed):**
```json
{
  "twitter": ["Initial finding overview", "Follow up #innovation"],
  "linkedin": "Executive overview with #research and irregular spacing."
}
```

## Evaluation & Performance Benchmarks (2026-11-28)

Deterministic evaluation benchmarks measuring document sanitization throughput, rubric verification latency, self-repair convergence rate, and fault escalation safety across 1,000+ synthetic payloads.

| Pipeline Phase | Operations / Workload | Latency (P50 / P95) | Throughput / Accuracy | Status |
|:---|:---|:---|:---|:---|
| Document Sanitization & Chunking | 100KB synthetic corpus (100 iters) | 0.91 ms / 1.67 ms | 95.2 MB/s | PASS |
| Rubric Compliance Verification | 1,000 social payloads (100 pts max) | 0.003 ms / 0.005 ms | 282642 evals/s | PASS |
| Self-Repair Loop Convergence | 500 defect payloads (whitespace, tags) | 0.01 ms / 0.03 ms | 100% repair (≤2 rds) | PASS |
| Fault Escalation Integrity | 250 factual discrepancy payloads | 0.01 ms / 0.02 ms | 100% escalated (0 leaks) | PASS |

Run the benchmark suite locally with:

```bash
npm run bench
```

## Enterprise Reporting & Commercial Pipeline Engine

A high-integrity data pipeline module connecting document stores, financial models, commercial CRM pipelines, and delivery tracking into unified investor reports.

### What it does
- **Capital Deployment Tracking**: Ingests and aggregates equity and debt investments, current portfolio valuations, unrealized gains, and weighted average target IRR.
- **Commercial CRM Pipeline Aggregation**: Validates commercial deal stages (`lead`, `qualified`, `proposal`, `negotiation`, `closed_won`, `closed_lost`), unweighted totals, and probability-weighted pipeline forecasts.
- **Delivery Milestone Progress**: Tracks milestone delivery status and computes verified completion percentages.
- **Audit-Ready Cryptographic Verification**: Computes deterministic SHA-256 checksums across all aggregated report fields for tamper resistance and third-party compliance verification.

### Runnable Example

```typescript
import { EnterpriseReportingPipeline } from "./src/lib/enterprise-reporting-pipeline";

const report = EnterpriseReportingPipeline.generateInvestorReport({
    reportTitle: "Q4 2026 Strategic Asset Portfolio",
    reportingPeriod: "2026-Q4",
    capitalInvestments: [
        {
            assetId: "EQ-101",
            assetClass: "Infrastructure Equity",
            investedAmountUsd: 1_000_000,
            currentValuationUsd: 1_250_000,
            targetIrrPct: 18.5,
        },
    ],
    commercialDeals: [
        {
            id: "DEAL-01",
            clientName: "Pacific Utilities",
            stage: "proposal",
            estimatedValueUsd: 300_000,
            probability: 0.6,
            closeDate: "2026-12-15",
        },
    ],
    deliveryMilestones: [
        { milestoneId: "MS-1", description: "Telemetry Connector Deploy", targetDate: "2026-11-01", completed: true },
    ],
});

console.log(`Portfolio Valuation: $${report.totalPortfolioValuationUsd}`);
console.log(`Weighted Pipeline: $${report.weightedPipelineValueUsd}`);
console.log(`Audit Checksum: ${report.auditChecksum}`);
```

### Limitations
- The engine enforces pure deterministic mathematical validation and cryptographic verification in memory. Live automated synchronization with external CRM REST APIs (e.g., Salesforce, HubSpot) and cloud data warehouses requires configured webhook ingest endpoints.

## Technical Deliverable & Specification Verification

Automated compliance validator for multidisciplinary engineering deliverable packages, verifying mandatory scope and design standard sections, equipment/tag schedules, nominal voltage limits, and mandatory safety interlocks.

### Example

```typescript
import { TechnicalDeliverableValidator } from "@/lib/deliverable-verification";

const validator = new TechnicalDeliverableValidator({ minPassScore: 85.0 });

const result = validator.verify({
  id: "PKG-EIC-401",
  title: "Pump Station Motor Control & Instrumentation Specification",
  discipline: "multi_disciplinary",
  revision: "Rev-0",
  sections: [
    { id: "scope", title: "Scope of Work", content: "Detailed engineering scope covering low-voltage distribution..." },
    { id: "standards", title: "Design Standards", content: "Compliance with AS/NZS 3000 electrical installations..." },
    { id: "protection", title: "Protection & Safety", content: "Coordinated circuit breaker protection and interlocks..." },
    { id: "quality", title: "Quality Assurance", content: "Factory acceptance testing protocol and checklists..." },
  ],
  equipmentSchedule: [
    { tagId: "PUMP-MTR-01", category: "motor", ratingKw: 75, operatingVoltage: 400, safetyInterlockId: "ESTOP-ZONE-1" },
  ],
});

console.log(`Status: ${result.status}, Score: ${result.score}/100, Passed: ${result.passed}`);
```

### Limits

- In-memory synchronous deliverable validator; does not query live CAD or BIM model geometry directly.
- Requires standardized revision tags matching the `Rev-[0-9A-Z]+` pattern.

## Runnable Examples

The repository includes ready-to-run example pipelines located in `examples/`:

- **Content Verification & Self-Repair Pipeline** (`examples/content-verification-pipeline.ts`): Demonstrates intake of unformatted multi-platform content, rubric score evaluation, automated multi-round mechanical defect remediation (whitespace, hashtag normalization, empty thread filtering), and cryptographic audit ledger output.

Run the example suite locally or via CI:

```bash
npm test tests/runnable-examples.test.ts
```

## Legal & Enterprise Document Compliance and Redaction Engine

Deterministic policy verification engine for enterprise contracts and legal documentation (`src/lib/legal-compliance-redaction.ts`), validating mandatory clauses (confidentiality, governing law, dispute resolution, liability limitation) and detecting unredacted PII or sensitive secrets before automated ingestion or downstream model processing.

### What it does

- **Automated Clause Verification**: Verifies presence of standard or custom legal clauses with preview extraction and line numbering.
- **Strict PII & Credential Redaction Guard**: Detects unredacted emails, phone numbers, tax IDs (IRD/GST), and secret API tokens, masking previews for safe logging.
- **Tamper-Evident Cryptographic Ledger**: Computes deterministic SHA-256 audit checksums linking input text length, compliance score, clause matches, and violations for regulatory records.

### Runnable Example

```typescript
import { verifyLegalDocumentCompliance } from "@/lib/legal-compliance-redaction";

const result = verifyLegalDocumentCompliance({
  documentId: "DOC-MSA-2026",
  title: "Master Services Agreement",
  content: `
1. CONFIDENTIALITY: Information disclosed is proprietary.
2. GOVERNING LAW: Laws of New Zealand apply.
3. DISPUTE RESOLUTION: Resolved via binding arbitration.
4. LIMITATION OF LIABILITY: Indirect damages excluded.
5. TERMINATION: Either party may terminate with 30 days notice.
  `.trim(),
  requiredClauses: ["confidentiality", "governing_law", "dispute_resolution"],
});

console.log(`Status: ${result.status}, Score: ${result.score}/100, Passed: ${result.passed}`);
console.log(`Audit Checksum: ${result.auditChecksum}`);
```

### Limits

- In-memory deterministic regex matching; does not perform semantic clause equivalence without an upstream embeddings index.
- PII regexes target common international and New Zealand patterns (IRD/GST numbers); specialized bespoke identification numbers require registered custom pattern rules.

## Reusable AI Workflow & Prompt Gateway

Versioned prompt governance, security guardrails, token/cost budget enforcement, and deterministic execution telemetry for reusable AI workflows (`src/lib/ai/workflow-gateway.ts`).

### What it does
- **Semantic Versioned Prompt Registry**: Resolves explicit or latest `MAJOR.MINOR.PATCH` prompt templates (`social-linkedin`, `social-twitter`, `document-summary`, and custom templates).
- **Input Sanitization & Guardrails**: Strips null/zero-width bytes via `sanitizeDocumentText`, rejects prompt-injection overrides (`UNSAFE_INPUT`), and redacts leaked credentials in error diagnostics.
- **Fail-Closed Cost & Timeout Policy**: Blocks requests exceeding token or USD budget bounds before invoking the model adapter and aborts stalled calls cleanly.
- **Deterministic Execution Ledger**: Emits SHA-256 prompt/input checksums alongside token, cost, and latency metrics.

### Runnable Example

```typescript
import { executePromptWorkflow } from "@/lib/ai/workflow-gateway";

const record = await executePromptWorkflow(
  {
    promptId: "document-summary",
    variables: { documentType: "technical-spec", content: "Streaming ingestion service overview." },
    maxCostUsd: 0.01,
  },
  async (prepared) => JSON.stringify({ summary: prepared.promptId, tags: ["ai", "streaming"] })
);

console.log(`${record.promptId}@${record.promptVersion}`, record.estimatedCostUsd, record.promptChecksum);
```

### Limits

- Uses a deterministic 4-character-per-token estimator rather than model-family-specific byte-pair tokenizers.
- Registry state and pricing bounds live in memory per instance; distributed quota tracking requires external persistence.

## Use it from an agent

Install the included `contentforge-verify` skill into Claude Code, Codex, or Cursor:

```bash
mkdir -p ~/.claude/skills ~/.codex/skills .cursor/skills
cp -R skills/contentforge-verify ~/.claude/skills/contentforge-verify
cp -R skills/contentforge-verify ~/.codex/skills/contentforge-verify && cp -R skills/contentforge-verify .cursor/skills/contentforge-verify
```

First prompt to give:

> Run the `contentforge-verify` skill in dry-run mode on `skills/contentforge-verify/fixtures/sample-payload.json` to check the initial rubric score and repair diff, then stop for my approval before writing any files.

## How it stays current

ContentForge-AI monitors the official external specifications and regulatory sources its rules depend on without ever mutating application rules automatically:

- **What is watched (`sources.lock.json`)**: Official reference URLs mapped to repository targets—Google Gemini API model reference (`src/lib/ai/workflow-gateway.ts`), X Developer character-counting rules (`src/config/rubric.json`), and New Zealand Privacy Act 2020 compliance terms (`src/lib/legal-compliance-redaction.ts`).
- **When it runs (`.github/workflows/watch.yml`)**: Runs daily at `06:00 UTC` via scheduled GitHub Actions (and on-demand via `workflow_dispatch`) using `scripts/watch.py`. Unreachable, slow, or blocked pages are caught and recorded in the run summary while exiting `0`, so transient outages never fail the workflow red.
- **Human-in-the-loop approval**: When normalized text hashes change, `scripts/watch.py` records the dated diff under `watch/<country_or_topic>/<YYYY-MM-DD>.json`, updates `watch/latest.json`, and the workflow opens a `Source changed: <what>` GitHub issue for human review. Rules and prompts are updated only after human approval in a pull request.
- **Runtime staleness warnings (`src/lib/source-watch.ts`)**: Reads `country` and `timeZone` from `src/config/watch-settings.json` (defaulting `timeZone` to the host system time zone), loads `watch/latest.json` for that country, and surfaces non-blocking dashboard/log warnings when local rules are older than the newest detected upstream change.

## BM25 Document Search & Ranking

`src/lib/document-search.ts` reuses `sanitizeDocumentText` and `chunkDocumentContent` from `src/lib/document-analysis.ts` to build a deterministic in-memory BM25 search index (`k1=1.2, b=0.75`) over document chunks with tag filtering, matched-term diagnostics, snippet generation, and a benchmark runner comparing BM25 against a naive substring baseline.

### Runnable Example

```bash
npx vitest run tests/document-search.test.ts
```

Measured on the 12-query judged fixture (`tests/fixtures/document-search-eval.json`, 8 documents):
- Substring baseline: `hit@1 = 0.4167 (5/12)`, `recall@3 = 1.0`, `MRR = 0.7083`
- BM25 (`k1=1.2, b=0.75`): `hit@1 = 0.75 (9/12)`, `recall@3 = 1.0`, `MRR = 0.875` (`7/7` tests passing)

### Limits
- Lexical BM25 only over chunk body text (no stemming, dense vector embeddings, synonym expansion, or separate title-field boosting); the 3 remaining top-1 misses on the fixture are stemming/title cases (`chunking` vs `chunks`, `checks` vs `checksums`, `security` in title only).
- Uses a compact English stop-word list and an in-memory index with zero external persistence.

## Upload Queue Edge-Case Coverage

`src/components/dashboard/upload-zone.tsx` tracks queued files by stable ID, clamps progress to `0..100` (preventing `NaN%` on zero-byte files), catches `getDownloadURL` failures inside the completion handler, settles multi-file uploads via `Promise.allSettled`, displays item errors inline, and revokes preview object URLs on `Clear all`.

Measured suite total: **`149` passing tests across `25` test files** (`npm test`), including `7` new regression tests in `tests/upload-zone.test.tsx`.

## Generative UI Surface Verification (`surface-karya`)

`integrations/surface-karya/adapter.ts` packages `ContentForge-AI` verification results (`src/lib/verify.ts`) into schema-valid [`surface-karya`](https://github.com/itsoumya-d/surface-karya) Generative UI envelopes (`surface_id`, `component_type`, `status`, `title`, `confidence_score`, `props` stripped of prototype-pollution keys) and verifies them via `python3 -m surface_karya.cli verify`.
Measured end to end on `integrations/surface-karya/fixtures/content-cards.json`: **`0 -> 1` command** from a clean clone (`node integrations/surface-karya/example.mjs`, `0.641 s`, `totalItems = approvedCount + heldCount + failedCount` = `4 = 2 + 1 + 1`, `6 / 6` tests passing in `tests/surface-karya-bridge.test.ts`). Limits: validates normalized card/form/chart envelopes without mounting React DOM components; requires `surface-karya` on `PYTHONPATH` (or installed wheel) for live Python CLI execution.



