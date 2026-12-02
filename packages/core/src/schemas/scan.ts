/**
 * Request/response shapes shared by the widget, the core API and the Shopify proxy.
 */

import { z } from "zod";

/** MediaPipe Face Landmarker returns 478 landmarks (468 mesh + 10 iris). */
export const LANDMARK_COUNT = 478;

export const LandmarkSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

export const LandmarksSchema = z.array(LandmarkSchema).length(LANDMARK_COUNT);

export const ConsentInputSchema = z.object({
  anonId: z.string().min(8).max(64),
  ageConfirmed: z.literal(true),
  noticeVersion: z.string().min(1).max(32),
  retainImage: z.boolean().default(false),
});

/** Metadata posted alongside the JPEG (multipart field `meta`). */
export const ScanCreateMetaSchema = z.object({
  consentId: z.string().min(1),
  anonId: z.string().min(8).max(64),
  landmarks: LandmarksSchema,
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
});

export const SCAN_STATUSES = ["PROCESSING", "COMPLETED", "FAILED", "REJECTED"] as const;
export const ScanStatusSchema = z.enum(SCAN_STATUSES);

/** Progress stages emitted over SSE; the widget maps them to status copy. */
export const SCAN_PROGRESS_STAGES = [
  "queued",
  "mapping_zones",
  "analysing_texture",
  "checking_pigmentation",
  "evaluating_lines",
  "building_profile",
  "done",
] as const;
export const ScanProgressStageSchema = z.enum(SCAN_PROGRESS_STAGES);

export const SCAN_PROGRESS_COPY: Record<(typeof SCAN_PROGRESS_STAGES)[number], string> = {
  queued: "Getting ready…",
  mapping_zones: "Mapping facial zones…",
  analysing_texture: "Analysing texture and pores…",
  checking_pigmentation: "Checking pigmentation…",
  evaluating_lines: "Evaluating fine lines…",
  building_profile: "Building your skin profile…",
  done: "Done",
};

export type Landmark = z.infer<typeof LandmarkSchema>;
export type ConsentInput = z.infer<typeof ConsentInputSchema>;
export type ScanCreateMeta = z.infer<typeof ScanCreateMetaSchema>;
export type ScanStatus = z.infer<typeof ScanStatusSchema>;
export type ScanProgressStage = z.infer<typeof ScanProgressStageSchema>;
