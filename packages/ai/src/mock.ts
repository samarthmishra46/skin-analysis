/**
 * Mock analysis used when no real API key is configured (or AI_MOCK=1). Deterministic per image
 * so the whole flow (upload → job → SSE → results) can be built and tested without the model.
 * Results are clearly marked with model "mock" on the scan.
 */

import { createHash } from "node:crypto";
import {
  CONCERNS,
  PARAMETER_IDS,
  resolveMarkerPoint,
  type ConcernId,
  type Point,
  type ScanProgressStage,
  type SkinAnalysis,
} from "@repo/core";

export const MOCK_MODEL = "mock";

function rng(seed: Buffer) {
  let i = 0;
  return () => {
    const v = seed[i % seed.length]! / 255;
    i++;
    return v;
  };
}

const POOL: ConcernId[] = [
  "blackheads",
  "enlarged_pores",
  "dark_circles",
  "post_inflammatory_hyperpigmentation",
  "uneven_skin_tone",
  "excess_oil",
  "fine_lines",
  "dehydration",
  "inflammatory_acne",
  "forehead_lines",
];

export function mockAnalysis(image: Buffer, landmarks?: readonly Point[] | null): SkinAnalysis {
  const r = rng(createHash("sha256").update(image).digest());
  const count = 3 + Math.floor(r() * 3);
  const start = Math.floor(r() * POOL.length);
  const picked = Array.from({ length: count }, (_, k) => POOL[(start + k) % POOL.length]!);

  const concerns = picked.map((id) => {
    const def = CONCERNS[id];
    const zones = def.typicalZones.filter((z) => z !== "full_face").slice(0, 2);
    const useZones = zones.length ? zones : (["full_face"] as const).slice();
    const score = Math.round(15 + r() * 60);
    const severity = score >= 67 ? "severe" : score >= 34 ? "moderate" : "mild";
    const points =
      def.defaultShape === "point" && landmarks && landmarks.length >= 468
        ? [resolveMarkerPoint(landmarks, useZones).point]
        : [];
    return {
      concernId: id,
      severity: severity as "mild" | "moderate" | "severe",
      score,
      confidence: Math.round((0.6 + r() * 0.35) * 100) / 100,
      zones: [...useZones],
      points: points.map((p) => ({
        x: Math.round(p.x * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
      })),
      shape: def.defaultShape,
      subtype: id === "dark_circles" ? "pigmented" : null,
      observation: `Signs of ${def.name.toLowerCase()} (demo result).`,
      redFlag: false,
      redFlagReason: null,
    };
  });

  const ingredientPlan = concerns.slice(0, 4).map((c, i) => ({
    ingredient: CONCERNS[c.concernId].helpfulIngredients[0]!,
    targetsConcerns: [c.concernId],
    priority: Math.min(3, i + 1) as 1 | 2 | 3,
    timeOfDay: "both" as const,
    cautions: null,
  }));

  return {
    imageQuality: { usable: true, issues: [] },
    profile: {
      skinType: (["oily", "dry", "combination", "normal"] as const)[Math.floor(r() * 4)]!,
      sensitivity: r() > 0.7,
      fitzpatrickEstimate: (["III", "IV", "V"] as const)[Math.floor(r() * 3)]!,
      undertone: (["warm", "neutral", "olive"] as const)[Math.floor(r() * 3)]!,
      overallScore: Math.round(55 + r() * 35),
      skinAgeEstimate: Math.round(22 + r() * 15),
    },
    parameters: PARAMETER_IDS.map((id) => ({ id, score: Math.round(45 + r() * 50) })),
    concerns,
    strengths: [
      "Good overall hydration on the cheeks (demo)",
      "Even tone across the forehead (demo)",
    ],
    ingredientPlan,
    routineNotes: [
      "This is a demo result: add a real API key to get an actual analysis.",
      "Introduce one new active at a time and patch test first.",
      "Use sunscreen every morning.",
    ],
    disclaimer: "This is a cosmetic analysis, not a medical diagnosis.",
  };
}

const MOCK_STAGES: ScanProgressStage[] = [
  "mapping_zones",
  "analysing_texture",
  "checking_pigmentation",
  "evaluating_lines",
  "building_profile",
];

/** Emit the progress stages with a short delay so the scan animation can be exercised. */
export async function mockProgress(
  onProgress: (stage: ScanProgressStage) => void,
  totalMs = Number(process.env.AI_MOCK_DELAY_MS ?? 5000),
): Promise<void> {
  for (const stage of MOCK_STAGES) {
    onProgress(stage);
    await new Promise((res) => setTimeout(res, totalMs / MOCK_STAGES.length));
  }
}
