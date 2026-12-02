/**
 * Maps the model's streamed JSON to real progress stages for the scan animation (plan §3 Step C).
 * Stages only move forward.
 */

import { CONCERNS, SCAN_PROGRESS_STAGES, type ConcernId, type ScanProgressStage } from "@repo/core";

const ORDER = new Map(SCAN_PROGRESS_STAGES.map((s, i) => [s, i]));

export function stageIndex(stage: ScanProgressStage): number {
  return ORDER.get(stage) ?? 0;
}

const LINE_CATEGORIES = new Set(["ageing", "eye_area"]);
const PIGMENT_CATEGORIES = new Set(["pigmentation", "post_acne"]);

/** Infer the stage from the partial JSON text produced so far. */
export function stageFromPartialJson(text: string): ScanProgressStage {
  const has = (key: string) => text.includes(`"${key}"`);
  if (has("strengths") || has("ingredientPlan") || has("routineNotes")) return "building_profile";
  if (has("concerns")) {
    const ids = [...text.matchAll(/"concernId"\s*:\s*"([a-z_]+)"/g)].map((m) => m[1] as ConcernId);
    const cats = ids.map((id) => CONCERNS[id]?.category).filter(Boolean);
    if (cats.some((c) => LINE_CATEGORIES.has(c!))) return "evaluating_lines";
    if (cats.some((c) => PIGMENT_CATEGORIES.has(c!)) || ids.length >= 2)
      return "checking_pigmentation";
    return "analysing_texture";
  }
  if (has("parameters") || has("profile")) return "analysing_texture";
  return "mapping_zones";
}

/** Wraps a progress callback so it only fires when the stage advances. */
export function forwardOnly(
  onProgress?: (stage: ScanProgressStage) => void | Promise<void>,
): (stage: ScanProgressStage) => void {
  let current = -1;
  return (stage) => {
    const idx = stageIndex(stage);
    if (idx <= current) return;
    current = idx;
    void Promise.resolve(onProgress?.(stage)).catch(() => {});
  };
}
