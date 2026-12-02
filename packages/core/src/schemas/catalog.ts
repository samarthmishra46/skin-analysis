/**
 * Catalog ingestion (plan §5.1, §8): the shape brands send via API / CSV / Shopify sync, and the
 * AI-extracted product tags.
 */

import { z } from "zod";
import { ConcernIdSchema, IngredientIdSchema, SkinTypeSchema, TimeOfDaySchema } from "./analysis";
import { ProductStepSchema } from "./recommendation";

/** Money arrives in major units (e.g. 599.00); stored as integer minor units. */
const Price = z.coerce.number().nonnegative().max(10_000_000);

export const CatalogVariantInputSchema = z.object({
  externalId: z.string().min(1).max(200),
  title: z.string().max(300).default("Default"),
  sku: z.string().max(200).optional(),
  price: Price.optional(),
  inStock: z.boolean().default(true),
});

export const CatalogProductInputSchema = z.object({
  externalId: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  description: z.string().max(20_000).default(""),
  productType: z.string().max(200).optional(),
  handle: z.string().max(300).optional(),
  url: z.string().url().max(2000).optional(),
  imageUrl: z.string().url().max(2000).optional(),
  price: Price.optional(),
  currency: z.string().length(3).toUpperCase().default("INR"),
  inStock: z.boolean().default(true),
  published: z.boolean().default(true),
  tags: z.array(z.string().max(100)).max(100).default([]),
  /** Full INCI / ingredient list if the brand has it (improves enrichment a lot). */
  ingredients: z.string().max(10_000).optional(),
  variants: z.array(CatalogVariantInputSchema).max(250).default([]),
});

export const CatalogBatchSchema = z.object({
  products: z.array(CatalogProductInputSchema).min(1).max(500),
});

export type CatalogProductInput = z.infer<typeof CatalogProductInputSchema>;
export type CatalogProductInputRaw = z.input<typeof CatalogProductInputSchema>;

export const STRENGTHS = ["gentle", "medium", "strong"] as const;

/** AI-extracted tags (cheap model, once per product content hash). Editable by the brand. */
export const ProductEnrichmentSchema = z.object({
  step: ProductStepSchema,
  actives: z.array(
    z.object({
      /** Our ingredient id when it maps, else null (name kept for display). */
      ingredient: IngredientIdSchema.nullable(),
      name: z.string(),
      percent: z.number().min(0).max(100).nullable(),
    }),
  ),
  targetsConcerns: z.array(ConcernIdSchema),
  suitableSkinTypes: z.array(SkinTypeSchema),
  timeOfDay: TimeOfDaySchema,
  strength: z.enum(STRENGTHS),
  contraindications: z.array(z.string()),
});
export type ProductEnrichment = z.infer<typeof ProductEnrichmentSchema>;

// ------------------------------------------------------------------------- CSV

/** RFC 4180-ish CSV parser (quotes, escaped quotes, CRLF, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const BOOL_TRUE = /^(true|yes|y|1|in stock|instock|available)$/i;
const BOOL_FALSE = /^(false|no|n|0|out of stock|outofstock|unavailable|draft)$/i;

function toBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v.trim() === "") return fallback;
  if (BOOL_TRUE.test(v.trim())) return true;
  if (BOOL_FALSE.test(v.trim())) return false;
  return fallback;
}

/** Header aliases (lower-cased) → canonical field. Accepts Shopify product-export headers too. */
const HEADER_ALIASES: Record<
  string,
  keyof CatalogProductInputRaw | "variantId" | "variantTitle" | "sku"
> = {
  id: "externalId",
  external_id: "externalId",
  externalid: "externalId",
  product_id: "externalId",
  handle: "handle",
  title: "title",
  name: "title",
  description: "description",
  "body (html)": "description",
  body_html: "description",
  type: "productType",
  product_type: "productType",
  producttype: "productType",
  url: "url",
  product_url: "url",
  image: "imageUrl",
  image_url: "imageUrl",
  "image src": "imageUrl",
  price: "price",
  "variant price": "price",
  currency: "currency",
  in_stock: "inStock",
  instock: "inStock",
  available: "inStock",
  published: "published",
  status: "published",
  tags: "tags",
  ingredients: "ingredients",
  inci: "ingredients",
  sku: "sku",
  "variant sku": "sku",
  variant_id: "variantId",
  variant_title: "variantTitle",
};

export interface CsvImportResult {
  products: CatalogProductInput[];
  errors: { row: number; message: string }[];
}

/**
 * Parse a catalog CSV. One row per product, or one row per variant (rows sharing an id/handle
 * are merged into one product with several variants).
 */
export function catalogFromCsv(text: string): CsvImportResult {
  const rows = parseCsv(text);
  const errors: CsvImportResult["errors"] = [];
  if (rows.length < 2)
    return { products: [], errors: [{ row: 1, message: "The file has no data rows." }] };
  const header = rows[0]!.map((h) => HEADER_ALIASES[h.trim().toLowerCase()]);
  if (!header.includes("title")) errors.push({ row: 1, message: "Missing a 'title' column." });
  if (!header.includes("externalId") && !header.includes("handle")) {
    errors.push({ row: 1, message: "Missing an 'id' or 'handle' column." });
  }
  if (errors.length) return { products: [], errors };

  const byId = new Map<
    string,
    CatalogProductInputRaw & { variants: NonNullable<CatalogProductInputRaw["variants"]> }
  >();
  rows.slice(1).forEach((cells, idx) => {
    const rowNo = idx + 2;
    const get = (f: string) => {
      const i = header.indexOf(f as never);
      return i >= 0 ? cells[i]?.trim() : undefined;
    };
    const id = get("externalId") || get("handle");
    if (!id) {
      errors.push({ row: rowNo, message: "Missing id/handle." });
      return;
    }
    let p = byId.get(id);
    if (!p) {
      const status = get("published");
      p = {
        externalId: id,
        title: get("title") ?? "",
        description: get("description") ?? "",
        productType: get("productType") || undefined,
        handle: get("handle") || undefined,
        url: get("url") || undefined,
        imageUrl: get("imageUrl") || undefined,
        price: get("price") ? Number(get("price")!.replace(/[^0-9.]/g, "")) : undefined,
        currency: get("currency") || undefined,
        inStock: toBool(get("inStock"), true),
        published:
          status && /^(active|draft|archived)$/i.test(status)
            ? /^active$/i.test(status)
            : toBool(status, true),
        tags: (get("tags") ?? "")
          .split(/[,;|]/)
          .map((t) => t.trim())
          .filter(Boolean),
        ingredients: get("ingredients") || undefined,
        variants: [],
      };
      byId.set(id, p);
    } else if (!p.title && get("title")) p.title = get("title")!;
    const vId = get("variantId") || get("sku");
    if (vId) {
      p.variants.push({
        externalId: vId,
        title: get("variantTitle") || "Default",
        sku: get("sku") || undefined,
        price: get("price") ? Number(get("price")!.replace(/[^0-9.]/g, "")) : undefined,
        inStock: toBool(get("inStock"), true),
      });
    }
  });

  const products: CatalogProductInput[] = [];
  let i = 0;
  for (const raw of byId.values()) {
    i++;
    const parsed = CatalogProductInputSchema.safeParse(raw);
    if (parsed.success) products.push(parsed.data);
    else
      errors.push({
        row: i + 1,
        message: `${raw.externalId}: ${parsed.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`,
      });
  }
  return { products, errors };
}
