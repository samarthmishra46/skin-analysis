import { createHash, randomBytes } from "node:crypto";
import { ApiKey, Brand, type BrandDoc } from "./models";
import type { HydratedDocument, Types } from "mongoose";

export type ApiKeyKind = "PUBLISHABLE" | "SECRET";

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** pk_live_… / sk_live_… (or _test_ outside production). */
export function generateApiKey(kind: ApiKeyKind, env = process.env.NODE_ENV) {
  const mode = env === "production" ? "live" : "test";
  const raw = `${kind === "PUBLISHABLE" ? "pk" : "sk"}_${mode}_${randomBytes(24).toString("base64url")}`;
  return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, 12) };
}

export async function createApiKey(
  brandId: Types.ObjectId | string,
  kind: ApiKeyKind,
  opts: { allowedOrigins?: string[]; label?: string } = {},
) {
  const key = generateApiKey(kind);
  const doc = await ApiKey.create({
    brandId,
    type: kind,
    prefix: key.prefix,
    hash: key.hash,
    token: kind === "PUBLISHABLE" ? key.raw : undefined,
    allowedOrigins: opts.allowedOrigins ?? [],
    label: opts.label,
  });
  return { doc, raw: key.raw };
}

export interface ResolvedKey {
  brand: HydratedDocument<BrandDoc>;
  kind: ApiKeyKind;
  allowedOrigins: string[];
  keyId: string;
}

/** Look up an active key and its brand. Returns null for unknown or revoked keys. */
export async function resolveApiKey(raw: string | null | undefined): Promise<ResolvedKey | null> {
  if (!raw || !/^(pk|sk)_(live|test)_[A-Za-z0-9_-]{16,}$/.test(raw)) return null;
  const key = await ApiKey.findOne({ hash: hashApiKey(raw), revokedAt: { $exists: false } }).lean();
  if (!key) return null;
  const brand = await Brand.findById(key.brandId);
  if (!brand) return null;
  void ApiKey.updateOne({ _id: key._id }, { $set: { lastUsedAt: new Date() } }).exec();
  return {
    brand,
    kind: key.type,
    allowedOrigins: key.allowedOrigins ?? [],
    keyId: String(key._id),
  };
}

/** Normalise "https://Shop.com/" → "https://shop.com" for origin comparisons. */
export function normalizeOrigin(origin: string): string {
  try {
    const u = new URL(origin);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return origin.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export function originAllowed(origin: string | null, allowed: readonly string[]): boolean {
  if (allowed.length === 0) return true; // unrestricted key (dev / server-side use)
  if (!origin) return false;
  const o = normalizeOrigin(origin);
  return allowed.some((a) => {
    const n = normalizeOrigin(a);
    if (n.startsWith("*.")) return o.endsWith(n.slice(1)) || o.split("//")[1] === n.slice(2);
    if (n.includes("//*.")) {
      const [proto, host] = n.split("//*.");
      return o.startsWith(`${proto}//`) && (o.endsWith(`.${host}`) || o === `${proto}//${host}`);
    }
    return o === n;
  });
}
