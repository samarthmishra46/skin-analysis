/**
 * Knowledge base (plan §6): versioned, review-gated guidance. Every save creates a new version;
 * only the latest *published* version per (kind, key) reaches the prompts. `kbVersion` is a hash
 * of the published set and is stored on every scan.
 */
import { createHash } from "node:crypto";
import { KnowledgeDoc, type KnowledgeDocDoc } from "./models";

export type KnowledgeKind = "concern" | "ingredient_rule";

export interface KnowledgeEntry {
  id: string;
  kind: KnowledgeKind;
  key: string;
  version: number;
  status: "draft" | "published" | "archived";
  title: string;
  appearanceBySkinTone: string;
  lookAlikes: string;
  severityRubric: string;
  recommendedIngredients: string[];
  avoidIngredients: string[];
  redFlags: string;
  content: string;
  sources: string[];
  reviewedBy?: string | null;
  publishedAt?: Date | null;
  updatedAt?: Date;
}

type Lean = KnowledgeDocDoc & { _id: unknown; updatedAt?: Date };

export function toEntry(d: Lean): KnowledgeEntry {
  return {
    id: String(d._id),
    kind: (d.kind ?? "concern") as KnowledgeKind,
    key: d.key,
    version: d.version ?? 1,
    status: (d.status ?? "draft") as KnowledgeEntry["status"],
    title: d.title ?? "",
    appearanceBySkinTone: d.appearanceBySkinTone ?? "",
    lookAlikes: d.lookAlikes ?? "",
    severityRubric: d.severityRubric ?? "",
    recommendedIngredients: d.recommendedIngredients ?? [],
    avoidIngredients: d.avoidIngredients ?? [],
    redFlags: d.redFlags ?? "",
    content: d.content ?? "",
    sources: d.sources ?? [],
    reviewedBy: d.reviewedBy ?? null,
    publishedAt: d.publishedAt ?? null,
    updatedAt: d.updatedAt,
  };
}

/** Latest published version per (kind, key), sorted for deterministic prompt output. */
export async function publishedKnowledge(): Promise<KnowledgeEntry[]> {
  const docs = await KnowledgeDoc.aggregate<Lean>([
    { $match: { status: "published" } },
    { $sort: { kind: 1, key: 1, version: -1 } },
    { $group: { _id: { kind: "$kind", key: "$key" }, doc: { $first: "$$ROOT" } } },
    { $replaceRoot: { newRoot: "$doc" } },
    { $project: { embedding: 0 } },
    { $sort: { kind: 1, key: 1 } },
  ]);
  return docs.map(toEntry);
}

/** Stable id of the published set ("static" when the KB is empty). */
export function kbVersionOf(entries: Pick<KnowledgeEntry, "kind" | "key" | "version">[]): string {
  if (!entries.length) return "static";
  const sig = entries
    .map((e) => `${e.kind}:${e.key}@${e.version}`)
    .sort()
    .join("|");
  return `kb-${createHash("sha256").update(sig).digest("hex").slice(0, 12)}`;
}

/** Latest version (any status) for each key of a kind, for the admin list. */
export async function latestKnowledge(kind: KnowledgeKind): Promise<KnowledgeEntry[]> {
  const docs = await KnowledgeDoc.aggregate<Lean>([
    { $match: { kind } },
    { $sort: { key: 1, version: -1 } },
    { $group: { _id: "$key", doc: { $first: "$$ROOT" } } },
    { $replaceRoot: { newRoot: "$doc" } },
    { $project: { embedding: 0 } },
    { $sort: { key: 1 } },
  ]);
  return docs.map(toEntry);
}

export async function knowledgeHistory(
  kind: KnowledgeKind,
  key: string,
): Promise<KnowledgeEntry[]> {
  const docs = await KnowledgeDoc.find({ kind, key }).sort({ version: -1 }).limit(50).lean();
  return docs.map((d) => toEntry(d as Lean));
}

export type KnowledgeInput = Omit<
  KnowledgeEntry,
  "id" | "version" | "status" | "reviewedBy" | "publishedAt" | "updatedAt"
>;

/** Save edits as a new draft version (history is immutable). */
export async function saveKnowledgeDraft(
  input: KnowledgeInput,
  author: string,
): Promise<KnowledgeEntry> {
  const latest = await KnowledgeDoc.findOne({ kind: input.kind, key: input.key })
    .sort({ version: -1 })
    .select("version")
    .lean();
  const doc = await KnowledgeDoc.create({
    ...input,
    concernId: input.kind === "concern" ? input.key : undefined,
    version: (latest?.version ?? 0) + 1,
    status: "draft",
    createdBy: author,
  });
  return toEntry(doc.toObject() as Lean);
}

/** Publish a version (requires a named reviewer). Older published versions of the key are archived. */
export async function publishKnowledge(
  id: string,
  reviewer: string,
): Promise<KnowledgeEntry | null> {
  if (!reviewer.trim()) throw new Error("A reviewer name is required to publish.");
  const doc = await KnowledgeDoc.findById(id);
  if (!doc) return null;
  await KnowledgeDoc.updateMany(
    { kind: doc.kind, key: doc.key, status: "published", _id: { $ne: doc._id } },
    { $set: { status: "archived" } },
  );
  doc.status = "published";
  doc.reviewedBy = reviewer.trim();
  doc.publishedAt = new Date();
  await doc.save();
  return toEntry(doc.toObject() as Lean);
}

export async function unpublishKnowledge(kind: KnowledgeKind, key: string): Promise<void> {
  await KnowledgeDoc.updateMany(
    { kind, key, status: "published" },
    { $set: { status: "archived" } },
  );
}

/** Text used for embeddings and keyword search. */
export function knowledgeText(
  e: Pick<
    KnowledgeEntry,
    | "title"
    | "key"
    | "appearanceBySkinTone"
    | "lookAlikes"
    | "severityRubric"
    | "redFlags"
    | "content"
    | "recommendedIngredients"
    | "avoidIngredients"
  >,
): string {
  return [
    e.title || e.key,
    e.appearanceBySkinTone,
    e.lookAlikes,
    e.severityRubric,
    e.redFlags,
    e.content,
    e.recommendedIngredients.length ? `Recommended: ${e.recommendedIngredients.join(", ")}` : "",
    e.avoidIngredients.length ? `Avoid: ${e.avoidIngredients.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
