/**
 * Analysis result schema (plan §4.3). Single source of truth: the JSON Schema sent to the
 * model is generated from this in Phase 1, and every model output is validated against it.
 *
 * Deviations from the plan sketch (deliberate):
 * - Points are `{ x, y }` objects, not `[x, y]` tuples: tuple schemas (`prefixItems`) are
 *   poorly supported by structured-output JSON Schema subsets.
 * - Red flags carry a `redFlagReason` so the UI can say why.
 * - Ingredient ids are a closed enum (cosmetic/OTC only, see ingredients.ts).
 */

import { z } from "zod";
import { CONCERN_IDS, RED_FLAG_REASONS } from "../concerns";
import { INGREDIENT_IDS } from "../ingredients";
import { PARAMETER_IDS } from "../parameters";
import { ZONE_IDS } from "../zones";

export const ZoneIdSchema = z.enum(ZONE_IDS);
export const ConcernIdSchema = z.enum(CONCERN_IDS);
export const ParameterIdSchema = z.enum(PARAMETER_IDS);
export const IngredientIdSchema = z.enum(INGREDIENT_IDS);
export const RedFlagReasonSchema = z.enum(RED_FLAG_REASONS);

const Score = z.number().min(0).max(100);
const Unit = z.number().min(0).max(1);

export const NormalizedPointSchema = z.object({ x: Unit, y: Unit });

export const SkinTypeSchema = z.enum(["oily", "dry", "combination", "normal"]);
export const SeveritySchema = z.enum(["mild", "moderate", "severe"]);
export const FitzpatrickSchema = z.enum(["I", "II", "III", "IV", "V", "VI"]);
export const UndertoneSchema = z.enum(["warm", "cool", "neutral", "olive"]);
export const TimeOfDaySchema = z.enum(["AM", "PM", "both"]);

export const ImageQualitySchema = z.object({
  usable: z.boolean(),
  issues: z.array(z.string()),
});

export const SkinProfileSchema = z.object({
  skinType: SkinTypeSchema,
  sensitivity: z.boolean().describe("True if there are visible signs of sensitive skin"),
  fitzpatrickEstimate: FitzpatrickSchema,
  undertone: UndertoneSchema,
  overallScore: Score.describe("0–100, higher is healthier-looking skin"),
  skinAgeEstimate: z.number().int().min(13).max(100).nullable(),
});

export const ParameterScoreSchema = z.object({
  id: ParameterIdSchema,
  score: Score.describe("0–100, higher is better"),
});

export const ConcernFindingSchema = z.object({
  concernId: ConcernIdSchema,
  severity: SeveritySchema,
  score: Score.describe("0–100, higher is more severe"),
  confidence: Unit,
  zones: z.array(ZoneIdSchema).min(1),
  points: z.array(NormalizedPointSchema).max(24),
  shape: z.enum(["point", "area"]),
  subtype: z.string().nullable(),
  observation: z.string().describe("One plain-language sentence"),
  redFlag: z.boolean(),
  redFlagReason: RedFlagReasonSchema.nullable(),
});

export const IngredientPlanItemSchema = z.object({
  ingredient: IngredientIdSchema,
  targetsConcerns: z.array(ConcernIdSchema).min(1),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  timeOfDay: TimeOfDaySchema,
  cautions: z.string().nullable(),
});

export const CategoryNoteSchema = z.object({
  id: ParameterIdSchema,
  tips: z.array(z.string()).describe("1–3 short, practical tips for this category"),
});

export const SkinAnalysisSchema = z.object({
  imageQuality: ImageQualitySchema,
  profile: SkinProfileSchema,
  parameters: z.array(ParameterScoreSchema),
  concerns: z.array(ConcernFindingSchema),
  strengths: z.array(z.string()),
  ingredientPlan: z.array(IngredientPlanItemSchema),
  routineNotes: z.array(z.string()),
  categoryNotes: z.array(CategoryNoteSchema),
  disclaimer: z.string(),
});

export type NormalizedPoint = z.infer<typeof NormalizedPointSchema>;
export type SkinType = z.infer<typeof SkinTypeSchema>;
export type Severity = z.infer<typeof SeveritySchema>;
export type SkinProfile = z.infer<typeof SkinProfileSchema>;
export type ParameterScore = z.infer<typeof ParameterScoreSchema>;
export type ConcernFinding = z.infer<typeof ConcernFindingSchema>;
export type CategoryNote = z.infer<typeof CategoryNoteSchema>;
export type IngredientPlanItem = z.infer<typeof IngredientPlanItemSchema>;
export type SkinAnalysis = z.infer<typeof SkinAnalysisSchema>;

/** Map a 0–100 concern score to a severity band (used to sanity-check model output). */
export function severityFromScore(score: number): Severity {
  if (score >= 67) return "severe";
  if (score >= 34) return "moderate";
  return "mild";
}
