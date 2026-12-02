import { pingDb } from "@repo/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const ok = await pingDb();
  return Response.json({ ok, db: ok ? "ok" : "error" }, { status: ok ? 200 : 503 });
}
