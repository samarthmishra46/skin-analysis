/**
 * Deterministic product tagging from title / type / description / ingredients. Used in mock mode,
 * as the fallback when the enrichment model fails, and as a sanity check on model tags.
 */

import {
  concernsForIngredient,
  INGREDIENTS,
  type ConcernId,
  type IngredientId,
  type ProductEnrichment,
  type ProductStep,
  type SkinType,
} from "@repo/core";

export interface EnrichableProduct {
  title: string;
  description?: string | null;
  productType?: string | null;
  tags?: readonly string[];
  ingredients?: string | null;
}

const INGREDIENT_PATTERNS: [IngredientId, RegExp][] = [
  ["niacinamide", /niacinamide|vitamin b3/],
  ["azelaic_acid", /azelaic/],
  ["salicylic_acid", /salicylic|\bbha\b|beta hydroxy/],
  ["benzoyl_peroxide", /benzoyl peroxide/],
  ["adapalene", /adapalene/],
  ["retinal", /\bretinal\b|retinaldehyde/],
  ["retinol", /\bretinol\b|retinyl|\bretinoid\b/],
  ["bakuchiol", /bakuchiol/],
  ["vitamin_c", /vitamin c|ascorbic|ascorbyl|ascorbate/],
  ["alpha_arbutin", /arbutin/],
  ["tranexamic_acid", /tranexamic/],
  ["kojic_acid", /kojic/],
  ["licorice_extract", /licorice|liquorice|glycyrrhiza/],
  ["aha", /glycolic|lactic acid|mandelic|\baha\b|alpha hydroxy/],
  ["pha", /gluconolactone|lactobionic|\bpha\b|polyhydroxy/],
  ["ceramides", /ceramide/],
  ["hyaluronic_acid", /hyaluronic|hyaluronate/],
  ["glycerin", /glycerin|glycerol/],
  ["squalane", /squalane/],
  ["panthenol", /panthenol|pro-?vitamin b5|vitamin b5/],
  ["peptides", /peptide|matrixyl|argireline/],
  ["centella", /centella|\bcica\b|madecassoside|asiaticoside/],
  ["allantoin", /allantoin/],
  ["zinc", /zinc pca|zinc gluconate/],
  ["sulfur", /sulfur|sulphur/],
  ["caffeine", /caffeine/],
  ["green_tea", /green tea|camellia sinensis/],
  ["vitamin_e", /vitamin e|tocopher/],
  ["broad_spectrum_spf", /\bspf\s?\d+|sunscreen|sun screen|sunblock|uva\b|pa\+{2,}/],
];

const STEP_PATTERNS: [ProductStep, RegExp][] = [
  ["sunscreen", /sunscreen|sun screen|sunblock|\bspf\b/],
  ["cleanser", /cleanser|face ?wash|cleansing|micellar/],
  ["eye_cream", /eye cream|under[- ]?eye|eye gel|eye serum/],
  ["spot_treatment", /spot (treatment|gel|corrector)|pimple patch|acne patch/],
  ["exfoliant", /exfoli|peel|scrub|resurfacing/],
  ["mask", /\bmask\b|masque/],
  ["toner", /toner|essence|face mist|tonic/],
  ["serum", /serum|ampoule|booster|\bdrops\b|concentrate/],
  ["moisturiser", /moisturi[sz]|cream|lotion|gel[- ]cream|emulsion|balm/],
];

const TEXT_CONCERNS: [ConcernId[], RegExp][] = [
  [["inflammatory_acne", "whiteheads"], /\bacne\b|breakout|pimple|blemish/],
  [["hyperpigmentation", "dark_spots"], /pigment|dark spot|discolou?ration|melasma/],
  [["post_inflammatory_hyperpigmentation"], /acne marks?|post[- ]acne|scar(s)? fad/],
  [["enlarged_pores"], /\bpores?\b/],
  [["excess_oil"], /\boil(y|iness)? control|mattif|sebum|shine/],
  [["blackheads"], /blackhead/],
  [["dryness"], /\bdry(ness)?\b|flak/],
  [["dehydration"], /dehydrat|hydrat/],
  [["dullness"], /\bdull|glow|radian|bright/],
  [["uneven_skin_tone"], /uneven|even(s)? (out )?(skin )?tone/],
  [["fine_lines", "forehead_lines"], /wrinkle|fine lines|anti[- ]?ag(e)?ing/],
  [["loss_of_firmness"], /firm|lift|sagging|elastic/],
  [["redness", "irritation"], /redness|calm|sooth|sensitive|irritat/],
  [["dark_circles"], /dark circle/],
  [["under_eye_puffiness"], /puff/],
  [["sun_damage"], /tan\b|de-?tan|sun damage/],
];

const STEP_CONCERNS: Partial<Record<ProductStep, ConcernId[]>> = {
  sunscreen: ["sun_damage", "dark_spots", "hyperpigmentation", "fine_lines"],
  moisturiser: ["dryness", "dehydration"],
  eye_cream: ["dark_circles", "under_eye_puffiness", "crows_feet"],
};

function percentFor(text: string, re: RegExp): number | null {
  const src = re.source;
  const after = new RegExp(`(?:${src})[^.%\\d]{0,12}(\\d{1,2}(?:\\.\\d+)?)\\s?%`).exec(text);
  const before = new RegExp(`(\\d{1,2}(?:\\.\\d+)?)\\s?%\\s*(?:${src})`).exec(text);
  const v = before?.[1] ?? after?.[1];
  return v ? Number(v) : null;
}

export function heuristicEnrichment(p: EnrichableProduct): ProductEnrichment {
  const headline = `${p.title} ${p.productType ?? ""} ${(p.tags ?? []).join(" ")}`.toLowerCase();
  const text = `${headline} ${p.description ?? ""} ${p.ingredients ?? ""}`
    .toLowerCase()
    .replace(/\s+/g, " ");

  const step: ProductStep =
    STEP_PATTERNS.find(([, re]) => re.test(headline))?.[0] ??
    STEP_PATTERNS.find(([, re]) => re.test(text))?.[0] ??
    "other";

  const actives = INGREDIENT_PATTERNS.filter(([id, re]) => {
    if (id === "glycerin" || id === "vitamin_e") return re.test(headline); // too common in INCI lists
    if (id === "broad_spectrum_spf") return step === "sunscreen" || re.test(headline);
    return re.test(text);
  }).map(([id, re]) => ({
    ingredient: id,
    name: INGREDIENTS[id].name,
    percent: percentFor(text, re),
  }));
  const has = (id: IngredientId) => actives.some((a) => a.ingredient === id);
  const pct = (id: IngredientId) => actives.find((a) => a.ingredient === id)?.percent ?? null;

  // Concerns: from actives (weighted by count), step defaults and explicit claims in the copy.
  const votes = new Map<ConcernId, number>();
  const vote = (id: ConcernId, w: number) => votes.set(id, (votes.get(id) ?? 0) + w);
  for (const a of actives)
    if (a.ingredient) for (const c of concernsForIngredient(a.ingredient)) vote(c, 1);
  for (const c of STEP_CONCERNS[step] ?? []) vote(c, 1.5);
  for (const [cs, re] of TEXT_CONCERNS) if (re.test(text)) for (const c of cs) vote(c, 2);
  const targetsConcerns = [...votes]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c]) => c);

  const washOff = step === "cleanser" || step === "mask";
  let strength: ProductEnrichment["strength"] = "gentle";
  const strong =
    has("retinal") ||
    has("adapalene") ||
    (pct("benzoyl_peroxide") ?? 0) >= 5 ||
    (pct("aha") ?? 0) >= 10 ||
    (pct("retinol") ?? 0) >= 0.5 ||
    (step === "exfoliant" &&
      (has("aha") || has("salicylic_acid")) &&
      ((pct("aha") ?? 0) >= 8 || (pct("salicylic_acid") ?? 0) >= 2));
  const medium =
    has("retinol") ||
    has("aha") ||
    has("salicylic_acid") ||
    has("benzoyl_peroxide") ||
    (pct("azelaic_acid") ?? 0) >= 10 ||
    (pct("vitamin_c") ?? 0) >= 15 ||
    has("kojic_acid");
  if (strong && !washOff) strength = "strong";
  else if (strong || medium) strength = "medium";

  const pmOnly = has("retinol") || has("retinal") || has("adapalene") || (has("aha") && !washOff);
  const timeOfDay: ProductEnrichment["timeOfDay"] =
    step === "sunscreen" ? "AM" : pmOnly ? "PM" : has("vitamin_c") && !washOff ? "AM" : "both";

  let suitableSkinTypes: SkinType[] = ["oily", "dry", "combination", "normal"];
  if (/all skin types/.test(text)) suitableSkinTypes = ["oily", "dry", "combination", "normal"];
  else if (/oily|acne[- ]prone/.test(headline)) suitableSkinTypes = ["oily", "combination"];
  else if (/\bdry\b/.test(headline)) suitableSkinTypes = ["dry", "normal", "combination"];

  const contraindications: string[] = [];
  if (has("retinol") || has("retinal") || has("adapalene")) {
    contraindications.push(
      "pregnancy caution",
      "avoid using with other strong exfoliants on the same night",
    );
  }
  if (strength === "strong") contraindications.push("not for sensitive skin");
  if (has("benzoyl_peroxide")) contraindications.push("may bleach fabrics");
  if ((has("aha") || has("salicylic_acid")) && strength !== "gentle")
    contraindications.push("increases sun sensitivity");

  return {
    step,
    actives,
    targetsConcerns,
    suitableSkinTypes,
    timeOfDay,
    strength,
    contraindications,
  };
}
