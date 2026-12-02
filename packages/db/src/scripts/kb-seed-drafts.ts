/**
 * Create DRAFT knowledge-base skeletons for every concern that has no entry yet, pre-filled from the
 * taxonomy (name, description, helpful ingredients). The clinical fields (skin-tone appearance,
 * look-alikes, severity rubric, red flags) are left empty for a dermatologist to write.
 * Drafts never reach the prompts until published by a named reviewer.
 *   pnpm --filter @repo/db kb:seed-drafts
 */
import path from "node:path";
import { CONCERN_IDS, CONCERNS } from "@repo/core";
import { config } from "dotenv";
import { connectDb, disconnectDb, KnowledgeDoc, saveKnowledgeDraft } from "../index";

config({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });
await connectDb();
let created = 0;
for (const id of CONCERN_IDS) {
  if (await KnowledgeDoc.exists({ kind: "concern", key: id })) continue;
  const c = CONCERNS[id];
  await saveKnowledgeDraft(
    {
      kind: "concern",
      key: id,
      title: c.name,
      appearanceBySkinTone: "",
      lookAlikes: "",
      severityRubric: "",
      recommendedIngredients: [...c.helpfulIngredients],
      avoidIngredients: [],
      redFlags: c.alwaysRedFlag ? "Always refer to a dermatologist; never recommend products." : "",
      content: `${c.description} Typical zones: ${c.typicalZones.join(", ")}.`,
      sources: [],
    },
    "seed",
  );
  created++;
}
console.log(`Created ${created} draft(s). Review and publish them in /dashboard/knowledge.`);
await disconnectDb();
