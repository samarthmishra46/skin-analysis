/**
 * Minimal error reporting to Sentry via its envelope ingestion endpoint (no SDK, so it works
 * without extra dependencies). No-op unless SENTRY_DSN is set. Can be replaced by @sentry/nextjs
 * later; keep calling `reportError`.
 *
 * Never put images, base64 payloads, landmarks or personal data in `extra`.
 */
import { randomUUID } from "node:crypto";

interface Dsn {
  publicKey: string;
  host: string;
  projectId: string;
  protocol: string;
  path: string;
}

export function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.split("/").filter(Boolean).pop();
    if (!u.username || !projectId) return null;
    const path = u.pathname.slice(0, u.pathname.lastIndexOf("/"));
    return {
      publicKey: u.username,
      host: u.host,
      projectId,
      protocol: u.protocol.replace(":", ""),
      path,
    };
  } catch {
    return null;
  }
}

export function buildEnvelope(
  err: unknown,
  ctx: { tags?: Record<string, string>; extra?: Record<string, unknown> },
  dsn: string,
) {
  const error = err instanceof Error ? err : new Error(String(err));
  const eventId = randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    server_name: "web",
    tags: ctx.tags,
    extra: ctx.extra,
    exception: {
      values: [
        {
          type: error.name,
          value: error.message.slice(0, 2000),
          stacktrace: {
            frames: (error.stack ?? "")
              .split("\n")
              .slice(1, 30)
              .reverse()
              .map((line) => ({ function: line.trim().replace(/^at /, "").slice(0, 300) })),
          },
        },
      ],
    },
  };
  const body = [
    JSON.stringify({ event_id: eventId, dsn, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  return { eventId, body };
}

export async function reportError(
  err: unknown,
  ctx: { tags?: Record<string, string>; extra?: Record<string, unknown> } = {},
): Promise<void> {
  const raw = process.env.SENTRY_DSN;
  const dsn = parseDsn(raw);
  if (!dsn || !raw) return;
  try {
    const { body } = buildEnvelope(err, ctx, raw);
    await fetch(`${dsn.protocol}://${dsn.host}${dsn.path}/api/${dsn.projectId}/envelope/`, {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=skin-analysis/1.0`,
      },
      body,
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Reporting must never break the request.
  }
}
