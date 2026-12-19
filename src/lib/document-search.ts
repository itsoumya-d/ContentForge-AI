import { createHash } from "node:crypto";
import { chunkDocumentContent, sanitizeDocumentText, type DocumentChunk } from "@/lib/document-analysis";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in",
  "is", "it", "of", "on", "or", "that", "the", "to", "with", "via",
]);

export class SearchError extends Error {
  constructor(message: string) { super(message); this.name = "SearchError"; }
}

export interface SearchableDocument { id: string; title: string; text: string; tags?: string[]; }
export interface IndexOptions { maxChunkChars?: number; overlapChars?: number; chunker?: (text: string, maxChars: number, overlap: number) => DocumentChunk[]; }
export interface IndexedChunk { documentId: string; title: string; tags: string[]; chunkIndex: number; text: string; lowerText: string; length: number; termFreq: Record<string, number>; }
export interface DocumentSearchIndex { checksum: string; totalDocuments: number; totalChunks: number; avgChunkLength: number; docFreq: Record<string, number>; chunks: IndexedChunk[]; }
export interface SearchOptions { topK?: number; tags?: string[]; k1?: number; b?: number; }
export interface SearchHit { documentId: string; title: string; tags: string[]; chunkIndex: number; score: number; matchedTerms: string[]; snippet: string; }
export interface SearchEvalCase { id: string; query: string; relevantIds: string[]; }
export interface SearchEvalSummary { scorer: "bm25" | "substring"; totalQueries: number; topK: number; hitAt1: number; recallAtK: number; mrr: number; }

/** Normalizes text and extracts lowercase alphanumeric tokens without stop words. */
export function tokenizeSearchText(text: string): string[] {
  const raw = sanitizeDocumentText(text).toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  return raw.filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function buildSnippet(text: string, maxLen = 180): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length <= maxLen ? compact : `${compact.slice(0, maxLen).trimEnd()}…`;
}

/** Builds a deterministic in-memory BM25 index over sanitized document chunks. */
export function createDocumentSearchIndex(documents: SearchableDocument[], options?: IndexOptions): DocumentSearchIndex {
  if (!Array.isArray(documents) || documents.length === 0) throw new SearchError("documents must be a non-empty array");
  const maxChunkChars = options?.maxChunkChars ?? 800;
  const overlapChars = options?.overlapChars ?? 100;
  if (!Number.isInteger(maxChunkChars) || maxChunkChars < 50) throw new SearchError("maxChunkChars must be an integer >= 50");
  if (!Number.isInteger(overlapChars) || overlapChars < 0 || overlapChars >= maxChunkChars) {
    throw new SearchError("overlapChars must satisfy 0 <= overlapChars < maxChunkChars");
  }
  const chunker = options?.chunker ?? ((text: string, maxChars: number, overlap: number) =>
    chunkDocumentContent(text, { chunkSize: maxChars, overlap }));
  const seenIds = new Set<string>();
  const chunks: IndexedChunk[] = [];
  const docFreq: Record<string, number> = {};
  const hash = createHash("sha256");
  let totalLength = 0;

  for (const doc of documents) {
    if (!doc || typeof doc.id !== "string" || !doc.id.trim()) throw new SearchError("each document requires a non-empty id");
    if (seenIds.has(doc.id)) throw new SearchError(`duplicate document id: ${doc.id}`);
    if (typeof doc.title !== "string" || !doc.title.trim()) throw new SearchError(`document ${doc.id} requires a non-empty title`);
    if (typeof doc.text !== "string" || !doc.text.trim()) throw new SearchError(`document ${doc.id} requires non-empty text`);
    seenIds.add(doc.id);
    const sanitized = sanitizeDocumentText(doc.text);
    if (!sanitized) throw new SearchError(`document ${doc.id} is empty after sanitization`);
    let rawChunks: DocumentChunk[];
    try { rawChunks = chunker(sanitized, maxChunkChars, overlapChars); } catch (err) {
      throw new SearchError(`chunker failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!Array.isArray(rawChunks) || rawChunks.length === 0) throw new SearchError(`chunker returned invalid chunks for document ${doc.id}`);

    const tags = Array.isArray(doc.tags) ? doc.tags.map((t) => t.trim()).filter(Boolean) : [];
    hash.update(`${doc.id}\0${doc.title}\0${sanitized}\0${tags.join(",")}\n`);
    for (const chunk of rawChunks) {
      const tokens = tokenizeSearchText(chunk.text);
      const termFreq: Record<string, number> = {};
      for (const tok of tokens) termFreq[tok] = (termFreq[tok] ?? 0) + 1;
      for (const term of Object.keys(termFreq)) docFreq[term] = (docFreq[term] ?? 0) + 1;
      totalLength += tokens.length;
      chunks.push({ documentId: doc.id, title: doc.title.trim(), tags, chunkIndex: chunk.index, text: chunk.text, lowerText: chunk.text.toLowerCase(), length: tokens.length, termFreq });
    }
  }
  return { checksum: hash.digest("hex").slice(0, 16), totalDocuments: documents.length, totalChunks: chunks.length, avgChunkLength: chunks.length > 0 ? totalLength / chunks.length : 1, docFreq, chunks };
}

function scoreChunk(index: DocumentSearchIndex, chunk: IndexedChunk, terms: string[], scorer: "bm25" | "substring", k1: number, b: number) {
  const matched: string[] = [];
  let score = 0;
  for (const term of terms) {
    if (scorer === "substring") {
      if (chunk.lowerText.includes(term)) { score += 1; matched.push(term); }
      continue;
    }
    const tf = chunk.termFreq[term] ?? 0;
    if (tf === 0) continue;
    matched.push(term);
    const df = index.docFreq[term] ?? 0;
    const idf = Math.log(1 + (index.totalChunks - df + 0.5) / (df + 0.5));
    score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (chunk.length / (index.avgChunkLength || 1)))));
  }
  return { score, matched };
}

/** Ranks indexed document chunks using BM25 (default) or substring baseline scoring. */
export function searchDocuments(index: DocumentSearchIndex, query: string, options?: SearchOptions, scorer: "bm25" | "substring" = "bm25"): SearchHit[] {
  if (typeof query !== "string" || !query.trim()) throw new SearchError("query must be a non-empty string");
  const topK = options?.topK ?? 5;
  const k1 = options?.k1 ?? 1.2;
  const b = options?.b ?? 0.75;
  if (!Number.isInteger(topK) || topK < 1 || topK > 100) throw new SearchError("topK must be an integer between 1 and 100");
  if (!Number.isFinite(k1) || k1 < 0) throw new SearchError("k1 must be a non-negative finite number");
  if (!Number.isFinite(b) || b < 0 || b > 1) throw new SearchError("b must be between 0 and 1");
  const queryTerms = Array.from(new Set(tokenizeSearchText(query)));
  if (queryTerms.length === 0) return [];
  const requiredTags = options?.tags?.map((t) => t.trim()).filter(Boolean) ?? [];
  const hits: SearchHit[] = [];
  for (const chunk of index.chunks) {
    if (requiredTags.length > 0 && !requiredTags.some((tag) => chunk.tags.includes(tag))) continue;
    const { score, matched } = scoreChunk(index, chunk, queryTerms, scorer, k1, b);
    if (score <= 0) continue;
    hits.push({ documentId: chunk.documentId, title: chunk.title, tags: chunk.tags, chunkIndex: chunk.chunkIndex, score: Math.round(score * 10000) / 10000, matchedTerms: matched, snippet: buildSnippet(chunk.text) });
  }
  hits.sort((a, bHit) => (bHit.score !== a.score ? bHit.score - a.score : a.documentId.localeCompare(bHit.documentId) || a.chunkIndex - bHit.chunkIndex));
  return hits.slice(0, topK);
}

/** Measures hit@1, recall@k, and MRR over a judged query fixture. */
export function evaluateSearchBenchmark(index: DocumentSearchIndex, cases: SearchEvalCase[], topK = 3, scorer: "bm25" | "substring" = "bm25"): SearchEvalSummary {
  if (!Array.isArray(cases) || cases.length === 0) throw new SearchError("cases must be a non-empty array");
  let hitAt1Count = 0; let recallSum = 0; let mrrSum = 0;
  for (const evalCase of cases) {
    const rel = new Set(evalCase.relevantIds);
    const rankedDocs: string[] = [];
    for (const hit of searchDocuments(index, evalCase.query, { topK }, scorer)) {
      if (!rankedDocs.includes(hit.documentId)) rankedDocs.push(hit.documentId);
    }
    if (rankedDocs.length > 0 && rel.has(rankedDocs[0])) hitAt1Count += 1;
    recallSum += rel.size > 0 ? rankedDocs.filter((id) => rel.has(id)).length / rel.size : 0;
    const firstRank = rankedDocs.findIndex((id) => rel.has(id));
    if (firstRank >= 0) mrrSum += 1 / (firstRank + 1);
  }
  const n = cases.length;
  return { scorer, totalQueries: n, topK, hitAt1: Math.round((hitAt1Count / n) * 10000) / 10000, recallAtK: Math.round((recallSum / n) * 10000) / 10000, mrr: Math.round((mrrSum / n) * 10000) / 10000 };
}
