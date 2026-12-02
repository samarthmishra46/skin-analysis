/**
 * Export the published knowledge base as a snapshot for reproducible evals:
 *   pnpm --filter @repo/db kb:export > packages/ai/evals/kb-snapshot.json
 */
import path from "node:path";
import { config } from "dotenv";
import { connectDb, disconnectDb, kbVersionOf, publishedKnowledge } from "../index";

config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });
await connectDb();
const entries = await publishedKnowledge();
process.stdout.write(
  JSON.stringify(
    { kbVersion: kbVersionOf(entries), exportedAt: new Date().toISOString(), entries },
    null,
    2,
  ) + "\n",
);
await disconnectDb();
