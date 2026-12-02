/**
 * Server-to-server client for the core API (apps/web). All AI and recommendation logic lives
 * there; this app only handles Shopify concerns. Never import from client code.
 */

import type { CatalogProductInput, ProductEnrichment } from "@repo/core";

const base = () => (process.env.CORE_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");

export function internalHeaders(
  shop: string,
  scope: "admin" | "storefront",
): Record<string, string> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) throw new Error("INTERNAL_API_SECRET is not set");
  return {
    "x-internal-secret": secret,
    "x-shop-domain": shop.toLowerCase(),
    "x-internal-scope": scope,
  };
}

async function call<T>(
  shop: string,
  path: string,
  init: RequestInit & { scope?: "admin" | "storefront" } = {},
): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: {
      ...internalHeaders(shop, init.scope ?? "admin"),
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message: string } };
  if (!res.ok) throw new Error(`core ${path} ${res.status}: ${body.error?.message ?? "error"}`);
  return body;
}

export const installShop = (p: {
  shop: string;
  name: string;
  currency?: string;
  market?: string;
}) =>
  call<{ brandId: string; slug: string }>(p.shop, "/api/internal/shopify/install", {
    method: "POST",
    body: JSON.stringify(p),
  });

export const uninstallShop = (shop: string) =>
  call(shop, "/api/internal/shopify/uninstall", { method: "POST" });

export const redactShop = (shop: string) =>
  call(shop, "/api/internal/shopify/shop-redact", { method: "POST" });

export interface ShopStatus {
  brand: {
    id: string;
    name: string;
    slug: string;
    plan: string;
    scanQuota: number;
    market: string;
  };
  products: number;
  tagged: number;
  edited: number;
  scans: number;
  scansThisMonth: number;
  catalogVersion: number;
  hostedUrl: string;
}
export const shopStatus = (shop: string) => call<ShopStatus>(shop, "/api/internal/shopify/status");

export async function pushProducts(shop: string, products: CatalogProductInput[]) {
  const totals = { created: 0, updated: 0, unchanged: 0, toEnrich: 0 };
  for (let i = 0; i < products.length; i += 500) {
    const r = await call<typeof totals>(shop, "/api/v1/catalog/products", {
      method: "PUT",
      body: JSON.stringify({ products: products.slice(i, i + 500) }),
    });
    totals.created += r.created;
    totals.updated += r.updated;
    totals.unchanged += r.unchanged;
    totals.toEnrich += r.toEnrich;
  }
  return totals;
}

export const deleteProduct = (shop: string, externalId: string) =>
  call(shop, `/api/v1/catalog/products/${encodeURIComponent(externalId)}`, {
    method: "DELETE",
  }).catch((e: Error) => {
    if (!/ 404:/.test(e.message)) throw e;
  });

export interface CoreProduct {
  _id: string;
  externalId: string;
  title: string;
  imageUrl?: string;
  inStock: boolean;
  aiTags?: {
    step: string;
    actives: { ingredient?: string; name?: string; percent?: number }[];
    targetsConcerns: string[];
    skinTypes: string[];
    timeOfDay: string;
    strength: string;
    contraindications: string[];
    source: "AI" | "EDITED";
  };
}
export const listProducts = (shop: string, page = 1, limit = 50) =>
  call<{ products: CoreProduct[]; total: number; page: number; limit: number }>(
    shop,
    `/api/v1/catalog/products?page=${page}&limit=${limit}`,
  );

export const getProduct = (shop: string, externalId: string) =>
  call<{ product: CoreProduct & { description?: string; productType?: string } }>(
    shop,
    `/api/v1/catalog/products/${encodeURIComponent(externalId)}`,
  );

export async function listActiveShops(): Promise<string[]> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) throw new Error("INTERNAL_API_SECRET is not set");
  const res = await fetch(`${base()}/api/internal/shopify/shops`, {
    headers: { "x-internal-secret": secret },
  });
  if (!res.ok) throw new Error(`core shops ${res.status}`);
  return ((await res.json()) as { shops: string[] }).shops;
}

export const setShopPlan = (shop: string, plan: string) =>
  call(shop, "/api/internal/shopify/plan", { method: "POST", body: JSON.stringify({ plan }) });

export interface ShopUsage {
  period: string;
  plan: string;
  scans: number;
  quota: number;
  overage: number;
  reportedOverage: number;
  overageUsd: number;
}
export const shopUsage = (shop: string) => call<ShopUsage>(shop, "/api/internal/shopify/usage");
export const markUsageReported = (shop: string, period: string, reportedOverage: number) =>
  call(shop, "/api/internal/shopify/usage", {
    method: "POST",
    body: JSON.stringify({ period, reportedOverage }),
  });

export const saveTags = (shop: string, externalId: string, tags: ProductEnrichment) =>
  call(shop, `/api/v1/catalog/products/${encodeURIComponent(externalId)}/tags`, {
    method: "PATCH",
    body: JSON.stringify(tags),
  });

export const recordOrder = (
  shop: string,
  order: {
    orderId: string;
    currency: string;
    lines: { scanId: string; productId: string; valueMinor: number }[];
  },
) => call(shop, "/api/internal/shopify/orders", { method: "POST", body: JSON.stringify(order) });

/** Forward a storefront request (app proxy) to the core API with storefront scope. */
export function forwardToCore(
  shop: string,
  path: string,
  init: { method: string; headers: Headers; body?: BodyInit | null },
) {
  const headers = new Headers();
  for (const name of ["content-type", "x-anon-id", "accept"]) {
    const v = init.headers.get(name);
    if (v) headers.set(name, v);
  }
  for (const [k, v] of Object.entries(internalHeaders(shop, "storefront"))) headers.set(k, v);
  return fetch(`${base()}/api/v1/${path}`, {
    method: init.method,
    headers,
    body: init.body,
    duplex: "half",
  } as RequestInit);
}
