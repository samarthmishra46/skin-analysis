/**
 * Create/drop indexes to match the Mongoose schemas. Run on deploy (production has autoIndex off):
 *   pnpm db:sync-indexes
 */
import path from "node:path";
import { config } from "dotenv";
import { ALL_MODELS, connectDb, disconnectDb, KnowledgeDoc } from "../index";

config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });

await connectDb();
for (const model of ALL_MODELS) {
  const dropped = await model.syncIndexes();
  const indexes = await model.listIndexes();
  console.log(
    `${model.collection.name.padEnd(18)} ${indexes.length} index(es)` +
      (dropped.length ? `, dropped: ${dropped.join(", ")}` : ""),
  );
}
// Atlas only: vector index for knowledge-base search (local mongod doesn't support search indexes).
try {
  const coll = KnowledgeDoc.collection;
  const existing = await coll.listSearchIndexes("knowledge_vector").toArray();
  if (!existing.length) {
    await coll.createSearchIndex({
      name: "knowledge_vector",
      type: "vectorSearch",
      definition: {
        fields: [
          { type: "vector", path: "embedding", numDimensions: 1024, similarity: "cosine" },
          { type: "filter", path: "status" },
        ],
      },
    });
    console.log("knowledge_vector search index created (Atlas)");
  }
} catch {
  console.log(
    "knowledge_vector: search indexes need MongoDB Atlas; KB search will use the in-app fallback",
  );
}
await disconnectDb();
