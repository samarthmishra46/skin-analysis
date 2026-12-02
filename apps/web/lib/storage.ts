/**
 * Opt-in image retention (plan §10): S3-compatible object storage (Cloudflare R2, AWS S3, MinIO)
 * via a minimal AWS Signature V4 client, so no SDK is needed. Images are stored ONLY when the
 * shopper ticked "keep my photo" and storage is configured; they expire after
 * IMAGE_RETENTION_TTL_DAYS (purged by /api/cron/purge-images; also set a bucket lifecycle rule).
 */
import { createHash, createHmac } from "node:crypto";

const sha256hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data).digest();

export interface SigV4Request {
  method: string;
  url: URL;
  headers: Record<string, string>;
  payloadHash: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service?: string;
  /** yyyymmddThhmmssZ */
  amzDate: string;
}

/** AWS Signature Version 4 `Authorization` header (header-based auth). */
export function signV4(r: SigV4Request): string {
  const service = r.service ?? "s3";
  const date = r.amzDate.slice(0, 8);
  const headers = Object.fromEntries(
    Object.entries(r.headers).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, " ")]),
  );
  const signedHeaders = Object.keys(headers).sort();
  const canonicalQuery = [...r.url.searchParams.entries()]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalPath = r.url.pathname
    .split("/")
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join("/");
  const canonicalRequest = [
    r.method,
    canonicalPath || "/",
    canonicalQuery,
    signedHeaders.map((h) => `${h}:${headers[h]}\n`).join(""),
    signedHeaders.join(";"),
    r.payloadHash,
  ].join("\n");
  const scope = `${date}/${r.region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", r.amzDate, scope, sha256hex(canonicalRequest)].join(
    "\n",
  );
  const kSigning = hmac(
    hmac(hmac(hmac(`AWS4${r.secretAccessKey}`, date), r.region), service),
    "aws4_request",
  );
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${r.accessKeyId}/${scope}, SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`;
}

interface StorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  ttlDays: number;
}

export function storageConfig(env: NodeJS.ProcessEnv = process.env): StorageConfig | null {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
  return {
    endpoint: S3_ENDPOINT.replace(/\/+$/, ""),
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    region: env.S3_REGION || "auto", // R2 uses "auto"
    ttlDays: Math.max(1, Number(env.IMAGE_RETENTION_TTL_DAYS ?? 30)),
  };
}

async function send(
  cfg: StorageConfig,
  method: "PUT" | "DELETE",
  key: string,
  body?: Buffer,
  contentType?: string,
) {
  const url = new URL(
    `${cfg.endpoint}/${cfg.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`,
  );
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const payloadHash = body ? sha256hex(body) : sha256hex("");
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType) headers["content-type"] = contentType;
  const authorization = signV4({
    method,
    url,
    headers,
    payloadHash,
    amzDate,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    region: cfg.region,
  });
  const res = await fetch(url, {
    method,
    headers: { ...headers, authorization },
    body: body ? new Uint8Array(body) : undefined,
  });
  if (!res.ok && !(method === "DELETE" && res.status === 404))
    throw new Error(`object storage ${method} ${res.status}`);
}

/** Store a retained scan image. Returns the key and expiry, or null when storage isn't configured. */
export async function retainImage(
  brandId: string,
  scanId: string,
  jpeg: Buffer,
): Promise<{ key: string; expiresAt: Date } | null> {
  const cfg = storageConfig();
  if (!cfg) return null;
  const key = `scans/${brandId}/${scanId}.jpg`;
  await send(cfg, "PUT", key, jpeg, "image/jpeg");
  return { key, expiresAt: new Date(Date.now() + cfg.ttlDays * 86_400_000) };
}

export async function deleteRetainedImage(key: string): Promise<void> {
  const cfg = storageConfig();
  if (cfg) await send(cfg, "DELETE", key);
}
