/**
 * Cosmetic / OTC ingredient vocabulary.
 *
 * The analysis and recommendation prompts may only suggest ingredients from this list.
 * Prescription-only actives are listed separately so outputs can be rejected if they appear.
 */

export const INGREDIENT_IDS = [
  "niacinamide",
  "azelaic_acid",
  "salicylic_acid",
  "benzoyl_peroxide",
  "adapalene",
  "retinol",
  "retinal",
  "bakuchiol",
  "vitamin_c",
  "alpha_arbutin",
  "tranexamic_acid",
  "kojic_acid",
  "licorice_extract",
  "aha",
  "pha",
  "ceramides",
  "hyaluronic_acid",
  "glycerin",
  "squalane",
  "panthenol",
  "peptides",
  "centella",
  "allantoin",
  "zinc",
  "sulfur",
  "caffeine",
  "green_tea",
  "vitamin_e",
  "broad_spectrum_spf",
] as const;

export type IngredientId = (typeof INGREDIENT_IDS)[number];

export interface Ingredient {
  id: IngredientId;
  name: string;
  /** Short consumer-facing note on what it does. */
  summary: string;
  /** Usage caution surfaced in the routine (e.g. "introduce slowly"). */
  caution?: string;
  /**
   * Markets where this ingredient is prescription-only and must NOT be recommended.
   * ISO 3166-1 alpha-2. Example: adapalene is OTC in the US but prescription in India.
   */
  prescriptionIn?: readonly string[];
  /** Typical time of day. */
  timeOfDay: "AM" | "PM" | "both";
}

export const INGREDIENTS: Record<IngredientId, Ingredient> = {
  niacinamide: {
    id: "niacinamide",
    name: "Niacinamide",
    summary: "Helps with oil control, pores, uneven tone and barrier support.",
    timeOfDay: "both",
  },
  azelaic_acid: {
    id: "azelaic_acid",
    name: "Azelaic acid",
    summary: "Calms redness, helps acne marks and uneven tone.",
    timeOfDay: "both",
  },
  salicylic_acid: {
    id: "salicylic_acid",
    name: "Salicylic acid (BHA)",
    summary: "Oil-soluble exfoliant that clears inside pores; good for blackheads.",
    caution: "Can be drying; avoid layering with other strong exfoliants.",
    timeOfDay: "both",
  },
  benzoyl_peroxide: {
    id: "benzoyl_peroxide",
    name: "Benzoyl peroxide",
    summary: "Targets acne-causing bacteria in active breakouts.",
    caution: "Can bleach fabric and irritate; start at 2.5%.",
    timeOfDay: "both",
  },
  adapalene: {
    id: "adapalene",
    name: "Adapalene",
    summary: "Retinoid that prevents clogged pores and breakouts.",
    caution: "Use at night, introduce slowly, always pair with sunscreen.",
    prescriptionIn: ["IN"],
    timeOfDay: "PM",
  },
  retinol: {
    id: "retinol",
    name: "Retinol",
    summary: "Supports smoother texture and the look of fine lines.",
    caution: "Night only; start 2–3 times a week; avoid if pregnant.",
    timeOfDay: "PM",
  },
  retinal: {
    id: "retinal",
    name: "Retinal (retinaldehyde)",
    summary: "Faster-acting retinoid for fine lines and texture.",
    caution: "Night only; introduce slowly; avoid if pregnant.",
    timeOfDay: "PM",
  },
  bakuchiol: {
    id: "bakuchiol",
    name: "Bakuchiol",
    summary: "Gentler, plant-derived alternative to retinol.",
    timeOfDay: "both",
  },
  vitamin_c: {
    id: "vitamin_c",
    name: "Vitamin C",
    summary: "Antioxidant that brightens and helps even out tone.",
    timeOfDay: "AM",
  },
  alpha_arbutin: {
    id: "alpha_arbutin",
    name: "Alpha arbutin",
    summary: "Helps fade dark spots and pigmentation.",
    timeOfDay: "both",
  },
  tranexamic_acid: {
    id: "tranexamic_acid",
    name: "Tranexamic acid",
    summary: "Targets stubborn pigmentation and patchy discolouration.",
    timeOfDay: "both",
  },
  kojic_acid: {
    id: "kojic_acid",
    name: "Kojic acid",
    summary: "Helps fade dark spots.",
    caution: "Can irritate sensitive skin.",
    timeOfDay: "PM",
  },
  licorice_extract: {
    id: "licorice_extract",
    name: "Licorice root extract",
    summary: "Soothing brightener for uneven tone.",
    timeOfDay: "both",
  },
  aha: {
    id: "aha",
    name: "AHAs (glycolic, lactic, mandelic)",
    summary: "Surface exfoliants for dullness, rough texture and marks.",
    caution: "Increases sun sensitivity; avoid same night as retinoids.",
    timeOfDay: "PM",
  },
  pha: {
    id: "pha",
    name: "PHAs (gluconolactone)",
    summary: "Gentle exfoliant suitable for sensitive skin.",
    timeOfDay: "PM",
  },
  ceramides: {
    id: "ceramides",
    name: "Ceramides",
    summary: "Repair and strengthen the skin barrier.",
    timeOfDay: "both",
  },
  hyaluronic_acid: {
    id: "hyaluronic_acid",
    name: "Hyaluronic acid",
    summary: "Draws water into the skin for hydration and plumpness.",
    timeOfDay: "both",
  },
  glycerin: {
    id: "glycerin",
    name: "Glycerin",
    summary: "Reliable humectant for hydration.",
    timeOfDay: "both",
  },
  squalane: {
    id: "squalane",
    name: "Squalane",
    summary: "Lightweight emollient that softens dry skin.",
    timeOfDay: "both",
  },
  panthenol: {
    id: "panthenol",
    name: "Panthenol (pro-vitamin B5)",
    summary: "Soothes and supports barrier repair.",
    timeOfDay: "both",
  },
  peptides: {
    id: "peptides",
    name: "Peptides",
    summary: "Support the look of firmness and smoother lines.",
    timeOfDay: "both",
  },
  centella: {
    id: "centella",
    name: "Centella asiatica (cica)",
    summary: "Calms redness and irritation.",
    timeOfDay: "both",
  },
  allantoin: {
    id: "allantoin",
    name: "Allantoin",
    summary: "Soothes and softens.",
    timeOfDay: "both",
  },
  zinc: {
    id: "zinc",
    name: "Zinc PCA",
    summary: "Helps regulate oil and shine.",
    timeOfDay: "both",
  },
  sulfur: {
    id: "sulfur",
    name: "Sulfur",
    summary: "Gentle option for spot-treating breakouts.",
    timeOfDay: "PM",
  },
  caffeine: {
    id: "caffeine",
    name: "Caffeine",
    summary: "Helps reduce the look of puffiness and dark circles.",
    timeOfDay: "both",
  },
  green_tea: {
    id: "green_tea",
    name: "Green tea extract",
    summary: "Antioxidant that soothes redness.",
    timeOfDay: "both",
  },
  vitamin_e: {
    id: "vitamin_e",
    name: "Vitamin E",
    summary: "Antioxidant and moisturising support.",
    timeOfDay: "both",
  },
  broad_spectrum_spf: {
    id: "broad_spectrum_spf",
    name: "Broad-spectrum sunscreen (SPF 50, PA++++)",
    summary: "Prevents new pigmentation and premature ageing; essential with actives.",
    timeOfDay: "AM",
  },
};

/**
 * Actives that must never appear in recommendations (prescription-only or not cosmetic).
 * Matched case-insensitively against free text in model outputs.
 */
export const PROHIBITED_ACTIVES = [
  "tretinoin",
  "hydroquinone",
  "tazarotene",
  "trifarotene",
  "isotretinoin",
  "clindamycin",
  "erythromycin",
  "minocycline",
  "doxycycline",
  "spironolactone",
  "metronidazole",
  "ivermectin",
  "clobetasol",
  "hydrocortisone",
  "mometasone",
  "betamethasone",
  "steroid",
  "antibiotic",
] as const;

export function findProhibitedActives(text: string): string[] {
  const lower = text.toLowerCase();
  return PROHIBITED_ACTIVES.filter((term) => lower.includes(term));
}
