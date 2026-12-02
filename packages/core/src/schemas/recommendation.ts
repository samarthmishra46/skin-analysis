/**
 * Recommendation result (plan §5.2). Produced by the ranking pipeline from the brand's own
 * catalog; rendered by the widget's routine view.
 */

import { z } from "zod";
import { ConcernIdSchema, IngredientIdSchema, TimeOfDaySchema } from "./analysis";

import { PRODUCT_STEPS, TIERS } from "./recommendation-constants";

export { PRODUCT_STEPS, ROUTINE_GROUP, TIERS } from "./recommendation-constants";
export const ProductStepSchema = z.enum(PRODUCT_STEPS);
export type ProductStep = z.infer<typeof ProductStepSchema>;

export const TierSchema = z.enum(TIERS);
export type Tier = z.infer<typeof TierSchema>;

export const RecommendedProductSchema = z.object({
  productId: z.string(),
  variantId: z.string().nullable(),
  /** Shopify numeric variant id / brand SKU used for add-to-cart. */
  cartId: z.string().nullable(),
  sku: z.string().nullable(),
  title: z.string(),
  imageUrl: z.string().nullable(),
  url: z.string().nullable(),
  priceMinor: z.number().int().nullable(),
  currency: z.string(),
  step: ProductStepSchema,
  tier: TierSchema,
  addressesConcerns: z.array(ConcernIdSchema),
  reason: z.string(),
  timeOfDay: TimeOfDaySchema,
  howToUse: z.string(),
});
export type RecommendedProduct = z.infer<typeof RecommendedProductSchema>;

export const RecommendationResultSchema = z.object({
  products: z.array(RecommendedProductSchema),
  /** Concerns the catalog can't address: show "Look for …" ingredient suggestions. */
  missing: z.array(
    z.object({ concernId: ConcernIdSchema, ingredients: z.array(IngredientIdSchema) }),
  ),
  notes: z.array(z.string()),
  catalogVersion: z.string(),
});
export type RecommendationResult = z.infer<typeof RecommendationResultSchema>;
