import { createHash, timingSafeEqual } from "node:crypto";
import {
  Brand,
  connectDb,
  hitRateLimit,
  originAllowed,
  resolveApiKey,
  type ResolvedKey,
} from "@repo/db";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

const CORS_ALLOW_HEADERS = "content-type, x-skinscan-key, x-anon-id";

/**
 * CORS for the JS embed (brand sites call this API cross-origin). Preflights are answered for any
 * origin because the key isn't visible yet; the real request only gets Access-Control-Allow-Origin
 * when the key's allowedOrigins match.
 */
export function preflight(request: Request): Response {
  const origin = request.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: {
      ...(origin ? { "access-control-allow-origin": origin, vary: "origin" } : {}),
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-allow-headers": CORS_ALLOW_HEADERS,
      "access-control-max-age": "600",
    },
  });
}

export function corsHeaders(request: Request, auth?: ResolvedKey | null): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !auth || !originAllowed(origin, auth.allowedOrigins)) return {};
  return { "access-control-allow-origin": origin, vary: "origin" };
}

export function json(
  data: unknown,
  init: ResponseInit = {},
  extraHeaders: Record<string, string> = {},
) {
  return Response.json(data, {
    ...init,
    headers: { ...extraHeaders, ...(init.headers as Record<string, string>) },
  });
}

export function errorResponse(err: unknown, extraHeaders: Record<string, string> = {}): Response {
  if (err instanceof HttpError) {
    return json(
      { error: { code: err.code, message: err.message } },
      { status: err.status },
      { ...extraHeaders, ...err.headers },
    );
  }
  console.error("[api] unexpected error", err instanceof Error ? err.message : err);
  void import("./observability").then((o) => o.reportError(err, { tags: { area: "api" } }));
  return json(
    { error: { code: "internal", message: "Something went wrong." } },
    { status: 500 },
    extraHeaders,
  );
}

/**
 * Authenticate a storefront/widget request with a publishable key (header `x-skinscan-key`, or
 * `?key=` for EventSource which can't set headers) or a secret key (server-to-server).
 * Publishable keys must come from an allowed Origin.
 */
export async function authenticate(request: Request): Promise<ResolvedKey> {
  await connectDb();
  if (request.headers.has("x-internal-secret")) return authenticateInternal(request);
  const url = new URL(request.url);
  const raw = request.headers.get("x-skinscan-key") ?? url.searchParams.get("key");
  const auth = await resolveApiKey(raw);
  if (!auth) throw new HttpError(401, "invalid_key", "Missing or invalid API key.");
  if (auth.brand.active === false)
    throw new HttpError(403, "brand_inactive", "This store's skin analysis is not active.");
  if (auth.kind === "PUBLISHABLE") {
    const origin = request.headers.get("origin") ?? sameOriginFallback(request);
    // This app's own origin (hosted scan page /s/[slug]) may always use a brand's publishable key.
    const own = origin !== null && origin === appOrigin(request);
    if (!own && !originAllowed(origin, auth.allowedOrigins)) {
      throw new HttpError(403, "origin_not_allowed", "This key can't be used from this website.");
    }
  }
  return auth;
}

function appOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  try {
    return new URL(configured || request.url).origin;
  } catch {
    return new URL(request.url).origin;
  }
}

/** Same-origin GETs (and EventSource) often omit Origin; fall back to Referer's origin. */
function sameOriginFallback(request: Request): string | null {
  const ref = request.headers.get("referer");
  if (!ref) return null;
  try {
    return new URL(ref).origin;
  } catch {
    return null;
  }
}

export function internalSecretValid(value: string | null): boolean {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.startsWith("change-me") || !value) return false;
  const a = Buffer.from(value);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Server-to-server calls from the Shopify app: `x-internal-secret` + `x-shop-domain`.
 * `x-internal-scope: admin` (embedded admin) acts like a secret key; anything else (storefront
 * traffic forwarded by the app proxy) acts like a publishable key, so anonId scoping still applies.
 */
export async function authenticateInternal(request: Request): Promise<ResolvedKey> {
  if (!internalSecretValid(request.headers.get("x-internal-secret"))) {
    throw new HttpError(401, "invalid_internal_secret", "Invalid internal credentials.");
  }
  const shop = request.headers.get("x-shop-domain")?.toLowerCase();
  if (!shop) throw new HttpError(400, "missing_shop", "Missing shop domain.");
  const brand = await Brand.findOne({ shopDomain: shop });
  if (!brand) throw new HttpError(404, "shop_not_installed", "This shop is not installed.");
  if (brand.active === false)
    throw new HttpError(403, "brand_inactive", "This shop has uninstalled the app.");
  const admin = request.headers.get("x-internal-scope") === "admin";
  return { brand, kind: admin ? "SECRET" : "PUBLISHABLE", allowedOrigins: [], keyId: "internal" };
}

/** Catalog and other brand-admin endpoints require a secret key (server-to-server). */
export async function authenticateSecret(request: Request): Promise<ResolvedKey> {
  const auth = await authenticate(request);
  if (auth.kind !== "SECRET")
    throw new HttpError(403, "secret_key_required", "This endpoint requires a secret key.");
  return auth;
}

/**
 * Client IP for rate limiting. Proxy headers are spoofable, so they're only trusted on Vercel
 * (which overwrites them) or when TRUST_PROXY=1 (behind your own reverse proxy). Otherwise all
 * requests share one bucket, which is safe but coarse.
 */
export function clientIp(request: Request): string {
  if (!(process.env.VERCEL || process.env.TRUST_PROXY === "1")) return "untrusted-proxy";
  const real = request.headers.get("x-real-ip");
  const fwd = request.headers.get("x-forwarded-for");
  return real?.trim() || fwd?.split(",")[0]?.trim() || "unknown";
}

/** Fixed-window limit that throws 429 with Retry-After. */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const rl = await hitRateLimit(key, limit, windowSeconds);
  if (!rl.allowed) {
    const retry = Math.max(1, Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000));
    throw new HttpError(429, "rate_limited", "Too many requests. Please try again later.", {
      "retry-after": String(retry),
    });
  }
}

/** Cloudflare Turnstile check (hosted page). Disabled unless TURNSTILE_SECRET_KEY is set. */
export async function verifyTurnstile(token: string | null, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip && !ip.startsWith("untrusted")) body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8000),
    });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

/** True when the request comes from this app's own pages (hosted scan page). */
export function fromOwnOrigin(request: Request): boolean {
  const origin = request.headers.get("origin") ?? sameOriginFallback(request);
  return origin !== null && origin === appOrigin(request);
}

/** Salted hash so raw IPs are never stored. */
export function hashIp(ip: string): string {
  return createHash("sha256")
    .update(`${process.env.IP_HASH_SALT ?? "dev-salt"}:${ip}`)
    .digest("hex")
    .slice(0, 32);
}

export const ANON_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
