# ContentForge-AI Architecture

ContentForge-AI is an AI-powered content generation and document synthesis platform built with Next.js 16 (App Router), React 19, and Google Generative AI streaming adapters.

## Core Components

- **Client Surface (React 19 / Tailwind CSS)**: Streaming chat interface, multi-platform social transformation panels, and document upload management.
- **Streaming Gateway (`/api/chat`)**: Server-side stream orchestrator using `@google/generative-ai` with UTF-8 byte-chunk resilience and client abort propagation.
- **Document Pipeline**: Multi-disciplinary deliverable validator and extraction pipeline with compliance verification.
- **Persistence Boundary**: Isolated Firestore and Supabase connectors with provider-free regression mocking for reliable CI execution.

## Data Flow

```mermaid
flowchart TD
    Client[Browser / React 19 UI] -->|POST /api/chat stream| Gateway[Next.js App Gateway]
    Gateway -->|Stream Request + History| Gemini[Google Generative AI API]
    Gemini -->|Byte Chunks| Gateway
    Gateway -->|Chunked UTF-8 Stream| Client
    Gateway -.->|Async Save on Completion| Persistence[(Firestore / Supabase DB)]
```

## Key Architectural Decisions

1. **Chunked Streaming over Polling**: Implemented direct ReadableStream byte-chunk forwarding to minimize time-to-first-token (TTFT) and provide live output synthesis without blocking HTTP connections.
2. **Provider-Free Test Decoupling**: Encapsulated Gemini stream decoding behind isolated stream transformers (`read-text-stream`, `create-text-stream`), enabling 100% test coverage in CI without paid API keys or network latency.
3. **Partial Stream Quarantine**: Incomplete or aborted stream generations are visibly flagged and excluded from subsequent conversation history context to prevent cascading hallucination loops.

## Failure Modes Under Load

- **Upstream Rate Ceilings (RPM/TPM)**: Bursts in concurrent generation saturate provider quotas before frontend backpressure kicks in; mitigated via exponential backoff and explicit error isolation.
- **Serverless Connection Limits**: Long-lived stream connections during high concurrency consume edge function memory limits; mitigated through strict client-side abort controllers on unmount.
