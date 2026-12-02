/**
 * Concern taxonomy. Cosmetic, non-diagnostic: anything that resembles a medical condition
 * uses `possible: true` (UI says "Signs of possible …") and red flags never produce product
 * recommendations — they route to "Please consult a dermatologist".
 *
 * Concern scores: 0–100, HIGHER = MORE SEVERE.
 */

import type { IngredientId } from "./ingredients";
import type { ParameterId } from "./parameters";
import type { ZoneId } from "./zones";

export const CONCERN_CATEGORIES = [
  "acne_pores",
  "post_acne",
  "pigmentation",
  "eye_area",
  "ageing",
  "texture_hydration",
  "redness_sensitivity",
  "other",
] as const;
export type ConcernCategory = (typeof CONCERN_CATEGORIES)[number];

export const CONCERN_CATEGORY_LABELS: Record<ConcernCategory, string> = {
  acne_pores: "Acne & pores",
  post_acne: "Post-acne marks",
  pigmentation: "Pigmentation",
  eye_area: "Eye area",
  ageing: "Lines & firmness",
  texture_hydration: "Texture & hydration",
  redness_sensitivity: "Redness & sensitivity",
  other: "Other",
};

export const CONCERN_IDS = [
  // Acne and pores
  "blackheads",
  "whiteheads",
  "inflammatory_acne",
  "nodulocystic_acne",
  "enlarged_pores",
  "excess_oil",
  "milia",
  // Post-acne
  "post_inflammatory_hyperpigmentation",
  "post_inflammatory_erythema",
  "atrophic_acne_scars",
  // Pigmentation
  "hyperpigmentation",
  "dark_spots",
  "melasma_like_patches",
  "uneven_skin_tone",
  "sun_damage",
  "freckles",
  "perioral_darkening",
  "periorbital_hyperpigmentation",
  // Eye area
  "dark_circles",
  "under_eye_puffiness",
  "crows_feet",
  // Ageing
  "fine_lines",
  "forehead_lines",
  "frown_lines",
  "nasolabial_folds",
  "loss_of_firmness",
  "crepey_texture",
  // Texture and hydration
  "rough_texture",
  "dryness",
  "dehydration",
  "dullness",
  // Redness and sensitivity
  "redness",
  "visible_capillaries",
  "rosacea_like_redness",
  "irritation",
  // Other
  "scars",
  "lesion_to_check",
] as const;

export type ConcernId = (typeof CONCERN_IDS)[number];

export type ConcernShape = "point" | "area";

export interface Concern {
  id: ConcernId;
  name: string;
  /** One plain-language line: what it is. */
  description: string;
  category: ConcernCategory;
  typicalZones: readonly ZoneId[];
  /** Default marker style: pins for point findings, translucent outlines for areas. */
  defaultShape: ConcernShape;
  /** Parameter bar this concern pulls down. */
  parameter: ParameterId | null;
  helpfulIngredients: readonly IngredientId[];
  /** Resembles a medical condition: always phrase as "possible", never diagnose. */
  possible?: boolean;
  /** Always a red flag: no products, show "consult a dermatologist". */
  alwaysRedFlag?: boolean;
  subtypes?: readonly { id: string; name: string }[];
}

const T_ZONE: readonly ZoneId[] = ["forehead", "nose_bridge", "nose_tip", "chin"];
const CHEEKS: readonly ZoneId[] = ["left_cheek", "right_cheek"];
const UNDER_EYES: readonly ZoneId[] = ["left_under_eye", "right_under_eye"];
const JAW: readonly ZoneId[] = ["left_jawline", "right_jawline", "chin"];

export const CONCERNS: Record<ConcernId, Concern> = {
  blackheads: {
    id: "blackheads",
    name: "Blackheads",
    description: "Open clogged pores that look dark at the surface.",
    category: "acne_pores",
    typicalZones: ["nose_tip", "nose_bridge", "chin", "forehead"],
    defaultShape: "point",
    parameter: "pores",
    helpfulIngredients: ["salicylic_acid", "niacinamide", "adapalene", "zinc"],
  },
  whiteheads: {
    id: "whiteheads",
    name: "Whiteheads",
    description: "Small closed bumps from clogged pores (closed comedones).",
    category: "acne_pores",
    typicalZones: [...T_ZONE, ...CHEEKS],
    defaultShape: "point",
    parameter: "acne",
    helpfulIngredients: ["salicylic_acid", "adapalene", "aha", "niacinamide"],
  },
  inflammatory_acne: {
    id: "inflammatory_acne",
    name: "Active breakouts",
    description: "Red, raised spots or pimples (papules and pustules).",
    category: "acne_pores",
    typicalZones: [...CHEEKS, ...JAW, "forehead"],
    defaultShape: "point",
    parameter: "acne",
    helpfulIngredients: [
      "benzoyl_peroxide",
      "salicylic_acid",
      "azelaic_acid",
      "niacinamide",
      "sulfur",
    ],
  },
  nodulocystic_acne: {
    id: "nodulocystic_acne",
    name: "Deep, painful breakouts",
    description: "Large, deep or cyst-like breakouts that need a dermatologist's care.",
    category: "acne_pores",
    typicalZones: [...CHEEKS, ...JAW],
    defaultShape: "point",
    parameter: "acne",
    helpfulIngredients: [],
    alwaysRedFlag: true,
  },
  enlarged_pores: {
    id: "enlarged_pores",
    name: "Visible pores",
    description: "Pores that look larger, often on the nose and cheeks.",
    category: "acne_pores",
    typicalZones: ["nose_tip", ...CHEEKS, "forehead"],
    defaultShape: "area",
    parameter: "pores",
    helpfulIngredients: ["niacinamide", "salicylic_acid", "retinol", "zinc"],
  },
  excess_oil: {
    id: "excess_oil",
    name: "Excess oil",
    description: "Shine from extra sebum, usually across the T-zone.",
    category: "acne_pores",
    typicalZones: T_ZONE,
    defaultShape: "area",
    parameter: "oiliness",
    helpfulIngredients: ["niacinamide", "zinc", "salicylic_acid"],
  },
  milia: {
    id: "milia",
    name: "Milia",
    description: "Tiny, hard white bumps, often around the eyes.",
    category: "acne_pores",
    typicalZones: [...UNDER_EYES, "left_upper_eyelid", "right_upper_eyelid", ...CHEEKS],
    defaultShape: "point",
    parameter: "texture",
    helpfulIngredients: ["aha", "retinol"],
  },
  post_inflammatory_hyperpigmentation: {
    id: "post_inflammatory_hyperpigmentation",
    name: "Acne marks (brown)",
    description: "Flat brown marks left behind after breakouts heal.",
    category: "post_acne",
    typicalZones: [...CHEEKS, ...JAW, "forehead"],
    defaultShape: "point",
    parameter: "pigmentation",
    helpfulIngredients: [
      "azelaic_acid",
      "niacinamide",
      "alpha_arbutin",
      "tranexamic_acid",
      "vitamin_c",
      "broad_spectrum_spf",
    ],
  },
  post_inflammatory_erythema: {
    id: "post_inflammatory_erythema",
    name: "Acne marks (red)",
    description: "Flat pink or red marks left behind after breakouts.",
    category: "post_acne",
    typicalZones: [...CHEEKS, ...JAW],
    defaultShape: "point",
    parameter: "redness",
    helpfulIngredients: ["azelaic_acid", "niacinamide", "centella", "broad_spectrum_spf"],
  },
  atrophic_acne_scars: {
    id: "atrophic_acne_scars",
    name: "Acne scars",
    description: "Small dents or depressions in the skin left by past acne.",
    category: "post_acne",
    typicalZones: [...CHEEKS, "left_temple", "right_temple"],
    defaultShape: "area",
    parameter: "texture",
    helpfulIngredients: ["retinol", "aha", "peptides"],
    subtypes: [
      { id: "ice_pick", name: "Ice-pick" },
      { id: "boxcar", name: "Boxcar" },
      { id: "rolling", name: "Rolling" },
    ],
  },
  hyperpigmentation: {
    id: "hyperpigmentation",
    name: "Hyperpigmentation",
    description: "Areas of skin that look darker than the surrounding skin.",
    category: "pigmentation",
    typicalZones: [...CHEEKS, "forehead", "perioral"],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: [
      "niacinamide",
      "alpha_arbutin",
      "tranexamic_acid",
      "vitamin_c",
      "azelaic_acid",
      "broad_spectrum_spf",
    ],
  },
  dark_spots: {
    id: "dark_spots",
    name: "Dark spots",
    description: "Distinct small brown spots, often from sun exposure.",
    category: "pigmentation",
    typicalZones: [...CHEEKS, "forehead", "left_temple", "right_temple"],
    defaultShape: "point",
    parameter: "pigmentation",
    helpfulIngredients: [
      "alpha_arbutin",
      "vitamin_c",
      "kojic_acid",
      "tranexamic_acid",
      "broad_spectrum_spf",
    ],
  },
  melasma_like_patches: {
    id: "melasma_like_patches",
    name: "Patchy pigmentation",
    description: "Possible symmetrical brown patches on cheeks, forehead or upper lip.",
    category: "pigmentation",
    typicalZones: [...CHEEKS, "forehead", "perioral", "nose_bridge"],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: [
      "tranexamic_acid",
      "azelaic_acid",
      "niacinamide",
      "alpha_arbutin",
      "broad_spectrum_spf",
    ],
    possible: true,
  },
  uneven_skin_tone: {
    id: "uneven_skin_tone",
    name: "Uneven tone",
    description: "Skin colour that varies across the face.",
    category: "pigmentation",
    typicalZones: ["full_face"],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: [
      "niacinamide",
      "vitamin_c",
      "licorice_extract",
      "aha",
      "broad_spectrum_spf",
    ],
  },
  sun_damage: {
    id: "sun_damage",
    name: "Sun tan & damage",
    description: "Tanning or sun-related darkening on exposed areas.",
    category: "pigmentation",
    typicalZones: ["forehead", "nose_tip", ...CHEEKS],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: ["vitamin_c", "niacinamide", "aha", "broad_spectrum_spf"],
  },
  freckles: {
    id: "freckles",
    name: "Freckles",
    description: "Small, light-brown flat spots that darken with sun.",
    category: "pigmentation",
    typicalZones: ["nose_bridge", "nose_tip", ...CHEEKS],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: ["vitamin_c", "broad_spectrum_spf"],
  },
  perioral_darkening: {
    id: "perioral_darkening",
    name: "Darkening around the mouth",
    description: "Skin around the mouth that looks darker than the rest of the face.",
    category: "pigmentation",
    typicalZones: ["perioral"],
    defaultShape: "area",
    parameter: "pigmentation",
    helpfulIngredients: [
      "niacinamide",
      "azelaic_acid",
      "tranexamic_acid",
      "ceramides",
      "broad_spectrum_spf",
    ],
  },
  periorbital_hyperpigmentation: {
    id: "periorbital_hyperpigmentation",
    name: "Darkening around the eyes",
    description: "Brownish darkening on the eyelids and around the eyes.",
    category: "pigmentation",
    typicalZones: [...UNDER_EYES, "left_upper_eyelid", "right_upper_eyelid"],
    defaultShape: "area",
    parameter: "dark_circles",
    helpfulIngredients: ["niacinamide", "vitamin_c", "tranexamic_acid", "broad_spectrum_spf"],
  },
  dark_circles: {
    id: "dark_circles",
    name: "Dark circles",
    description: "Darkness under the eyes from pigment, visible vessels or shadowing.",
    category: "eye_area",
    typicalZones: UNDER_EYES,
    defaultShape: "area",
    parameter: "dark_circles",
    helpfulIngredients: ["caffeine", "vitamin_c", "niacinamide", "peptides", "retinol"],
    subtypes: [
      { id: "pigmented", name: "Pigmented (brown)" },
      { id: "vascular", name: "Vascular (blue/purple)" },
      { id: "structural", name: "Shadow / structural" },
    ],
  },
  under_eye_puffiness: {
    id: "under_eye_puffiness",
    name: "Puffiness",
    description: "Swelling or bags under the eyes.",
    category: "eye_area",
    typicalZones: UNDER_EYES,
    defaultShape: "area",
    parameter: "dark_circles",
    helpfulIngredients: ["caffeine", "peptides", "green_tea"],
  },
  crows_feet: {
    id: "crows_feet",
    name: "Crow's feet",
    description: "Fine lines fanning out from the outer corners of the eyes.",
    category: "eye_area",
    typicalZones: ["left_crows_feet", "right_crows_feet"],
    defaultShape: "area",
    parameter: "wrinkles",
    helpfulIngredients: ["retinol", "peptides", "hyaluronic_acid", "broad_spectrum_spf"],
  },
  fine_lines: {
    id: "fine_lines",
    name: "Fine lines",
    description: "Shallow lines that appear with expression or dryness.",
    category: "ageing",
    typicalZones: [...UNDER_EYES, "forehead", ...CHEEKS],
    defaultShape: "area",
    parameter: "wrinkles",
    helpfulIngredients: ["retinol", "peptides", "hyaluronic_acid", "bakuchiol"],
  },
  forehead_lines: {
    id: "forehead_lines",
    name: "Forehead lines",
    description: "Horizontal lines across the forehead.",
    category: "ageing",
    typicalZones: ["forehead"],
    defaultShape: "area",
    parameter: "wrinkles",
    helpfulIngredients: ["retinol", "peptides", "hyaluronic_acid"],
  },
  frown_lines: {
    id: "frown_lines",
    name: "Frown lines",
    description: "Vertical lines between the eyebrows.",
    category: "ageing",
    typicalZones: ["glabella"],
    defaultShape: "area",
    parameter: "wrinkles",
    helpfulIngredients: ["retinol", "peptides"],
  },
  nasolabial_folds: {
    id: "nasolabial_folds",
    name: "Smile lines",
    description: "Lines running from the sides of the nose to the mouth corners.",
    category: "ageing",
    typicalZones: ["left_nasolabial", "right_nasolabial"],
    defaultShape: "area",
    parameter: "firmness",
    helpfulIngredients: ["retinol", "peptides", "hyaluronic_acid"],
  },
  loss_of_firmness: {
    id: "loss_of_firmness",
    name: "Loss of firmness",
    description: "Skin that looks less lifted, especially along the jaw and cheeks.",
    category: "ageing",
    typicalZones: [...JAW, ...CHEEKS],
    defaultShape: "area",
    parameter: "firmness",
    helpfulIngredients: ["peptides", "retinol", "vitamin_c"],
  },
  crepey_texture: {
    id: "crepey_texture",
    name: "Crepey skin",
    description: "Thin, finely wrinkled skin that looks like crepe paper.",
    category: "ageing",
    typicalZones: [...UNDER_EYES, ...CHEEKS],
    defaultShape: "area",
    parameter: "texture",
    helpfulIngredients: ["retinol", "peptides", "ceramides", "hyaluronic_acid"],
  },
  rough_texture: {
    id: "rough_texture",
    name: "Uneven texture",
    description: "Skin surface that looks bumpy or rough.",
    category: "texture_hydration",
    typicalZones: [...CHEEKS, "forehead", "chin"],
    defaultShape: "area",
    parameter: "texture",
    helpfulIngredients: ["aha", "pha", "retinol", "salicylic_acid"],
  },
  dryness: {
    id: "dryness",
    name: "Dryness",
    description: "Skin that looks dry, tight or flaky.",
    category: "texture_hydration",
    typicalZones: [...CHEEKS, "perioral", "forehead"],
    defaultShape: "area",
    parameter: "hydration",
    helpfulIngredients: ["ceramides", "squalane", "hyaluronic_acid", "glycerin", "panthenol"],
  },
  dehydration: {
    id: "dehydration",
    name: "Dehydration",
    description: "Dull skin with fine, crisscross dehydration lines.",
    category: "texture_hydration",
    typicalZones: [...CHEEKS, ...UNDER_EYES],
    defaultShape: "area",
    parameter: "hydration",
    helpfulIngredients: ["hyaluronic_acid", "glycerin", "panthenol", "ceramides"],
  },
  dullness: {
    id: "dullness",
    name: "Dullness",
    description: "Skin that lacks glow or looks tired.",
    category: "texture_hydration",
    typicalZones: ["full_face"],
    defaultShape: "area",
    parameter: "radiance",
    helpfulIngredients: ["vitamin_c", "aha", "niacinamide", "hyaluronic_acid"],
  },
  redness: {
    id: "redness",
    name: "Redness",
    description: "General pinkness or flushing.",
    category: "redness_sensitivity",
    typicalZones: [...CHEEKS, "nose_tip", "chin"],
    defaultShape: "area",
    parameter: "redness",
    helpfulIngredients: ["centella", "azelaic_acid", "niacinamide", "green_tea", "panthenol"],
  },
  visible_capillaries: {
    id: "visible_capillaries",
    name: "Visible capillaries",
    description: "Small visible red vessels, often around the nose and cheeks.",
    category: "redness_sensitivity",
    typicalZones: ["nose_tip", ...CHEEKS],
    defaultShape: "area",
    parameter: "redness",
    helpfulIngredients: ["centella", "niacinamide", "broad_spectrum_spf"],
  },
  rosacea_like_redness: {
    id: "rosacea_like_redness",
    name: "Persistent central redness",
    description: "Possible persistent redness across the centre of the face.",
    category: "redness_sensitivity",
    typicalZones: [...CHEEKS, "nose_tip", "chin", "forehead"],
    defaultShape: "area",
    parameter: "redness",
    helpfulIngredients: ["azelaic_acid", "centella", "niacinamide", "broad_spectrum_spf"],
    possible: true,
  },
  irritation: {
    id: "irritation",
    name: "Irritation",
    description: "Signs of a stressed or sensitised skin barrier.",
    category: "redness_sensitivity",
    typicalZones: [...CHEEKS, "perioral"],
    defaultShape: "area",
    parameter: "redness",
    helpfulIngredients: ["ceramides", "centella", "panthenol", "allantoin"],
  },
  scars: {
    id: "scars",
    name: "Scars",
    description: "Visible scars not caused by acne.",
    category: "other",
    typicalZones: ["full_face"],
    defaultShape: "point",
    parameter: "texture",
    helpfulIngredients: ["centella", "broad_spectrum_spf"],
  },
  lesion_to_check: {
    id: "lesion_to_check",
    name: "Spot worth checking",
    description: "A mole or spot that a dermatologist should look at.",
    category: "other",
    typicalZones: ["full_face"],
    defaultShape: "point",
    parameter: null,
    helpfulIngredients: [],
    alwaysRedFlag: true,
  },
};

/** Why something was flagged for a dermatologist. Never produces product recommendations. */
export const RED_FLAG_REASONS = [
  "irregular_mole",
  "open_sore",
  "signs_of_infection",
  "severe_cystic_acne",
  "rapidly_changing_lesion",
  "other",
] as const;
export type RedFlagReason = (typeof RED_FLAG_REASONS)[number];

export const RED_FLAG_REASON_LABELS: Record<RedFlagReason, string> = {
  irregular_mole: "A mole with an irregular shape or colour",
  open_sore: "An open sore",
  signs_of_infection: "Possible signs of infection",
  severe_cystic_acne: "Severe, deep breakouts",
  rapidly_changing_lesion: "A spot that may be changing",
  other: "Something a dermatologist should look at",
};

/** Display name with "possible" wording applied where required. */
export function concernDisplayName(id: ConcernId): string {
  const c = CONCERNS[id];
  return c.possible ? `Possible ${c.name.toLowerCase()}` : c.name;
}

/** Concerns an ingredient helps with (inverse of `helpfulIngredients`). */
export function concernsForIngredient(ingredient: string): ConcernId[] {
  return CONCERN_IDS.filter((id) =>
    (CONCERNS[id].helpfulIngredients as readonly string[]).includes(ingredient),
  );
}
