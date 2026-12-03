/**
 * Skin parameters shown as 0–100 bars on the results screen.
 * Direction: HIGHER IS BETTER (100 = no visible issue). Concern scores are the opposite
 * (higher = more severe) — see concerns.ts.
 */

export const PARAMETER_IDS = [
  "pigmentation",
  "acne",
  "pores",
  "wrinkles",
  "texture",
  "hydration",
  "oiliness",
  "redness",
  "dark_circles",
  "radiance",
  "firmness",
  "blackheads",
  "eye_bags",
  "fine_lines",
  "skin_tone",
  "scars",
] as const;

export type ParameterId = (typeof PARAMETER_IDS)[number];

export interface SkinParameter {
  id: ParameterId;
  label: string;
  /** What a high score means, for tooltips. */
  highMeans: string;
}

export const SKIN_PARAMETERS: Record<ParameterId, SkinParameter> = {
  pigmentation: { id: "pigmentation", label: "Even tone", highMeans: "Few dark spots or patches" },
  acne: { id: "acne", label: "Clarity", highMeans: "Few active breakouts" },
  pores: { id: "pores", label: "Pores", highMeans: "Pores look refined" },
  wrinkles: { id: "wrinkles", label: "Smoothness", highMeans: "Few visible lines" },
  texture: { id: "texture", label: "Texture", highMeans: "Skin surface looks smooth" },
  hydration: { id: "hydration", label: "Hydration", highMeans: "Skin looks well hydrated" },
  oiliness: { id: "oiliness", label: "Oil balance", highMeans: "Little excess shine" },
  redness: { id: "redness", label: "Calmness", highMeans: "Little visible redness" },
  dark_circles: { id: "dark_circles", label: "Eye area", highMeans: "Under-eyes look bright" },
  radiance: { id: "radiance", label: "Radiance", highMeans: "Skin looks bright and healthy" },
  firmness: { id: "firmness", label: "Firmness", highMeans: "Skin looks firm and lifted" },
  blackheads: { id: "blackheads", label: "Blackheads", highMeans: "Few visible blackheads" },
  eye_bags: { id: "eye_bags", label: "Eye bags", highMeans: "Under-eyes look smooth, not puffy" },
  fine_lines: {
    id: "fine_lines",
    label: "Fine lines",
    highMeans: "Few fine lines or crepey areas",
  },
  skin_tone: {
    id: "skin_tone",
    label: "Tone evenness",
    highMeans: "Colour looks even across the face, without blotchy areas",
  },
  scars: { id: "scars", label: "Scars", highMeans: "Few visible acne scars or marks" },
};
