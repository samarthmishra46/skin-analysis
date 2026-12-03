import { canonicalLandmarksFor } from "@repo/core/testing";
import type { SkinAnalysis } from "@repo/core";
import sharp from "sharp";
import type { AiConfig } from "../src/config";

export async function testJpeg(width = 900, height = 1200): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 196, g: 150, b: 120 } } })
    .jpeg()
    .toBuffer();
}

export const landmarks = canonicalLandmarksFor(900, 1200);

export function config(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: "anthropic",
    apiKey: "sk-ant-api03-test-key-not-real-0000000000",
    model: "claude-sonnet-5-5",
    enrichModel: "claude-haiku-5-5",
    analysisEffort: "medium",
    analysisTimeoutMs: 90_000,
    enrichEffort: "low",
    rankModel: "claude-sonnet-5-5",
    rankEffort: "low",
    rankTimeoutMs: 25_000,
    minConfidence: 0.5,
    mock: false,
    ...overrides,
  };
}

export function sampleAnalysis(): SkinAnalysis {
  return {
    imageQuality: { usable: true, issues: [] },
    profile: {
      skinType: "combination",
      sensitivity: false,
      fitzpatrickEstimate: "IV",
      undertone: "warm",
      overallScore: 71,
      skinAgeEstimate: 29,
    },
    parameters: [
      { id: "pigmentation", score: 60 },
      { id: "pores", score: 52 },
    ],
    concerns: [
      {
        concernId: "blackheads",
        severity: "moderate",
        score: 45,
        confidence: 0.85,
        zones: ["nose_tip"],
        points: [{ x: 0.5, y: 0.55 }],
        shape: "point",
        subtype: null,
        observation: "Signs of blackheads on the nose.",
        redFlag: false,
        redFlagReason: null,
      },
      {
        concernId: "dark_circles",
        severity: "mild",
        score: 25,
        confidence: 0.3,
        zones: ["left_under_eye"],
        points: [],
        shape: "area",
        subtype: "vascular",
        observation: "Faint darkness under the eyes.",
        redFlag: false,
        redFlagReason: null,
      },
    ],
    strengths: ["Even tone on the forehead"],
    ingredientPlan: [
      {
        ingredient: "salicylic_acid",
        targetsConcerns: ["blackheads"],
        priority: 1,
        timeOfDay: "PM",
        cautions: null,
      },
      {
        ingredient: "adapalene",
        targetsConcerns: ["blackheads"],
        priority: 2,
        timeOfDay: "PM",
        cautions: null,
      },
    ],
    routineNotes: ["Use sunscreen daily.", "Ask about tretinoin."],
    categoryNotes: [
      { id: "pores", tips: ["Use a salicylic acid cleanser.", "Try tretinoin at night."] },
      { id: "pores", tips: ["Duplicate entry."] },
      {
        id: "acne",
        tips: ["Adapalene gel works well.", "This looks like rosacea.", "Keep it gentle."],
      },
    ],
    disclaimer: "whatever",
  };
}
