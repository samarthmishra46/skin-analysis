import {
  CatalogProductInputSchema,
  ProductEnrichmentSchema,
  RecommendationResultSchema,
  SkinAnalysisSchema,
} from "@repo/core";
import { DEMO_CATALOG } from "@repo/core/testing";
import { describe, expect, it } from "vitest";
import { AnalysisError, analyzeSkin } from "../src/analyze";
import { enrichProduct } from "../src/catalog/enrich";
import { heuristicEnrichment } from "../src/catalog/heuristics";
import { getAiConfig, providerFromEnv } from "../src/config";
import { costUsd } from "../src/pricing";
import {
  deterministicPicks,
  prefilter,
  recommendProducts,
  type CatalogItem,
} from "../src/recommend/engine";
import { xaiEffort, xaiJsonSchema } from "../src/xai";
import { config, landmarks, sampleAnalysis, testJpeg } from "./helpers";

const xaiConfig = (o = {}) =>
  config({
    provider: "xai",
    apiKey: "xai-test-key-not-real-000000000000",
    model: "grok-4.7",
    enrichModel: "grok-4.3",
    ...o,
  });

type Reply = { status?: number; body: unknown };
// Request bodies are inspected loosely in assertions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** Fake fetch returning queued Responses API replies and recording request bodies. */
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string>; body: Json }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    });
    const r = replies.length > 1 ? replies.shift()! : replies[0]!;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function ok(output: unknown, extra: Record<string, unknown> = {}) {
  return {
    body: {
      model: "grok-4.7",
      status: "completed",
      output: [
        { type: "reasoning", summary: [] },
        {
          type: "message",
          role: "assistant",
          content: [
            {
              type: "output_text",
              text: typeof output === "string" ? output : JSON.stringify(output),
            },
          ],
        },
      ],
      usage: {
        input_tokens: 3000,
        input_tokens_details: { cached_tokens: 2000 },
        output_tokens: 1500,
        output_tokens_details: { reasoning_tokens: 600 },
        cost_in_usd_ticks: 123_450_000,
      },
      ...extra,
    },
  };
}

describe("provider config", () => {
  it("selects the provider from LLM_PROVIDER", () => {
    expect(providerFromEnv(undefined)).toBe("anthropic");
    expect(providerFromEnv("claude")).toBe("anthropic");
    expect(providerFromEnv("Anthropic")).toBe("anthropic");
    expect(providerFromEnv("xai")).toBe("xai");
    expect(providerFromEnv("grok")).toBe("xai");
    expect(() => providerFromEnv("openai")).toThrow(/LLM_PROVIDER/);
  });

  it("uses the xAI key and models when LLM_PROVIDER=xai", () => {
    const c = getAiConfig({
      LLM_PROVIDER: "xai",
      ANTHROPIC_API_KEY: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789",
      XAI_API_KEY: "xai-...",
    } as NodeJS.ProcessEnv);
    expect(c).toMatchObject({ provider: "xai", model: "grok-4.7", enrichModel: "grok-4.3" });
    expect(c.mock).toBe(true); // placeholder xAI key → mock, regardless of the Anthropic key
    expect(
      getAiConfig({
        LLM_PROVIDER: "xai",
        XAI_API_KEY: "xai-abcdefghijklmnopqrstuvwxyz0123456789",
        XAI_MODEL: "grok-4.6",
      } as NodeJS.ProcessEnv),
    ).toMatchObject({
      mock: false,
      model: "grok-4.6",
      apiKey: "xai-abcdefghijklmnopqrstuvwxyz0123456789",
    });
  });

  it("maps effort and prices Grok models", () => {
    expect(xaiEffort("max")).toBe("xhigh");
    expect(xaiEffort("low")).toBe("low");
    expect(
      costUsd("grok-4.7-latest", {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
      }),
    ).toBe(8);
  });

  it("converts output schemas to strict-mode JSON Schema", () => {
    for (const s of [SkinAnalysisSchema, ProductEnrichmentSchema]) {
      const j = xaiJsonSchema(s);
      expect(j.$schema).toBeUndefined();
      expect(j.type).toBe("object");
      expect(JSON.stringify(j)).not.toMatch(/"items":\[/); // tuple form is rejected by xAI
    }
  });
});

describe("analyzeSkin with xAI", () => {
  it("sends both images, a strict schema and store:false; validates and sanitises", async () => {
    const { impl, calls } = fakeFetch([ok(sampleAnalysis())]);
    const stages: string[] = [];
    const out = await analyzeSkin({
      image: await testJpeg(),
      landmarks,
      config: xaiConfig(),
      fetchImpl: impl,
      onProgress: (s) => void stages.push(s),
    });

    expect(calls).toHaveLength(1);
    const { url, headers, body } = calls[0]!;
    expect(url).toBe("https://api.x.ai/v1/responses");
    expect(headers.authorization).toBe("Bearer xai-test-key-not-real-000000000000");
    expect(body).toMatchObject({
      model: "grok-4.7",
      store: false,
      reasoning: { effort: "medium" },
      text: { format: { type: "json_schema", name: "skin_analysis", strict: true } },
    });
    expect(body.input[0].role).toBe("system");
    const parts = body.input[1].content;
    expect(parts.filter((p: Json) => p.type === "input_image")).toHaveLength(2);
    expect(parts[0].image_url).toMatch(/^data:image\/jpeg;base64,/);
    expect(parts.at(-1).type).toBe("input_text");

    expect(out.mock).toBe(false);
    expect(out.model).toBe("grok-4.7");
    expect(out.costUsd).toBeCloseTo(0.012345, 6); // 123,450,000 ticks × 1e-10 USD
    expect(out.usage).toMatchObject({
      inputTokens: 1000,
      cacheReadTokens: 2000,
      outputTokens: 1500,
    });
    // sanitizer ran: adapalene is Rx-only in India, low-confidence finding dropped
    expect(out.analysis.ingredientPlan.map((p) => p.ingredient)).not.toContain("adapalene");
    expect(out.analysis.concerns.map((c) => c.concernId)).toEqual(["blackheads"]);
    expect(stages.at(-1)).toBe("done");
  });

  it("retries once on invalid output", async () => {
    const { impl, calls } = fakeFetch([ok('{"nope":1}'), ok(sampleAnalysis())]);
    const out = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(2);
    expect(out.warnings[0]).toMatch(/attempt 2/);
  });

  it("maps refusals and auth errors to AnalysisError codes", async () => {
    const refusal = {
      body: {
        model: "grok-4.7",
        status: "completed",
        output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }],
      },
    };
    let err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: fakeFetch([refusal]).impl,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AnalysisError);
    expect((err as AnalysisError).code).toBe("refused");

    err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: fakeFetch([{ status: 401, body: { error: "bad key" } }]).impl,
    }).catch((e: unknown) => e);
    expect((err as AnalysisError).code).toBe("auth");
  });

  it("streams: progress follows the JSON, final event carries usage and cost", async () => {
    const final = ok(sampleAnalysis()).body;
    const text = JSON.stringify(sampleAnalysis());
    const events = [
      { type: "response.created", response: { status: "in_progress" } },
      { type: "response.reasoning_summary_text.delta", delta: "Looking" },
      // Output text in small deltas, as the live API sends it.
      ...(text.match(/[\s\S]{1,40}/g) ?? []).map((delta) => ({
        type: "response.output_text.delta",
        delta,
      })),
      { type: "response.completed", response: final },
    ];
    const sse = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    const calls: Json[] = [];
    const impl = (async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(init.body as string));
      // Chunk boundaries fall inside events: the parser must buffer.
      const chunks = sse.match(/[\s\S]{1,97}/g)!;
      const stream = new ReadableStream({
        start(c) {
          for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
          c.close();
        },
      });
      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    }) as unknown as typeof fetch;
    const stages: string[] = [];
    const out = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: impl,
      onProgress: (s) => void stages.push(s),
    });
    expect(calls[0].stream).toBe(true);
    expect(out.costUsd).toBeCloseTo(0.012345, 6);
    expect(out.usage.outputTokens).toBe(1500);
    expect(stages).toEqual(expect.arrayContaining(["mapping_zones", "analysing_texture", "done"]));
    expect(stages.length).toBeGreaterThan(3); // intermediate stages came from the stream
  });

  it("maps a stream error event to an API error", async () => {
    const impl = (async () =>
      new Response(
        `event: error\ndata: ${JSON.stringify({ type: "error", error: { message: "boom" } })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      )) as unknown as typeof fetch;
    const err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: impl,
    }).catch((e: unknown) => e);
    expect((err as AnalysisError).code).toBe("api_error");
  });

  it("stops at the analysis budget with a timeout error", async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_res, rej) =>
        init.signal!.addEventListener("abort", () => rej(init.signal!.reason)),
      )) as unknown as typeof fetch;
    const started = Date.now();
    const err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig({ analysisTimeoutMs: 150 }),
      fetchImpl: hang,
    }).catch((e: unknown) => e);
    expect((err as AnalysisError).code).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("doesn't retry invalid output when too little budget is left", async () => {
    const { impl, calls } = fakeFetch([ok('{"nope":1}'), ok(sampleAnalysis())]);
    const err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig({ analysisTimeoutMs: 20_000 }),
      fetchImpl: impl,
    }).catch((e: unknown) => e);
    expect(calls).toHaveLength(1);
    expect((err as AnalysisError).code).toBe("invalid_output");
  });

  it("treats truncated output as invalid", async () => {
    const truncated = ok('{"imageQuality":', {
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
    });
    const err = await analyzeSkin({
      image: await testJpeg(),
      config: xaiConfig(),
      fetchImpl: fakeFetch([truncated]).impl,
    }).catch((e: unknown) => e);
    expect((err as AnalysisError).code).toBe("invalid_output");
  });
});

const catalog: CatalogItem[] = DEMO_CATALOG.slice(0, 20).map((raw) => {
  const p = CatalogProductInputSchema.parse(raw);
  return {
    id: `id-${p.externalId}`,
    externalId: p.externalId,
    title: p.title,
    url: null,
    imageUrl: null,
    priceMinor: null,
    currency: p.currency,
    inStock: p.inStock,
    published: p.published,
    variants: [],
    tags: heuristicEnrichment(p),
  };
});

describe("catalog with xAI", () => {
  it("enrichProduct uses the enrich model and falls back to heuristics on API errors", async () => {
    const tags = heuristicEnrichment({ title: "Niacinamide 10% Serum" });
    const { impl, calls } = fakeFetch([ok(tags)]);
    const r = await enrichProduct(
      { title: "Niacinamide 10% Serum" },
      { config: xaiConfig(), fetchImpl: impl },
    );
    expect(calls[0]!.body.model).toBe("grok-4.3");
    expect(calls[0]!.body.reasoning.effort).toBe("low");
    expect(r).toMatchObject({ source: "model", model: "grok-4.7", costUsd: 0.012345 });

    const failed = await enrichProduct(
      { title: "Niacinamide 10% Serum" },
      { config: xaiConfig(), fetchImpl: fakeFetch([{ status: 403, body: {} }]).impl },
    );
    expect(failed.source).toBe("heuristic");
    expect(failed.warning).toMatch(/API 403/);
  });

  it("recommendProducts ranks with the model, then falls back deterministically", async () => {
    const analysis = sampleAnalysis();
    const picks = deterministicPicks(analysis, prefilter(analysis, catalog, "IN"));
    const { impl, calls } = fakeFetch([ok({ picks, notes: ["Patch test new actives."] })]);
    const out = await recommendProducts({
      analysis,
      catalog,
      platform: "API",
      market: "IN",
      catalogVersion: "1",
      config: xaiConfig(),
      fetchImpl: impl,
    });
    expect(calls[0]!.body.text.format.name).toBe("ranking");
    expect(out.model).toBe("grok-4.7");
    expect(out.warnings.join()).not.toMatch(/deterministic/);
    expect(out.result.notes).toEqual(["Patch test new actives."]);
    expect(RecommendationResultSchema.safeParse(out.result).success).toBe(true);

    const fallback = await recommendProducts({
      analysis,
      catalog,
      platform: "API",
      market: "IN",
      catalogVersion: "1",
      config: xaiConfig(),
      fetchImpl: fakeFetch([{ status: 400, body: { error: { message: "bad schema" } } }]).impl,
    });
    expect(fallback.warnings[0]).toMatch(/xAI API 400: bad schema.*deterministic/);
    expect(fallback.result.products.length).toBeGreaterThan(0);
  });
});
