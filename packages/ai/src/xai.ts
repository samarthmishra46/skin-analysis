/**
 * xAI (Grok) provider, used when LLM_PROVIDER=xai. Calls the Responses API directly with fetch
 * (no SDK dependency): structured output via `text.format` json_schema (strict), images as
 * base64 data URLs, `store: false` so selfies are not retained on xAI's side.
 *
 * Server-only: reads the API key from config.
 */

import { z } from "zod";
import type { AiConfig, Effort } from "./config";
import { priceFor, type TokenUsage } from "./pricing";

export const XAI_BASE_URL = "https://api.x.ai/v1";

export type XaiInputPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail?: "high" | "low" | "auto" };

export interface XaiStructuredRequest {
  config: AiConfig;
  model: string;
  system: string;
  content: XaiInputPart[];
  /** Zod schema for the output; converted to JSON Schema and re-validated by the caller. */
  schema: z.ZodType;
  schemaName: string;
  effort: Effort;
  maxOutputTokens: number;
  signal?: AbortSignal;
  /** Injected fetch (tests). */
  fetchImpl?: typeof fetch;
  /**
   * Streaming callbacks. When either is set the request is streamed (SSE): `onReasoning` fires
   * when the model starts reasoning, `onText` with the full output text so far.
   */
  onReasoning?: () => void;
  onText?: (textSoFar: string) => void;
}

export interface XaiStructuredResult {
  /** Raw output text (JSON). */
  text: string;
  /** Model that served the request. */
  model: string;
  usage: TokenUsage;
  costUsd: number;
  refused: boolean;
  truncated: boolean;
}

/** HTTP-level failure from the xAI API; `status` 0 means network error. */
export class XaiApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "XaiApiError";
  }
}

/** xAI accepts low/medium/high/xhigh; there is no "max". */
export function xaiEffort(effort: Effort): "low" | "medium" | "high" | "xhigh" {
  return effort === "max" ? "xhigh" : effort;
}

const schemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();
export function xaiJsonSchema(schema: z.ZodType): Record<string, unknown> {
  let json = schemaCache.get(schema);
  if (!json) {
    const { $schema: _drop, ...rest } = z.toJSONSchema(schema, {
      target: "draft-2020-12",
      io: "output",
    }) as Record<string, unknown>;
    json = rest;
    schemaCache.set(schema, json);
  }
  return json;
}

export function imagePart(jpeg: Buffer): XaiInputPart {
  return {
    type: "input_image",
    image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
    detail: "high",
  };
}

interface XaiResponseBody {
  model?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string; refusal?: string }>;
  }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
    /** Billed cost in 1e-10 USD ("ticks"); seen on live responses (Dec 2026). */
    cost_in_usd_ticks?: number;
    /** Older/alternative field name, kept as a fallback. */
    cost_in_nano_usd?: number;
  };
  error?: { message?: string } | string | null;
}

export async function xaiStructured(req: XaiStructuredRequest): Promise<XaiStructuredResult> {
  if (!req.config.apiKey) throw new XaiApiError(401, "XAI_API_KEY is not set");
  const doFetch = req.fetchImpl ?? fetch;
  const body = {
    model: req.model,
    store: false,
    // Streaming doesn't make the answer faster, but it lets the scan show real progress.
    ...(req.onReasoning || req.onText ? { stream: true } : {}),
    max_output_tokens: req.maxOutputTokens,
    reasoning: { effort: xaiEffort(req.effort) },
    // Static system prompt first so xAI's automatic prompt cache can reuse it.
    input: [
      { role: "system", content: req.system },
      { role: "user", content: req.content },
    ],
    text: {
      format: {
        type: "json_schema",
        name: req.schemaName,
        schema: xaiJsonSchema(req.schema),
        strict: true,
      },
    },
  };

  const timeout = AbortSignal.timeout(120_000);
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
  let res: Response | undefined;
  let lastErr: unknown;
  // Two retries on 429/5xx/network, like the Anthropic client's maxRetries: 2.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    try {
      res = await doFetch(`${process.env.XAI_BASE_URL || XAI_BASE_URL}/responses`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${req.config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (signal.aborted) throw err;
      lastErr = err;
      res = undefined;
      continue;
    }
    if (res.status !== 429 && res.status < 500) break;
  }
  if (!res) throw new XaiApiError(0, "xAI network error", { cause: lastErr });

  const streamed = res.ok && (res.headers.get("content-type") ?? "").includes("text/event-stream");
  const json = streamed
    ? await readStream(res, req, signal)
    : ((await res.json().catch(() => ({}))) as XaiResponseBody);
  if (!res.ok) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    throw new XaiApiError(
      res.status,
      `xAI API ${res.status}: ${(msg ?? res.statusText).slice(0, 300)}`,
    );
  }

  let text = "";
  let refused = false;
  for (const item of json.output ?? []) {
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type === "output_text" && part.text) text += part.text;
      if (part.type === "refusal") refused = true;
    }
  }

  const model = json.model?.startsWith("grok") ? json.model : req.model;
  const u = json.usage ?? {};
  // Opt-in: raw usage (counts only, no content) to check how xAI reports reasoning tokens.
  if (process.env.XAI_LOG_USAGE === "1")
    console.info(
      "[xai] usage",
      JSON.stringify({ model: json.model, status: json.status, usage: u }),
    );
  const cached = u.input_tokens_details?.cached_tokens ?? 0;
  const usage: TokenUsage = {
    inputTokens: Math.max(0, (u.input_tokens ?? 0) - cached),
    // output_tokens already includes reasoning tokens (verified on a live response:
    // input + output = total_tokens, and output ≥ reasoning).
    outputTokens: u.output_tokens ?? 0,
    cacheCreationTokens: 0,
    cacheReadTokens: cached,
  };

  return {
    text,
    model,
    usage,
    costUsd:
      typeof u.cost_in_usd_ticks === "number"
        ? round6(u.cost_in_usd_ticks / 1e10)
        : typeof u.cost_in_nano_usd === "number"
          ? round6(u.cost_in_nano_usd / 1e9)
          : tableCost(model, usage),
    refused: refused || json.incomplete_details?.reason === "content_filter",
    truncated: json.status === "incomplete" && json.incomplete_details?.reason !== "content_filter",
  };
}

/**
 * Reads a streamed Responses API answer (OpenAI-style SSE, verified live Dec 2026): reasoning
 * summary deltas first, then `response.output_text.delta`, and a final `response.completed` /
 * `response.incomplete` / `response.failed` event whose `response` is the same body the
 * non-streamed call returns (output, status, usage with cost).
 */
async function readStream(
  res: Response,
  req: XaiStructuredRequest,
  signal: AbortSignal,
): Promise<XaiResponseBody> {
  if (!res.body) throw new XaiApiError(0, "xAI stream has no body");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let text = "";
  let reasoning = false;
  // Assigned inside the closure; the cast stops TS narrowing it to `null`.
  let final = null as XaiResponseBody | null;
  const handle = (block: string) => {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    let ev: { type?: string; delta?: string; response?: XaiResponseBody; error?: unknown };
    try {
      ev = JSON.parse(data) as typeof ev;
    } catch {
      return;
    }
    const type = ev.type ?? "";
    if (!reasoning && type.startsWith("response.reasoning")) {
      reasoning = true;
      req.onReasoning?.();
    } else if (type === "response.output_text.delta" && ev.delta) {
      text += ev.delta;
      req.onText?.(text);
    } else if (
      (type === "response.completed" ||
        type === "response.incomplete" ||
        type === "response.failed") &&
      ev.response
    ) {
      final = ev.response;
    } else if (type === "error") {
      const e = ev.error as { message?: string } | string | undefined;
      throw new XaiApiError(
        500,
        `xAI stream error: ${String(typeof e === "string" ? e : e?.message).slice(0, 300)}`,
      );
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value.replace(/\r\n/g, "\n");
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        handle(buf.slice(0, i));
        buf = buf.slice(i + 2);
      }
    }
    if (buf.trim()) handle(buf);
  } catch (err) {
    if (signal.aborted || err instanceof XaiApiError) throw err;
    throw new XaiApiError(0, "xAI stream interrupted", { cause: err });
  }
  if (!final) throw new XaiApiError(0, "xAI stream ended without a final response");
  if (final.status === "failed") {
    const e = final.error;
    throw new XaiApiError(
      500,
      `xAI response failed: ${String(typeof e === "string" ? e : e?.message).slice(0, 300)}`,
    );
  }
  return final;
}

function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

function tableCost(model: string, u: TokenUsage): number {
  const p = priceFor(model);
  if (!p) return 0;
  return round6(
    (u.inputTokens * p.input + u.cacheReadTokens * p.cacheRead + u.outputTokens * p.output) /
      1_000_000,
  );
}
