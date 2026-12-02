import type Anthropic from "@anthropic-ai/sdk";
import { SkinAnalysisSchema, type ScanProgressStage } from "@repo/core";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { AnalysisError, analyzeSkin } from "../src/analyze";
import { checkFaceGeometry, ImageRejectedError, prepareImage } from "../src/image";
import { config, landmarks, sampleAnalysis, testJpeg } from "./helpers";

describe("prepareImage", () => {
  it("caps the long edge at 1280px and renders a same-size zone overlay", async () => {
    const big = await testJpeg(1800, 2400);
    const out = await prepareImage(big, landmarks);
    expect(Math.max(out.width, out.height)).toBe(1280);
    expect(out.overlay).not.toBeNull();
    const meta = await sharp(out.overlay!).metadata();
    expect([meta.width, meta.height]).toEqual([out.width, out.height]);
  });

  it("skips the overlay without landmarks", async () => {
    expect((await prepareImage(await testJpeg())).overlay).toBeNull();
  });

  it("rejects non-images and tiny images", async () => {
    await expect(prepareImage(Buffer.from("not an image"))).rejects.toBeInstanceOf(
      ImageRejectedError,
    );
    await expect(prepareImage(await testJpeg(120, 160))).rejects.toBeInstanceOf(ImageRejectedError);
  });
});

describe("checkFaceGeometry", () => {
  it("accepts a centred face and rejects tiny or out-of-frame faces", () => {
    expect(checkFaceGeometry(landmarks)).toEqual([]);
    const tiny = landmarks.map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.2, y: 0.5 + (p.y - 0.5) * 0.2 }));
    expect(checkFaceGeometry(tiny).join()).toMatch(/too small/);
    const shifted = landmarks.map((p) => ({ x: p.x + 0.6, y: p.y }));
    expect(checkFaceGeometry(shifted).join()).toMatch(/outside/);
  });
});

describe("analyzeSkin (mock mode)", () => {
  it("returns a valid, sanitised analysis and walks through every stage", async () => {
    vi.stubEnv("AI_MOCK_DELAY_MS", "0");
    const stages: ScanProgressStage[] = [];
    const out = await analyzeSkin({
      image: await testJpeg(),
      landmarks,
      config: config({ mock: true }),
      onProgress: (s) => {
        stages.push(s);
      },
    });
    expect(out.mock).toBe(true);
    expect(out.model).toBe("mock");
    expect(SkinAnalysisSchema.safeParse(out.analysis).success).toBe(true);
    expect(stages[0]).toBe("mapping_zones");
    expect(stages.at(-1)).toBe("done");
    expect(stages).toContain("building_profile");
    vi.unstubAllEnvs();
  });
});

/** Minimal stand-in for client.beta.messages.stream. */
function fakeClient(
  responses: Array<
    Partial<Anthropic.Beta.BetaMessage> & { text?: string; parsed_output?: unknown }
  >,
) {
  const calls: unknown[] = [];
  const client = {
    beta: {
      messages: {
        stream: (body: unknown) => {
          calls.push(body);
          const r = responses.shift()!;
          const handlers: Record<string, ((x: unknown) => void)[]> = {};
          return {
            on(event: string, fn: (x: unknown) => void) {
              (handlers[event] ??= []).push(fn);
              return this;
            },
            async finalMessage() {
              for (const fn of handlers.text ?? [])
                fn(r.text ?? JSON.stringify(r.parsed_output ?? {}));
              return {
                model: "claude-sonnet-5-5",
                stop_reason: "end_turn",
                usage: {
                  input_tokens: 1000,
                  output_tokens: 2000,
                  cache_creation_input_tokens: 0,
                  cache_read_input_tokens: 4000,
                },
                parsed_output: null,
                ...r,
              };
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, calls };
}

describe("analyzeSkin (API path, fake client)", () => {
  it("sends a cached static system prompt, both images, the fallback beta and structured output", async () => {
    const { client, calls } = fakeClient([{ parsed_output: sampleAnalysis() }]);
    const out = await analyzeSkin({ image: await testJpeg(), landmarks, config: config(), client });
    const body = calls[0] as Record<string, unknown> & {
      messages: { content: { type: string }[] }[];
    };
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(body.fallbacks).toBe("default");
    expect((body.system as { cache_control: unknown }[])[0]!.cache_control).toEqual({
      type: "ephemeral",
    });
    expect(body.messages[0]!.content.filter((b) => b.type === "image")).toHaveLength(2);
    expect((body.output_config as { format: unknown; effort: string }).effort).toBe("medium");
    expect("temperature" in body).toBe(false);
    expect("tool_choice" in body).toBe(false);
    expect(out.usage.cacheReadTokens).toBe(4000);
    expect(out.costUsd).toBeCloseTo((1000 * 2 + 4000 * 0.1 + 2000 * 10) / 1e6, 8);
    expect(out.analysis.concerns.map((c) => c.concernId)).toEqual(["blackheads"]);
  });

  it("retries once on invalid output, then succeeds", async () => {
    const { client, calls } = fakeClient([
      { text: '{"nope":true}' },
      { parsed_output: sampleAnalysis() },
    ]);
    const out = await analyzeSkin({ image: await testJpeg(), config: config(), client });
    expect(calls).toHaveLength(2);
    expect(out.warnings[0]).toMatch(/attempt 2/);
    expect(out.usage.inputTokens).toBe(2000);
  });

  it("gives up after the retry with invalid_output", async () => {
    const { client } = fakeClient([{ text: "{}" }, { text: "not json" }]);
    await expect(
      analyzeSkin({ image: await testJpeg(), config: config(), client }),
    ).rejects.toMatchObject({
      code: "invalid_output",
    });
  });

  it("surfaces refusals without retrying", async () => {
    const { client, calls } = fakeClient([{ stop_reason: "refusal" }]);
    const err = await analyzeSkin({ image: await testJpeg(), config: config(), client }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AnalysisError);
    expect((err as AnalysisError).code).toBe("refused");
    expect(calls).toHaveLength(1);
  });
});
