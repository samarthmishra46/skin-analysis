/**
 * Results-screen categories: one swipeable slide + tab per category (Acne, Wrinkles, …).
 * A category is a skin parameter shown with a letter grade, an overlay style and tips.
 *
 * Zod-free (exported from `@repo/core/taxonomy` for the widget). Types from the analysis
 * schema are imported as types only.
 */

import { CONCERNS } from "./concerns";
import type { ParameterId } from "./parameters";
import type { ConcernFinding, ParameterScore, Severity, SkinAnalysis } from "./schemas/analysis";

/** Always shown, in this order (related features sit next to each other). */
export const CORE_CATEGORY_IDS = [
  "acne",
  "blackheads",
  "wrinkles",
  "fine_lines",
  "pigmentation",
  "skin_tone",
  "pores",
  "scars",
  "dark_circles",
  "eye_bags",
  "oiliness",
  "redness",
  "texture",
] as const satisfies readonly ParameterId[];

/** Shown only when the analysis found something there (never hide a finding). */
export const EXTRA_CATEGORY_IDS = [
  "hydration",
  "radiance",
  "firmness",
] as const satisfies readonly ParameterId[];

export type CategoryId = ParameterId;

/**
 * How a category's findings are drawn on the photo:
 * - boxes: a small square around each spot (acne, blackheads)
 * - outline: zone outlines with a light fill (wrinkles, fine lines)
 * - pins: dots plus a zone-name label (pigmentation, acne scars)
 * - scatter: many small dots spread over the flagged zones (pores)
 * - eye_ovals: dashed ovals on the under-eyes inside a box (dark circles, eye bags)
 * - sheen: soft highlight over the zones (oiliness)
 * - tint: soft colour wash over the zones (redness, skin tone)
 * - dotted: dotted zone outlines (texture, hydration, radiance, firmness)
 */
export type OverlayStyle =
  "boxes" | "outline" | "pins" | "scatter" | "eye_ovals" | "sheen" | "tint" | "dotted";

export const GRADES = ["A", "B", "C", "D"] as const;
export type Grade = (typeof GRADES)[number];

export interface CategoryDef {
  id: CategoryId;
  label: string;
  overlay: OverlayStyle;
  /** Overlay colour (on a photo, so fixed rather than brand-themed). */
  colour: string;
  /** Word shown next to grade A ("None", or "Smooth" for texture). */
  clearWord: string;
  /** Fallback tips when the analysis has none: [grade A, grades B–D]. */
  tips: { clear: readonly string[]; found: readonly string[] };
}

export const CATEGORIES: Record<CategoryId, CategoryDef> = {
  acne: {
    id: "acne",
    label: "Acne",
    overlay: "boxes",
    colour: "#facc15",
    clearWord: "None",
    tips: {
      clear: [
        "No significant acne detected. Continue your current routine and a non-comedogenic sunscreen.",
      ],
      found: [
        "Use a gentle salicylic acid or niacinamide product on breakout-prone areas.",
        "Keep moisturiser and sunscreen non-comedogenic, and avoid picking spots.",
      ],
    },
  },
  wrinkles: {
    id: "wrinkles",
    label: "Wrinkles",
    overlay: "outline",
    colour: "#22d3ee",
    clearWord: "None",
    tips: {
      clear: ["Few visible lines. Daily sunscreen is the best way to keep it that way."],
      found: [
        "Maintain hydration with a peptide-rich moisturiser to support skin elasticity.",
        "A gentle retinol or bakuchiol at night and sunscreen every morning help soften fine lines.",
      ],
    },
  },
  pigmentation: {
    id: "pigmentation",
    label: "Pigmentation",
    overlay: "pins",
    colour: "#f59e0b",
    clearWord: "None",
    tips: {
      clear: ["Your tone looks even. Keep using sunscreen daily to prevent new spots."],
      found: [
        "Vitamin C in the morning and niacinamide or alpha arbutin help fade dark spots over time.",
        "Use broad-spectrum sunscreen every day and reapply outdoors; sun makes spots darker.",
      ],
    },
  },
  pores: {
    id: "pores",
    label: "Pores",
    overlay: "scatter",
    colour: "#fde047",
    clearWord: "None",
    tips: {
      clear: ["Pores look refined. Keep cleansing gently morning and night."],
      found: [
        "A salicylic acid cleanser or serum 2–3 times a week helps keep pores clear.",
        "Niacinamide can make pores look smaller; use an oil-free moisturiser.",
      ],
    },
  },
  dark_circles: {
    id: "dark_circles",
    label: "Dark Circles",
    overlay: "eye_ovals",
    colour: "#ef4444",
    clearWord: "None",
    tips: {
      clear: ["Your under-eyes look bright. A light eye cream keeps the area hydrated."],
      found: [
        "An eye cream with caffeine, vitamin C or niacinamide can brighten the under-eye area.",
        "Regular sleep, hydration and sunscreen around the eyes also help.",
      ],
    },
  },
  oiliness: {
    id: "oiliness",
    label: "Oiliness",
    overlay: "sheen",
    colour: "#fef9c3",
    clearWord: "None",
    tips: {
      clear: ["Oil balance looks good. Stick with a gentle cleanser and light moisturiser."],
      found: [
        "Use a gentle foaming cleanser and a lightweight, oil-free gel moisturiser.",
        "Niacinamide and clay masks once a week can help control shine on the T-zone.",
      ],
    },
  },
  redness: {
    id: "redness",
    label: "Redness",
    overlay: "tint",
    colour: "#f43f5e",
    clearWord: "None",
    tips: {
      clear: ["Little visible redness. Keep using gentle, fragrance-free products."],
      found: [
        "Soothing ingredients like centella, panthenol and niacinamide help calm redness.",
        "Avoid harsh scrubs and hot water, and use a mineral sunscreen.",
      ],
    },
  },
  texture: {
    id: "texture",
    label: "Texture",
    overlay: "dotted",
    colour: "#a78bfa",
    clearWord: "Smooth",
    tips: {
      clear: ["Your skin surface looks smooth. Keep exfoliation gentle and occasional."],
      found: [
        "A gentle AHA or PHA exfoliant 1–2 times a week helps smooth uneven texture.",
        "Follow with a ceramide moisturiser to support the skin barrier.",
      ],
    },
  },
  hydration: {
    id: "hydration",
    label: "Hydration",
    overlay: "dotted",
    colour: "#38bdf8",
    clearWord: "Good",
    tips: {
      clear: ["Skin looks well hydrated."],
      found: [
        "Layer a hyaluronic acid serum under a ceramide moisturiser, morning and night.",
        "Avoid very hot showers and harsh cleansers that strip moisture.",
      ],
    },
  },
  radiance: {
    id: "radiance",
    label: "Radiance",
    overlay: "dotted",
    colour: "#fbbf24",
    clearWord: "Good",
    tips: {
      clear: ["Skin looks bright and healthy."],
      found: [
        "Vitamin C in the morning and gentle weekly exfoliation can restore glow.",
        "Hydration and daily sunscreen keep skin looking bright.",
      ],
    },
  },
  firmness: {
    id: "firmness",
    label: "Firmness",
    overlay: "dotted",
    colour: "#c084fc",
    clearWord: "Good",
    tips: {
      clear: ["Skin looks firm."],
      found: [
        "Peptides and a gentle retinol at night support firmer-looking skin.",
        "Daily sunscreen helps protect skin elasticity.",
      ],
    },
  },
  blackheads: {
    id: "blackheads",
    label: "Blackheads",
    overlay: "boxes",
    colour: "#f8fafc",
    clearWord: "None",
    tips: {
      clear: ["Few blackheads visible. Keep cleansing gently, especially around the nose."],
      found: [
        "A salicylic acid (BHA) cleanser or toner 2–3 times a week helps clear blackheads.",
        "Don't squeeze them; a weekly clay mask on the nose and chin helps keep pores clear.",
      ],
    },
  },
  eye_bags: {
    id: "eye_bags",
    label: "Eye Bags",
    overlay: "eye_ovals",
    colour: "#818cf8",
    clearWord: "None",
    tips: {
      clear: ["Your under-eyes look smooth. A light eye cream keeps the area hydrated."],
      found: [
        "A cooling eye gel with caffeine in the morning can reduce visible puffiness.",
        "Enough sleep, less salt late in the day and an extra pillow can help too.",
      ],
    },
  },
  fine_lines: {
    id: "fine_lines",
    label: "Fine Lines",
    overlay: "outline",
    colour: "#a5f3fc",
    clearWord: "None",
    tips: {
      clear: ["Very few fine lines. Moisturiser and daily sunscreen keep skin smooth."],
      found: [
        "Hyaluronic acid and a peptide moisturiser plump the skin so fine lines look softer.",
        "A gentle retinol or bakuchiol a few nights a week, plus sunscreen every morning.",
      ],
    },
  },
  skin_tone: {
    id: "skin_tone",
    label: "Skin Tone",
    overlay: "tint",
    colour: "#d97706",
    clearWord: "Even",
    tips: {
      clear: ["Your skin tone looks even. Daily sunscreen helps keep it that way."],
      found: [
        "Niacinamide or vitamin C used daily helps even out the overall skin tone.",
        "Broad-spectrum sunscreen every day prevents uneven tanning.",
      ],
    },
  },
  scars: {
    id: "scars",
    label: "Acne Scars",
    overlay: "pins",
    colour: "#fb7185",
    clearWord: "None",
    tips: {
      clear: ["No noticeable acne scars. Avoid picking spots to keep it that way."],
      found: [
        "A gentle AHA exfoliant and niacinamide can soften the look of shallow marks over time.",
        "Deeper scars respond best to in-clinic treatments; a dermatologist can advise.",
      ],
    },
  },
};

export const GRADE_WORDS: Record<Exclude<Grade, "A">, string> = {
  B: "Mild",
  C: "Moderate",
  D: "Severe",
};

/** Parameter score (higher = better) → grade. */
export function gradeFromScore(score: number): Grade {
  if (score >= 75) return "A";
  if (score >= 50) return "B";
  if (score >= 25) return "C";
  return "D";
}

const SEVERITY_GRADE: Record<Severity, Grade> = { mild: "B", moderate: "C", severe: "D" };

function worse(a: Grade, b: Grade): Grade {
  return GRADES.indexOf(a) >= GRADES.indexOf(b) ? a : b;
}

/** The grade shown for a category: the worse of the score band and the worst finding. */
export function categoryGrade(score: number, findings: readonly ConcernFinding[]): Grade {
  return findings.reduce<Grade>(
    (g, f) => worse(g, SEVERITY_GRADE[f.severity]),
    gradeFromScore(score),
  );
}

export function gradeWord(id: CategoryId, grade: Grade): string {
  return grade === "A" ? CATEGORIES[id].clearWord : GRADE_WORDS[grade];
}

/** Category a finding belongs to (its parameter), or null for red-flag-only concerns. */
export function categoryOf(f: ConcernFinding): CategoryId | null {
  return CONCERNS[f.concernId].parameter;
}

export interface CategoryView {
  id: CategoryId;
  label: string;
  grade: Grade;
  word: string;
  score: number;
  findings: ConcernFinding[];
  tips: string[];
  /** Some findings need a dermatologist: no product tips. */
  redFlag: boolean;
}

export const RED_FLAG_TIP =
  "Some of what we noticed here is worth showing a dermatologist. We haven't suggested products for it.";

type AnalysisLike = Pick<SkinAnalysis, "parameters" | "concerns"> & {
  /** Absent on scans made before categoryNotes existed. */
  categoryNotes?: SkinAnalysis["categoryNotes"] | null;
};

/** Build the tabs for the results screen: core categories plus extras that have findings. */
export function buildCategoryViews(a: AnalysisLike): CategoryView[] {
  const scores = new Map<ParameterId, number>(
    a.parameters.map((p: ParameterScore) => [p.id, p.score]),
  );
  const notes = new Map((a.categoryNotes ?? []).map((n) => [n.id, n.tips]));
  const ids: CategoryId[] = [
    ...CORE_CATEGORY_IDS,
    ...EXTRA_CATEGORY_IDS.filter((id) => a.concerns.some((f) => categoryOf(f) === id)),
  ];
  return ids.map((id) => {
    const def = CATEGORIES[id];
    const findings = a.concerns.filter((f) => categoryOf(f) === id);
    const score = scores.get(id) ?? 100;
    const grade = categoryGrade(score, findings);
    const redFlag = findings.some((f) => f.redFlag);
    const own = (notes.get(id) ?? []).filter((t) => t.trim().length > 0);
    const tips = redFlag
      ? [RED_FLAG_TIP]
      : own.length
        ? own
        : [...(grade === "A" ? def.tips.clear : def.tips.found)];
    return {
      id,
      label: def.label,
      grade,
      word: gradeWord(id, grade),
      score,
      findings,
      tips,
      redFlag,
    };
  });
}

/**
 * Consumer skin-tone words from the Fitzpatrick estimate. Descriptive only; brands can
 * override the words (widget attribute / block setting).
 */
export const SKIN_TONE_LABELS: Record<"I" | "II" | "III" | "IV" | "V" | "VI", string> = {
  I: "Fair",
  II: "Light",
  III: "Wheatish",
  IV: "Tan",
  V: "Brown",
  VI: "Deep",
};
