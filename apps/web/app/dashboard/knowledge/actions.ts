"use server";

import { CONCERN_IDS, INGREDIENT_IDS, type ConcernId } from "@repo/core";
import { publishKnowledge, saveKnowledgeDraft, unpublishKnowledge } from "@repo/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth";
import { embedKnowledge, invalidateKbCache } from "@/lib/knowledge";

export interface KbActionState {
  error?: string;
  message?: string;
}

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

const KeySchema = z.object({
  kind: z.enum(["concern", "ingredient_rule"]),
  key: z.string().regex(/^[a-z0-9_-]{2,60}$/, "Key: lowercase letters, numbers, - and _ only"),
});

export async function saveDraft(_: KbActionState, form: FormData): Promise<KbActionState> {
  try {
    const { user } = await requirePlatformAdmin();
    const { kind, key } = KeySchema.parse({ kind: form.get("kind"), key: form.get("key") });
    if (kind === "concern" && !CONCERN_IDS.includes(key as ConcernId))
      return { error: "Unknown concern." };
    const recommended = list(form.get("recommendedIngredients"));
    const unknown = recommended.filter((i) => !(INGREDIENT_IDS as readonly string[]).includes(i));
    if (unknown.length) return { error: `Unknown ingredient id(s): ${unknown.join(", ")}` };
    const entry = await saveKnowledgeDraft(
      {
        kind,
        key,
        title: String(form.get("title") ?? "")
          .trim()
          .slice(0, 120),
        appearanceBySkinTone: String(form.get("appearanceBySkinTone") ?? "").slice(0, 4000),
        lookAlikes: String(form.get("lookAlikes") ?? "").slice(0, 4000),
        severityRubric: String(form.get("severityRubric") ?? "").slice(0, 4000),
        recommendedIngredients: recommended,
        avoidIngredients: list(form.get("avoidIngredients")).slice(0, 30),
        redFlags: String(form.get("redFlags") ?? "").slice(0, 2000),
        content: String(form.get("content") ?? "").slice(0, 6000),
        sources: list(form.get("sources")).slice(0, 20),
      },
      user.email,
    );
    revalidatePath(`/dashboard/knowledge`);
    return {
      message: `Saved draft v${entry.version}. Publish it after review to use it in analyses.`,
    };
  } catch (e) {
    return {
      error:
        e instanceof z.ZodError
          ? e.issues[0]!.message
          : e instanceof Error
            ? e.message
            : "Save failed.",
    };
  }
}

export async function publish(_: KbActionState, form: FormData): Promise<KbActionState> {
  try {
    await requirePlatformAdmin();
    const id = String(form.get("id"));
    const reviewer = String(form.get("reviewer") ?? "");
    const entry = await publishKnowledge(id, reviewer);
    if (!entry) return { error: "Version not found." };
    invalidateKbCache();
    const embedded = await embedKnowledge(id).catch(() => false);
    revalidatePath(`/dashboard/knowledge`);
    return {
      message: `Published v${entry.version} (reviewed by ${entry.reviewedBy}).${embedded ? " Indexed for search." : ""}`,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Publish failed." };
  }
}

export async function unpublish(kind: "concern" | "ingredient_rule", key: string): Promise<void> {
  await requirePlatformAdmin();
  await unpublishKnowledge(kind, key);
  invalidateKbCache();
  revalidatePath(`/dashboard/knowledge`);
}

export async function newRule(form: FormData): Promise<void> {
  await requirePlatformAdmin();
  const key = String(form.get("key") ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  if (key.length >= 2) redirect(`/dashboard/knowledge/ingredient_rule/${key}`);
}
