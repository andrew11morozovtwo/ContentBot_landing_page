import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

// Works in both dev (dist/ → ../data) and production (same dist/ → ../data)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "../data");
const KB_FILE = path.join(DATA_DIR, "knowledge_base.txt");
const CHUNK_SIZE = 400; // approx tokens per chunk

export interface Chunk {
  id: number;
  text: string;
  tokens: Set<string>;
}

export interface RetrievedChunk {
  id: number;
  version: string;
  text: string;
}

let chunks: Chunk[] = [];
let kbLoaded = false;
let kbVersion = "unloaded";

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^а-яёa-z0-9\s]/gi, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

function buildChunks(text: string): Chunk[] {
  // Split by double newlines (paragraphs) first
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const result: Chunk[] = [];
  let buffer = "";
  let wordCount = 0;
  let id = 0;

  for (const para of paragraphs) {
    const words = para.split(/\s+/).length;
    if (wordCount + words > CHUNK_SIZE && buffer) {
      result.push({ id: id++, text: buffer.trim(), tokens: new Set(tokenize(buffer)) });
      buffer = "";
      wordCount = 0;
    }
    buffer += (buffer ? "\n\n" : "") + para;
    wordCount += words;
  }
  if (buffer.trim()) {
    result.push({ id: id++, text: buffer.trim(), tokens: new Set(tokenize(buffer)) });
  }
  return result;
}

/** Load or reload the knowledge base from disk */
export function loadKnowledgeBase(): void {
  if (!fs.existsSync(KB_FILE)) {
    chunks = [];
    kbLoaded = false;
    return;
  }
  const text = fs.readFileSync(KB_FILE, "utf-8");
  chunks = buildChunks(text);
  kbVersion = createHash("sha256").update(text).digest("hex").slice(0, 12);
  kbLoaded = true;
  console.log(`[KB] Loaded ${chunks.length} chunks from knowledge base (version ${kbVersion}).`);
}

/** Save a new KB file and reload */
export function replaceKnowledgeBase(content: string): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(KB_FILE, content, "utf-8");
  loadKnowledgeBase();
}

/** BM25-style retrieval with stable source identifiers for commercial answers. */
export function searchKBWithSources(query: string, topK = 5): RetrievedChunk[] {
  if (!kbLoaded || chunks.length === 0) return [];

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return chunks.slice(0, topK).map((chunk) => ({ id: chunk.id, version: kbVersion, text: chunk.text }));
  }

  // Score each chunk by term frequency overlap
  const scores = chunks.map((chunk) => {
    let score = 0;
    for (const qt of queryTokens) {
      if (chunk.tokens.has(qt)) {
        score += 1;
      }
      // Partial match boost
      for (const ct of chunk.tokens) {
        if (ct.startsWith(qt) || qt.startsWith(ct)) {
          score += 0.3;
        }
      }
    }
    // Normalize by chunk token count to avoid bias toward large chunks
    return { chunk, score: score / Math.log(chunk.tokens.size + 2) };
  });

  scores.sort((a, b) => b.score - a.score);
  return scores
    .slice(0, topK)
    .filter((score) => score.score > 0)
    .map((score) => ({ id: score.chunk.id, version: kbVersion, text: score.chunk.text }));
}

/** Convenience wrapper for non-commercial callers that only need text. */
export function searchKB(query: string, topK = 5): string[] {
  return searchKBWithSources(query, topK).map((chunk) => chunk.text);
}

/** Return all chunks as text (for large-context models) */
export function getAllChunks(): string[] {
  return chunks.map((c) => c.text);
}

export function isKBLoaded(): boolean {
  return kbLoaded;
}

export function getKBPath(): string {
  return KB_FILE;
}

// Auto-load on module init
loadKnowledgeBase();
