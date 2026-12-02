/** Plain constants (no zod) shared by schemas and browser code. */

export const PRODUCT_STEPS = [
  "cleanser",
  "toner",
  "exfoliant",
  "serum",
  "treatment",
  "spot_treatment",
  "eye_cream",
  "moisturiser",
  "sunscreen",
  "mask",
  "other",
] as const;
export type ProductStep = (typeof PRODUCT_STEPS)[number];

/** Routine order: Cleanse → Treat → Moisturise → Protect. */
export const ROUTINE_GROUP: Record<
  ProductStep,
  "cleanse" | "treat" | "moisturise" | "protect" | "extra"
> = {
  cleanser: "cleanse",
  toner: "cleanse",
  exfoliant: "treat",
  serum: "treat",
  treatment: "treat",
  spot_treatment: "treat",
  eye_cream: "moisturise",
  moisturiser: "moisturise",
  sunscreen: "protect",
  mask: "extra",
  other: "extra",
};

export const TIERS = ["core", "supporting", "optional"] as const;
