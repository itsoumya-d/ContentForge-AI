import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  SearchError,
  createDocumentSearchIndex,
  evaluateSearchBenchmark,
  searchDocuments,
  type SearchEvalCase,
  type SearchableDocument,
} from "@/lib/document-search";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/fixtures/document-search-eval.json"), "utf-8"),
) as { documents: SearchableDocument[]; queries: SearchEvalCase[] };

describe("BM25 Document Search & Ranking", () => {
  it("ranks the matching document first with matched terms and snippet", () => {
    const index = createDocumentSearchIndex(fixture.documents);
    const hits = searchDocuments(index, "HMAC idempotency billing webhooks", { topK: 3 });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0].documentId).toBe("doc-billing");
    expect(hits[0].matchedTerms).toContain("idempotency");
    expect(hits[0].snippet.toLowerCase()).toContain("hmac");
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it("rejects empty documents and empty or whitespace queries", () => {
    expect(() => createDocumentSearchIndex([])).toThrow(SearchError);
    const index = createDocumentSearchIndex(fixture.documents);
    expect(() => searchDocuments(index, "")).toThrow(SearchError);
    expect(() => searchDocuments(index, "   \n\t  ")).toThrow(SearchError);
  });

  it("rejects malformed documents, duplicate ids, and invalid topK", () => {
    expect(() =>
      createDocumentSearchIndex([
        { id: "dup", title: "A", text: "First valid document body." },
        { id: "dup", title: "B", text: "Second valid document body." },
      ]),
    ).toThrow(/duplicate/i);
    expect(() =>
      createDocumentSearchIndex([{ id: " ", title: "Bad", text: "Body text." }]),
    ).toThrow(SearchError);
    expect(() =>
      createDocumentSearchIndex([{ id: "bad", title: "Bad", text: "   " }]),
    ).toThrow(SearchError);
    const index = createDocumentSearchIndex(fixture.documents);
    expect(() => searchDocuments(index, "HMAC", { topK: 0 })).toThrow(/topK/i);
    expect(() => searchDocuments(index, "HMAC", { topK: 101 })).toThrow(/topK/i);
    expect(() => searchDocuments(index, "HMAC", { k1: -1 })).toThrow(/k1/i);
  });

  it("handles boundary values for topK, tag filtering, and chunk sizes", () => {
    const index = createDocumentSearchIndex(fixture.documents, { maxChunkChars: 120, overlapChars: 20 });
    expect(index.totalChunks).toBeGreaterThan(fixture.documents.length);
    const one = searchDocuments(index, "API route", { topK: 1 });
    expect(one).toHaveLength(1);
    const filtered = searchDocuments(index, "API", { tags: ["security"], topK: 5 });
    expect(filtered.every((hit) => hit.tags.includes("security"))).toBe(true);
    const all = searchDocuments(index, "platform", { topK: 50 });
    expect(all.length).toBeLessThanOrEqual(index.totalChunks);
  });

  it("surfaces clear SearchError when a custom chunker fails or returns bad data", () => {
    expect(() =>
      createDocumentSearchIndex(fixture.documents, {
        chunker: () => {
          throw new Error("chunker timeout");
        },
      }),
    ).toThrow(/chunker failed: chunker timeout/i);
    expect(() =>
      createDocumentSearchIndex(fixture.documents, {
        chunker: () => "invalid" as unknown as [],
      }),
    ).toThrow(/invalid chunks/i);
  });

  it("maintains score ordering, finiteness, determinism, and snippet integrity", () => {
    const index = createDocumentSearchIndex(fixture.documents);
    const first = searchDocuments(index, "API security webhook", { topK: 5 });
    const second = searchDocuments(index, "API security webhook", { topK: 5 });
    expect(first).toEqual(second);
    expect(first.length).toBeLessThanOrEqual(5);
    for (let i = 0; i < first.length; i++) {
      expect(Number.isFinite(first[i].score)).toBe(true);
      expect(first[i].score).toBeGreaterThanOrEqual(0);
      if (i > 0) {
        expect(first[i - 1].score).toBeGreaterThanOrEqual(first[i].score);
      }
      const doc = fixture.documents.find((d) => d.id === first[i].documentId);
      expect(doc).toBeDefined();
      expect(doc!.text.replace(/\s+/g, " ")).toContain(first[i].snippet.replace(/…$/, ""));
    }
  });

  it("measures BM25 against naive substring baseline on the 12-query eval set", () => {
    const index = createDocumentSearchIndex(fixture.documents);
    const baseline = evaluateSearchBenchmark(index, fixture.queries, 3, "substring");
    const bm25 = evaluateSearchBenchmark(index, fixture.queries, 3, "bm25");
    expect(bm25.totalQueries).toBe(12);
    expect(bm25.recallAtK).toBe(1);
    expect(bm25.mrr).toBeGreaterThan(baseline.mrr);
    expect(bm25.hitAt1).toBeGreaterThan(baseline.hitAt1);
    expect(bm25.mrr).toBeGreaterThanOrEqual(0.85);
  });
});
