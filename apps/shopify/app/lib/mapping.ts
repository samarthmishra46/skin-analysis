/**
 * Pure Shopify → core mapping (unit-tested). GraphQL product nodes and bulk-operation JSONL both
 * become CatalogProductInput; order line items become attribution lines.
 */

import { CatalogProductInputSchema, type CatalogProductInput } from "@repo/core";

export interface ShopifyVariantNode {
  id: string;
  title: string;
  sku?: string | null;
  price?: string | null;
  availableForSale?: boolean | null;
}

export interface ShopifyProductNode {
  id: string;
  title: string;
  description?: string | null;
  productType?: string | null;
  handle: string;
  onlineStoreUrl?: string | null;
  tags?: string[];
  status?: string;
  ingredients?: { value?: string | null } | null;
  media?: { nodes?: { preview?: { image?: { url?: string | null } | null } | null }[] };
  variants?: { nodes: ShopifyVariantNode[] };
}

export const PRODUCT_FIELDS = `
  id title description productType handle onlineStoreUrl tags status
  ingredients: metafield(namespace: "custom", key: "ingredients") { value }
`;

export const PRODUCT_QUERY = `#graphql
  query ProductForSync($id: ID!) {
    product(id: $id) {
      ${PRODUCT_FIELDS}
      media(first: 1) { nodes { preview { image { url } } } }
      variants(first: 100) { nodes { id title sku price availableForSale } }
    }
  }`;

/** Bulk query: nested connections become child JSONL lines linked by __parentId. */
export const BULK_PRODUCTS_QUERY = `
  {
    products(query: "status:active") {
      edges { node {
        ${PRODUCT_FIELDS}
        media(first: 1) { edges { node { preview { image { url } } } } }
        variants { edges { node { id title sku price availableForSale } } }
      } }
    }
  }`;

export function toCatalogInput(
  p: ShopifyProductNode,
  shop: string,
  currency = "INR",
): CatalogProductInput | null {
  const variants = (p.variants?.nodes ?? []).map((v) => ({
    externalId: v.id,
    title: v.title || "Default",
    sku: v.sku || undefined,
    price: v.price ? Number(v.price) : undefined,
    inStock: v.availableForSale !== false,
  }));
  const prices = variants
    .map((v) => v.price)
    .filter((x): x is number => typeof x === "number" && !Number.isNaN(x));
  const image = p.media?.nodes?.[0]?.preview?.image?.url ?? undefined;
  const parsed = CatalogProductInputSchema.safeParse({
    externalId: p.id,
    title: p.title,
    description: (p.description ?? "").slice(0, 20_000),
    productType: p.productType || undefined,
    handle: p.handle,
    url: p.onlineStoreUrl || `https://${shop}/products/${p.handle}`,
    imageUrl: image || undefined,
    price: prices.length ? Math.min(...prices) : undefined,
    currency,
    inStock: variants.length ? variants.some((v) => v.inStock) : true,
    published: (p.status ?? "ACTIVE") === "ACTIVE",
    tags: (p.tags ?? []).slice(0, 100),
    ingredients: p.ingredients?.value || undefined,
    variants: variants.slice(0, 250),
  });
  return parsed.success ? parsed.data : null;
}

/** Reassemble bulk-operation JSONL (parents first, children carry __parentId) into product nodes. */
export function productsFromBulkJsonl(jsonl: string): ShopifyProductNode[] {
  const products = new Map<string, ShopifyProductNode>();
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line) as Record<string, unknown> & { __parentId?: string; id?: string };
    if (!obj.__parentId) {
      products.set(obj.id as string, {
        ...(obj as unknown as ShopifyProductNode),
        media: { nodes: [] },
        variants: { nodes: [] },
      });
      continue;
    }
    const parent = products.get(obj.__parentId);
    if (!parent) continue;
    if (typeof obj.id === "string" && obj.id.includes("/ProductVariant/"))
      parent.variants!.nodes.push(obj as unknown as ShopifyVariantNode);
    else if (obj.preview) parent.media!.nodes!.push(obj as { preview: { image: { url: string } } });
  }
  return [...products.values()];
}

export interface OrderWebhookPayload {
  id: number | string;
  admin_graphql_api_id?: string;
  currency?: string;
  line_items?: {
    product_id?: number | null;
    price?: string;
    quantity?: number;
    properties?: { name: string; value: string }[] | null;
  }[];
}

/** Lines tagged with `_skinscan_id` (set by the widget on /cart/add.js). */
export function attributionFromOrder(order: OrderWebhookPayload) {
  const lines = (order.line_items ?? []).flatMap((li) => {
    const scanId = li.properties?.find((p) => p.name === "_skinscan_id")?.value;
    if (!scanId || !li.product_id) return [];
    const valueMinor = Math.round(Number(li.price ?? 0) * 100) * (li.quantity ?? 1);
    return [{ scanId, productId: `gid://shopify/Product/${li.product_id}`, valueMinor }];
  });
  return {
    orderId: order.admin_graphql_api_id ?? String(order.id),
    currency: order.currency ?? "INR",
    lines,
  };
}

/** Strip Shopify's app-proxy signature params before forwarding the query string. */
export function forwardQuery(search: URLSearchParams): string {
  const out = new URLSearchParams(search);
  for (const k of ["shop", "logged_in_customer_id", "path_prefix", "timestamp", "signature"])
    out.delete(k);
  const s = out.toString();
  return s ? `?${s}` : "";
}
