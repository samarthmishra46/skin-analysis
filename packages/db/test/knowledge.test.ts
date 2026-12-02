import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ALL_MODELS,
  connectDb,
  disconnectDb,
  kbVersionOf,
  latestKnowledge,
  publishedKnowledge,
  publishKnowledge,
  saveKnowledgeDraft,
  unpublishKnowledge,
  type KnowledgeInput,
} from "../src/index";

let mongod: MongoMemoryServer;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri("skin_kb_test"));
  await Promise.all(ALL_MODELS.map((m) => m.syncIndexes()));
});
afterAll(async () => {
  await disconnectDb();
  await mongod?.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

const input = (over: Partial<KnowledgeInput> = {}): KnowledgeInput => ({
  kind: "concern",
  key: "dark_circles",
  title: "Dark circles",
  appearanceBySkinTone: "v",
  lookAlikes: "",
  severityRubric: "",
  recommendedIngredients: ["caffeine"],
  avoidIngredients: [],
  redFlags: "",
  content: "",
  sources: [],
  ...over,
});

describe("knowledge base", () => {
  it("versions every save; drafts are not published", async () => {
    const v1 = await saveKnowledgeDraft(input(), "a@x");
    const v2 = await saveKnowledgeDraft(input({ appearanceBySkinTone: "v2" }), "a@x");
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(await publishedKnowledge()).toEqual([]);
    expect(kbVersionOf(await publishedKnowledge())).toBe("static");
    expect((await latestKnowledge("concern"))[0]!.version).toBe(2);
  });

  it("publishing needs a reviewer, archives the previous version, and changes kbVersion", async () => {
    const v1 = await saveKnowledgeDraft(input(), "a@x");
    await expect(publishKnowledge(v1.id, "  ")).rejects.toThrow(/reviewer/);
    await publishKnowledge(v1.id, "Dr. A");
    const k1 = kbVersionOf(await publishedKnowledge());
    expect(k1).toMatch(/^kb-[0-9a-f]{12}$/);
    const v2 = await saveKnowledgeDraft(input({ appearanceBySkinTone: "v2" }), "a@x");
    expect((await publishedKnowledge())[0]!.version).toBe(1); // draft v2 not live yet
    await publishKnowledge(v2.id, "Dr. B");
    const live = await publishedKnowledge();
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ version: 2, reviewedBy: "Dr. B", appearanceBySkinTone: "v2" });
    expect(kbVersionOf(live)).not.toBe(k1);
  });

  it("unpublish removes an entry from the prompts; kbVersion is order-independent", async () => {
    const a = await saveKnowledgeDraft(input(), "x");
    const b = await saveKnowledgeDraft(
      input({ kind: "ingredient_rule", key: "bp-retinoid", content: "alternate nights" }),
      "x",
    );
    await publishKnowledge(a.id, "Dr. A");
    await publishKnowledge(b.id, "Dr. A");
    const both = await publishedKnowledge();
    expect(both.map((e) => e.kind)).toEqual(["concern", "ingredient_rule"]);
    expect(kbVersionOf([...both].reverse())).toBe(kbVersionOf(both));
    await unpublishKnowledge("ingredient_rule", "bp-retinoid");
    expect((await publishedKnowledge()).map((e) => e.key)).toEqual(["dark_circles"]);
  });
});
