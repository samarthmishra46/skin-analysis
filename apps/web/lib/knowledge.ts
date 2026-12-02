import "server-only";
import {
  concernGuidanceFromKb,
  cosine,
  embeddingsConfigured,
  embedTexts,
  ingredientRulesFromKb,
  keywordScore,
  type ConcernGuidanceProvider,
  type IngredientRulesProvider,
} from "@repo/ai";
import {
  KnowledgeDoc,
  kbVersionOf,
  knowledgeText,
  publishedKnowledge,
  toEntry,
  type KnowledgeEntry,
} from "@repo/db";

export interface KbBundle {
  version: string;
  guidance?: ConcernGuidanceProvider;
  rules?: IngredientRulesProvider;
  entries: KnowledgeEntry[];
}

const TTL_MS = 60_000;
let cached: { at: number; bundle: KbBundle } | null = null;

/**
 * Published KB for the prompts. Cached for a minute; provider functions are reused for the same
 * kbVersion so the analysis system prompt stays byte-identical (prompt cache hits).
 * KB_ENABLED=0 forces the static taxonomy (eval comparisons).
 */
export async function loadKb(): Promise<KbBundle> {
  if (process.env.KB_ENABLED === "0") return { version: "static", entries: [] };
  if (cached && Date.now() - cached.at < TTL_MS) return cached.bundle;
  const entries = await publishedKnowledge();
  const version = kbVersionOf(entries);
  if (cached?.bundle.version === version) {
    cached = { at: Date.now(), bundle: cached.bundle };
    return cached.bundle;
  }
  const bundle: KbBundle =
    version === "static"
      ? { version, entries }
      : {
          version,
          entries,
          guidance: concernGuidanceFromKb(entries),
          rules: ingredientRulesFromKb(entries),
        };
  cached = { at: Date.now(), bundle };
  return bundle;
}

export function invalidateKbCache(): void {
  cached = null;
}

/** Store an embedding for a KB version (no-op without VOYAGE_API_KEY). */
export async function embedKnowledge(id: string): Promise<boolean> {
  if (!embeddingsConfigured()) return false;
  const doc = await KnowledgeDoc.findById(id).lean();
  if (!doc) return false;
  const [vector] = await embedTexts([knowledgeText(toEntry(doc as never))], "document");
  await KnowledgeDoc.updateOne({ _id: id }, { $set: { embedding: vector } });
  return true;
}

export interface SearchHit {
  entry: KnowledgeEntry;
  score: number;
}

/**
 * Search published KB entries. Atlas Vector Search when available (index "knowledge_vector"),
 * else cosine similarity in the app, else keyword matching.
 */
export async function searchKnowledge(
  query: string,
  limit = 8,
): Promise<{ hits: SearchHit[]; mode: string }> {
  const q = query.trim();
  if (!q) return { hits: [], mode: "none" };
  const published = await publishedKnowledge();
  const latestIds = new Set(published.map((e) => e.id));
  if (embeddingsConfigured()) {
    const vector = (await embedTexts([q], "query"))[0] ?? [];
    try {
      const rows = await KnowledgeDoc.aggregate<{ _id: unknown; score: number }>([
        {
          $vectorSearch: {
            index: "knowledge_vector",
            path: "embedding",
            queryVector: vector,
            numCandidates: 100,
            limit: limit * 3,
            filter: { status: "published" },
          },
        },
        { $project: { score: { $meta: "vectorSearchScore" } } },
      ]);
      const byId = new Map(published.map((e) => [e.id, e]));
      const hits = rows
        .filter((r) => latestIds.has(String(r._id)))
        .slice(0, limit)
        .map((r) => ({ entry: byId.get(String(r._id))!, score: r.score }));
      return { hits, mode: "atlas-vector" };
    } catch {
      const docs = await KnowledgeDoc.find({ _id: { $in: [...latestIds] } })
        .select("+embedding")
        .lean();
      const hits = docs
        .filter((d) => d.embedding?.length)
        .map((d) => ({ entry: toEntry(d as never), score: cosine(vector, d.embedding!) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
      return { hits, mode: "cosine" };
    }
  }
  const hits = published
    .map((entry) => ({ entry, score: keywordScore(q, knowledgeText(entry)) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return { hits, mode: "keyword" };
}
