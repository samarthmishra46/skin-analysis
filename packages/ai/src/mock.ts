/**
 * Mock analysis used when no real API key is configured (or AI_MOCK=1). Deterministic per image
 * so the whole flow (upload → job → SSE → results) can be built and tested without the model.
 * Results are clearly marked with model "mock" on the scan.
 */

import { createHash } from "node:crypto";
import {
  CATEGORIES,
  CONCERNS,
  CORE_CATEGORY_IDS,
  PARAMETER_IDS,
  samplePointsInShape,
  seededRandom,
  severityFromScore,
  zoneShape,
  type ConcernId,
  type Point,
  type ScanProgressStage,
  type SkinAnalysis,
  type ZoneId,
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

interface MockSpec {
  id: ConcernId;
  zones: ZoneId[];
  /** Points to place for point findings (0 for area findings). */
  points: number;
  /** Score range (concern severity, higher = worse). */
  score: [number, number];
}

/** Always present, so the demo shows every overlay style. */
const CORE: MockSpec[] = [
  { id: "inflammatory_acne", zones: ["left_cheek", "chin"], points: 2, score: [15, 30] },
  { id: "forehead_lines", zones: ["forehead"], points: 0, score: [25, 45] },
  { id: "crows_feet", zones: ["left_crows_feet", "right_crows_feet"], points: 0, score: [20, 32] },
  {
    id: "dark_spots",
    zones: ["forehead", "left_cheek", "right_cheek"],
    points: 5,
    score: [15, 32],
  },
  {
    id: "enlarged_pores",
    zones: ["nose_tip", "left_cheek", "right_cheek", "forehead"],
    points: 20,
    score: [36, 60],
  },
  { id: "dark_circles", zones: ["left_under_eye", "right_under_eye"], points: 0, score: [20, 45] },
];

/** Some of these, picked per image. */
const OPTIONAL: MockSpec[] = [
  { id: "excess_oil", zones: ["forehead", "nose_bridge", "nose_tip"], points: 0, score: [35, 55] },
  { id: "redness", zones: ["left_cheek", "right_cheek"], points: 0, score: [15, 30] },
  { id: "rough_texture", zones: ["left_cheek", "right_cheek"], points: 0, score: [15, 30] },
  { id: "dehydration", zones: ["left_cheek", "right_cheek"], points: 0, score: [15, 30] },
  { id: "blackheads", zones: ["nose_tip", "chin"], points: 8, score: [20, 40] },
  {
    id: "under_eye_puffiness",
    zones: ["left_under_eye", "right_under_eye"],
    points: 0,
    score: [15, 30],
  },
  { id: "fine_lines", zones: ["left_under_eye", "right_under_eye"], points: 0, score: [15, 30] },
  { id: "uneven_skin_tone", zones: ["left_cheek", "right_cheek"], points: 0, score: [15, 30] },
  { id: "atrophic_acne_scars", zones: ["left_cheek", "right_cheek"], points: 4, score: [15, 30] },
];

function round3(p: Point): Point {
  return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
}

export function mockAnalysis(image: Buffer, landmarks?: readonly Point[] | null): SkinAnalysis {
  const digest = createHash("sha256").update(image).digest();
  const r = rng(digest);
  const hasMesh = !!landmarks && landmarks.length >= 468;
  const specs = [...CORE, ...OPTIONAL.filter(() => r() > 0.4)];

  const concerns = specs.map((spec) => {
    const def = CONCERNS[spec.id];
    const score = Math.round(spec.score[0] + r() * (spec.score[1] - spec.score[0]));
    let points: Point[] = [];
    if (spec.points > 0 && hasMesh) {
      const rand = seededRandom(`${digest.toString("hex")}:${spec.id}`);
      const per = Math.ceil(spec.points / spec.zones.length);
      points = spec.zones
        .flatMap((z) => samplePointsInShape(zoneShape(landmarks, z), per, rand, 0.012))
        .slice(0, spec.points)
        .map(round3);
    }
    return {
      concernId: spec.id,
      severity: severityFromScore(score),
      score,
      confidence: Math.round((0.6 + r() * 0.35) * 100) / 100,
      zones: [...spec.zones],
      points,
      shape: spec.points > 0 ? ("point" as const) : ("area" as const),
      subtype: spec.id === "dark_circles" ? "pigmented" : null,
      observation: `Signs of ${def.name.toLowerCase()} (demo result).`,
      redFlag: false,
      redFlagReason: null,
    };
  });

  // Parameter scores consistent with the findings (higher = better).
  const worst = new Map<string, number>();
  for (const c of concerns) {
    const p = CONCERNS[c.concernId].parameter;
    if (p) worst.set(p, Math.max(worst.get(p) ?? 0, c.score));
  }
  const parameters = PARAMETER_IDS.map((id) => {
    const w = worst.get(id);
    return { id, score: w == null ? Math.round(78 + r() * 18) : Math.min(74, 100 - w) };
  });

  const categoryNotes = PARAMETER_IDS.filter(
    (id) => (CORE_CATEGORY_IDS as readonly string[]).includes(id) || worst.has(id),
  ).map((id) => ({
    id,
    tips: [...(worst.has(id) ? CATEGORIES[id].tips.found : CATEGORIES[id].tips.clear)],
  }));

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
      overallScore: Math.round(62 + r() * 25),
      skinAgeEstimate: Math.round(22 + r() * 15),
    },
    parameters,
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
    categoryNotes,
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
