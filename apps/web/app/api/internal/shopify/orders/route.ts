import { ConversionEvent, isValidObjectId, Scan } from "@repo/db";
import { z } from "zod";
import { authenticateInternal, errorResponse, HttpError, json } from "@/lib/http";

const Body = z.object({
  orderId: z.string().min(1),
  currency: z.string().length(3),
  lines: z
    .array(
      z.object({
        scanId: z.string(),
        productId: z.string(),
        valueMinor: z.number().int().nonnegative(),
      }),
    )
    .max(250),
});

/** orders/create attribution: one ORDER event per (order, scan); idempotent on webhook retries. */
export async function POST(request: Request) {
  try {
    const auth = await authenticateInternal(request);
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "invalid_request", "Invalid order payload.");
    const byScan = new Map<string, { productIds: string[]; value: number }>();
    for (const l of body.data.lines) {
      if (!isValidObjectId(l.scanId)) continue;
      const e = byScan.get(l.scanId) ?? { productIds: [], value: 0 };
      e.productIds.push(l.productId);
      e.value += l.valueMinor;
      byScan.set(l.scanId, e);
    }
    let recorded = 0;
    for (const [scanId, e] of byScan) {
      if (!(await Scan.exists({ _id: scanId, brandId: auth.brand._id }))) continue;
      const res = await ConversionEvent.updateOne(
        { type: "ORDER", externalId: `${body.data.orderId}:${scanId}` },
        {
          $setOnInsert: {
            scanId,
            brandId: auth.brand._id,
            productIds: e.productIds,
            valueMinor: e.value,
            currency: body.data.currency,
          },
        },
        { upsert: true },
      );
      recorded += res.upsertedCount;
    }
    return json({ recorded });
  } catch (err) {
    return errorResponse(err);
  }
}
