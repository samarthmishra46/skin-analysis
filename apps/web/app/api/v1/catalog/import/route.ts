import { catalogFromCsv } from "@repo/core";
import { upsertCatalog } from "@repo/db";
import { after } from "next/server";
import { enrichProducts } from "@/lib/catalog";
import { authenticateSecret, enforceRateLimit, errorResponse, HttpError, json } from "@/lib/http";

export const maxDuration = 300;
const MAX_BYTES = 5 * 1024 * 1024;

/** CSV import: body is text/csv, or multipart with a `file` field. */
export async function POST(request: Request) {
  try {
    const auth = await authenticateSecret(request);
    await enforceRateLimit(`catalog:${auth.brand._id}`, 240, 3600);
    let text: string;
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const file = (await request.formData()).get("file");
      if (!(file instanceof File)) throw new HttpError(400, "invalid_request", "Missing file.");
      if (file.size > MAX_BYTES) throw new HttpError(413, "too_large", "CSV is larger than 5 MB.");
      text = await file.text();
    } else {
      text = await request.text();
      if (text.length > MAX_BYTES)
        throw new HttpError(413, "too_large", "CSV is larger than 5 MB.");
    }
    const { products, errors } = catalogFromCsv(text);
    if (!products.length) return json({ imported: 0, errors }, { status: 400 });
    let toEnrich: string[] = [];
    const totals = { created: 0, updated: 0, unchanged: 0 };
    for (let i = 0; i < products.length; i += 500) {
      const r = await upsertCatalog(auth.brand._id, products.slice(i, i + 500));
      totals.created += r.created;
      totals.updated += r.updated;
      totals.unchanged += r.unchanged;
      toEnrich = toEnrich.concat(r.toEnrich);
    }
    if (toEnrich.length)
      after(() =>
        enrichProducts({ ids: toEnrich }, toEnrich.length).then((r) => console.info("[enrich]", r)),
      );
    return json({ imported: products.length, ...totals, toEnrich: toEnrich.length, errors });
  } catch (err) {
    return errorResponse(err);
  }
}
