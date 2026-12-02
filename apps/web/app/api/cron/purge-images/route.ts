import { connectDb, Scan } from "@repo/db";
import { purgeScanImages } from "@/lib/scans";

/** Delete retained images past their TTL (daily; Authorization: Bearer CRON_SECRET). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  await connectDb();
  const filter = { imageExpiresAt: { $lte: new Date() } };
  const deleted = await purgeScanImages(filter);
  await Scan.updateMany(filter, { $unset: { imageKey: 1, imageExpiresAt: 1 } });
  return Response.json({ deleted });
}
