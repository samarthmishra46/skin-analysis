/**
 * Embeddings for knowledge-base search. Anthropic has no embeddings endpoint; Voyage AI is the
 * recommended partner (voyage-3.5, 1024 dims). Optional: without VOYAGE_API_KEY, search falls
 * back to keyword matching.
 */

export const EMBEDDING_MODEL = "voyage-3.5";
export const EMBEDDING_DIMS = 1024;

export function embeddingsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VOYAGE_API_KEY && !/dummy|replace|change-me/i.test(env.VOYAGE_API_KEY));
}

export async function embedTexts(
  texts: string[],
  inputType: "document" | "query",
): Promise<number[][]> {
  if (!embeddingsConfigured()) throw new Error("VOYAGE_API_KEY is not set");
  const res = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.VOYAGE_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      input: texts.map((t) => t.slice(0, 8000)),
      model: EMBEDDING_MODEL,
      input_type: inputType,
    }),
  });
  if (!res.ok) throw new Error(`Voyage embeddings ${res.status}`);
  const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Simple keyword score used when embeddings aren't configured. */
export function keywordScore(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 2);
  if (!terms.length) return 0;
  const hay = text.toLowerCase();
  return terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0) / terms.length;
}
