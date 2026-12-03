/**
 * Skin analysis pipeline (plan §4.3): prepared image (+ zone overlay) → model with structured
 * output (Zod schema) → validation → deterministic sanitising.
 *
 * Current API notes (see CLAUDE.md): forced tool_choice and temperature are not available on
 * the default models, so JSON shape comes from `output_config.format`, consistency from the
 * prompt + schema + effort. Server-side refusal fallback is enabled.
 */

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  SkinAnalysisSchema,
  type Point,
  type ScanProgressStage,
  type SkinAnalysis,
} from "@repo/core";
import { getAnthropicClient } from "./client";
import { getAiConfig, type AiConfig } from "./config";
import { prepareImage } from "./image";
import { MOCK_MODEL, mockAnalysis, mockProgress } from "./mock";
import { costUsd, type TokenUsage } from "./pricing";
import { forwardOnly, stageFromPartialJson } from "./progress";
import {
  ANALYSIS_PROMPT_VERSION,
  buildAnalysisSystemPrompt,
  type ConcernGuidanceProvider,
} from "./prompts/analysis";
import { sanitizeAnalysis } from "./sanitize";
import { imagePart, XaiApiError, xaiStructured, type XaiInputPart } from "./xai";

export interface AnalyzeInput {
  /** Raw uploaded image bytes (JPEG/PNG/WebP). */
  image: Buffer;
  /** 478 normalised Face Landmarker points for the same image, if available. */
  landmarks?: readonly Point[] | null;
  /** Brand market (ISO alpha-2), for ingredient restrictions. */
  market?: string;
  showSkinAge?: boolean;
  onProgress?: (stage: ScanProgressStage) => void | Promise<void>;
  guidance?: ConcernGuidanceProvider;
  signal?: AbortSignal;
  config?: AiConfig;
  /** Injected client (tests). Defaults to the shared server client. */
  client?: Anthropic;
  /** Injected fetch for the xAI provider (tests). */
  fetchImpl?: typeof fetch;
}

export interface AnalyzeOutput {
  analysis: SkinAnalysis;
  model: string;
  promptVersion: string;
  latencyMs: number;
  usage: TokenUsage;
  costUsd: number;
  warnings: string[];
  mock: boolean;
}

export type AnalysisErrorCode =
  "refused" | "invalid_output" | "auth" | "rate_limited" | "api_error" | "timeout";

export class AnalysisError extends Error {
  constructor(
    public readonly code: AnalysisErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AnalysisError";
  }
}

const MAX_ATTEMPTS = 2; // first try + one retry on invalid output
/**
 * A retry only starts if at least this much of the analysis budget is left (a low-effort run
 * takes ~20–45 s). Otherwise the scan fails fast instead of making the shopper wait twice.
 */
const RETRY_MIN_REMAINING_MS = 35_000;

interface Budget {
  /** Aborts when the budget runs out or the caller aborts. */
  signal: AbortSignal;
  /** True once the budget (not the caller) ended the request. */
  expired: () => boolean;
  canRetry: () => boolean;
}

function analysisBudget(config: AiConfig, started: number, external?: AbortSignal): Budget {
  const deadline = started + config.analysisTimeoutMs;
  const timer = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  return {
    signal: external ? AbortSignal.any([external, timer]) : timer,
    expired: () => timer.aborted,
    canRetry: () => deadline - Date.now() >= RETRY_MIN_REMAINING_MS,
  };
}

function timeoutError(cause: unknown) {
  return new AnalysisError("timeout", "The analysis took too long.", { cause });
}

/** Retry once on unusable output, if there is time left for it. */
function shouldRetry(err: unknown, attempt: number, budget: Budget): boolean {
  if (attempt >= MAX_ATTEMPTS || !budget.canRetry()) return false;
  if (err instanceof AnalysisError) return err.code === "invalid_output";
  return err instanceof SyntaxError; // unparseable JSON
}

/** Cached per guidance provider so the system prompt bytes stay identical across scans. */
const promptCache = new WeakMap<ConcernGuidanceProvider, string>();
function systemPromptFor(guidance?: ConcernGuidanceProvider): string {
  if (!guidance) return buildAnalysisSystemPrompt();
  let p = promptCache.get(guidance);
  if (!p) {
    p = buildAnalysisSystemPrompt(guidance);
    promptCache.set(guidance, p);
  }
  return p;
}
const DEFAULT_SYSTEM_PROMPT = buildAnalysisSystemPrompt();

function requestText(opts: {
  width: number;
  height: number;
  hasOverlay: boolean;
  market: string;
  showSkinAge: boolean;
}) {
  const lines = [
    `Analyse this selfie. Original image size: ${opts.width}x${opts.height}px.`,
    opts.hasOverlay
      ? "Image 2 is the same photo with numbered face zones (see legend)."
      : "No zone overlay is available; infer zones from facial anatomy.",
    `Market: ${opts.market}. Do not include ingredients that are prescription-only in this market${opts.market === "IN" ? " (adapalene is prescription-only in India)" : ""}.`,
    opts.showSkinAge
      ? "Include profile.skinAgeEstimate (apparent skin age)."
      : "Set profile.skinAgeEstimate to null.",
  ];
  return lines.join("\n");
}

function emptyUsage(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
}

function addUsage(total: TokenUsage, u: Anthropic.Beta.BetaUsage) {
  total.inputTokens += u.input_tokens ?? 0;
  total.outputTokens += u.output_tokens ?? 0;
  total.cacheCreationTokens += u.cache_creation_input_tokens ?? 0;
  total.cacheReadTokens += u.cache_read_input_tokens ?? 0;
}

export async function analyzeSkin(input: AnalyzeInput): Promise<AnalyzeOutput> {
  const config = input.config ?? getAiConfig();
  const started = Date.now();
  const progress = forwardOnly(input.onProgress);
  const market = (input.market ?? "IN").toUpperCase();
  const showSkinAge = input.showSkinAge ?? false;
  const sanitizeOpts = { market, showSkinAge, minConfidence: config.minConfidence };

  progress("mapping_zones");
  const prepared = await prepareImage(input.image, input.landmarks);

  if (config.mock) {
    await mockProgress(progress);
    const { analysis, warnings } = sanitizeAnalysis(
      mockAnalysis(prepared.jpeg, input.landmarks),
      sanitizeOpts,
    );
    progress("done");
    return {
      analysis,
      model: MOCK_MODEL,
      promptVersion: ANALYSIS_PROMPT_VERSION,
      latencyMs: Date.now() - started,
      usage: emptyUsage(),
      costUsd: 0,
      warnings,
      mock: true,
    };
  }

  const system = input.guidance ? systemPromptFor(input.guidance) : DEFAULT_SYSTEM_PROMPT;
  const userText = requestText({
    width: prepared.width,
    height: prepared.height,
    hasOverlay: !!prepared.overlay,
    market,
    showSkinAge,
  });

  const budget = analysisBudget(config, started, input.signal);

  if (config.provider === "xai") {
    const parts: XaiInputPart[] = [imagePart(prepared.jpeg)];
    if (prepared.overlay) parts.push(imagePart(prepared.overlay));
    parts.push({ type: "input_text", text: userText });
    return analyzeWithXai({
      input,
      config,
      system,
      parts,
      started,
      progress,
      sanitizeOpts,
      budget,
    });
  }

  const client = input.client ?? getAnthropicClient(config);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    {
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: prepared.jpeg.toString("base64") },
    },
  ];
  if (prepared.overlay) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/jpeg",
        data: prepared.overlay.toString("base64"),
      },
    });
  }
  content.push({ type: "text", text: userText });

  const usage = emptyUsage();
  let servedBy = config.model;
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const stream = client.beta.messages.stream(
        {
          model: config.model,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          // Static prompt first, cached across every scan.
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content }],
          output_config: {
            effort: config.analysisEffort,
            format: betaZodOutputFormat(SkinAnalysisSchema),
          },
        },
        { signal: budget.signal },
      );

      let text = "";
      stream.on("streamEvent", (event) => {
        if (event.type === "content_block_start" && event.content_block.type === "thinking") {
          progress("analysing_texture");
        }
      });
      stream.on("text", (delta) => {
        text += delta;
        progress(stageFromPartialJson(text));
      });

      const message = await stream.finalMessage();
      addUsage(usage, message.usage);
      servedBy = message.model;

      if (message.stop_reason === "refusal") {
        throw new AnalysisError("refused", "The analysis could not be completed for this photo.");
      }
      if (message.stop_reason === "max_tokens") {
        throw new AnalysisError("invalid_output", "Model output was truncated.");
      }
      const parsed = SkinAnalysisSchema.safeParse(message.parsed_output ?? JSON.parse(text));
      if (!parsed.success) {
        throw new AnalysisError(
          "invalid_output",
          `Output failed validation: ${parsed.error.message.slice(0, 500)}`,
        );
      }

      const { analysis, warnings } = sanitizeAnalysis(parsed.data, sanitizeOpts);
      progress("done");
      return {
        analysis,
        model: servedBy,
        promptVersion: ANALYSIS_PROMPT_VERSION,
        latencyMs: Date.now() - started,
        usage,
        costUsd: costUsd(servedBy, usage),
        warnings: attempt > 1 ? [`succeeded on attempt ${attempt}`, ...warnings] : warnings,
        mock: false,
      };
    } catch (err) {
      lastError = err;
      if (budget.expired()) throw timeoutError(err);
      if (shouldRetry(err, attempt, budget)) continue;
      throw toAnalysisError(err);
    }
  }
  throw toAnalysisError(lastError);
}

/** Same contract as the Anthropic path: schema validation, one retry, sanitising. */
async function analyzeWithXai(opts: {
  input: AnalyzeInput;
  config: AiConfig;
  system: string;
  parts: XaiInputPart[];
  started: number;
  progress: (stage: ScanProgressStage) => void;
  sanitizeOpts: Parameters<typeof sanitizeAnalysis>[1];
  budget: Budget;
}): Promise<AnalyzeOutput> {
  const { config, progress, budget } = opts;
  const usage = emptyUsage();
  let cost = 0;
  let lastError: unknown;
  // Streamed: stages advance as the JSON arrives (parameters → concerns → routine notes).
  progress("analysing_texture");
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const out = await xaiStructured({
        config,
        model: config.model,
        system: opts.system,
        content: opts.parts,
        schema: SkinAnalysisSchema,
        schemaName: "skin_analysis",
        effort: config.analysisEffort,
        maxOutputTokens: 16000,
        signal: budget.signal,
        fetchImpl: opts.input.fetchImpl,
        onReasoning: () => progress("analysing_texture"),
        onText: (text) => progress(stageFromPartialJson(text)),
      });
      usage.inputTokens += out.usage.inputTokens;
      usage.outputTokens += out.usage.outputTokens;
      usage.cacheReadTokens += out.usage.cacheReadTokens;
      cost += out.costUsd;

      if (out.refused) {
        throw new AnalysisError("refused", "The analysis could not be completed for this photo.");
      }
      if (out.truncated) throw new AnalysisError("invalid_output", "Model output was truncated.");
      progress(stageFromPartialJson(out.text));
      const parsed = SkinAnalysisSchema.safeParse(JSON.parse(out.text));
      if (!parsed.success) {
        throw new AnalysisError(
          "invalid_output",
          `Output failed validation: ${parsed.error.message.slice(0, 500)}`,
        );
      }
      const { analysis, warnings } = sanitizeAnalysis(parsed.data, opts.sanitizeOpts);
      progress("done");
      return {
        analysis,
        model: out.model,
        promptVersion: ANALYSIS_PROMPT_VERSION,
        latencyMs: Date.now() - opts.started,
        usage,
        costUsd: Math.round(cost * 1e6) / 1e6,
        warnings: attempt > 1 ? [`succeeded on attempt ${attempt}`, ...warnings] : warnings,
        mock: false,
      };
    } catch (err) {
      lastError = err;
      if (budget.expired()) throw timeoutError(err);
      if (shouldRetry(err, attempt, budget)) continue;
      throw toAnalysisError(err);
    }
  }
  throw toAnalysisError(lastError);
}

function toAnalysisError(err: unknown): AnalysisError {
  if (err instanceof AnalysisError) return err;
  if (err instanceof XaiApiError) {
    if (err.status === 401 || err.status === 403)
      return new AnalysisError("auth", "AI service credentials are invalid.", { cause: err });
    if (err.status === 429)
      return new AnalysisError("rate_limited", "AI service is busy. Please try again shortly.", {
        cause: err,
      });
    return new AnalysisError("api_error", `AI service error (${err.status || "network"}).`, {
      cause: err,
    });
  }
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  ) {
    return new AnalysisError("auth", "AI service credentials are invalid.", { cause: err });
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new AnalysisError("rate_limited", "AI service is busy. Please try again shortly.", {
      cause: err,
    });
  }
  if (err instanceof SyntaxError) {
    return new AnalysisError("invalid_output", "Model output was not valid JSON.", { cause: err });
  }
  if (err instanceof Anthropic.APIError) {
    return new AnalysisError("api_error", `AI service error (${err.status ?? "network"}).`, {
      cause: err,
    });
  }
  return new AnalysisError("api_error", err instanceof Error ? err.message : "Unknown error", {
    cause: err,
  });
}
