/**
 * Product sync: initial bulk operation on install (finished via bulk_operations/finish webhook),
 * single-product refresh on product/inventory webhooks, and nightly reconciliation.
 */

import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { pushProducts, deleteProduct } from "./core.server";
import {
  BULK_PRODUCTS_QUERY,
  PRODUCT_QUERY,
  productsFromBulkJsonl,
  toCatalogInput,
  type ShopifyProductNode,
} from "./lib/mapping";

type Admin = AdminApiContext;

async function gql<T>(
  admin: Admin,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const res = await admin.graphql(query, variables ? { variables } : undefined);
  const body = (await res.json()) as { data?: T; errors?: unknown };
  if (!body.data)
    throw new Error(`GraphQL error: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
  return body.data;
}

async function shopCurrency(admin: Admin): Promise<string> {
  const d = await gql<{ shop: { currencyCode: string } }>(
    admin,
    `#graphql
    query { shop { currencyCode } }`,
  );
  return d.shop.currencyCode;
}

export async function startBulkSync(admin: Admin): Promise<string | null> {
  const d = await gql<{
    bulkOperationRunQuery: {
      bulkOperation: { id: string } | null;
      userErrors: { message: string }[];
    };
  }>(
    admin,
    `#graphql
    mutation StartSync($query: String!) {
      bulkOperationRunQuery(query: $query) { bulkOperation { id status } userErrors { field message } }
    }`,
    { query: BULK_PRODUCTS_QUERY },
  );
  const errs = d.bulkOperationRunQuery.userErrors;
  if (errs.length) throw new Error(errs.map((e) => e.message).join("; "));
  return d.bulkOperationRunQuery.bulkOperation?.id ?? null;
}

/** Called from the bulk_operations/finish webhook: download the JSONL and push it to the core API. */
export async function finishBulkSync(admin: Admin, shop: string, operationId: string) {
  const d = await gql<{
    node: { status: string; url: string | null; errorCode: string | null } | null;
  }>(
    admin,
    `#graphql
    query BulkResult($id: ID!) { node(id: $id) { ... on BulkOperation { status url errorCode } } }`,
    { id: operationId },
  );
  if (!d.node || d.node.status !== "COMPLETED")
    throw new Error(`bulk op ${operationId}: ${d.node?.status} ${d.node?.errorCode ?? ""}`);
  if (!d.node.url) return { products: 0 }; // empty store
  const jsonl = await (await fetch(d.node.url)).text();
  const currency = await shopCurrency(admin);
  const inputs = productsFromBulkJsonl(jsonl)
    .map((p) => toCatalogInput(p, shop, currency))
    .filter((p) => p !== null);
  const totals = await pushProducts(shop, inputs);
  console.info(`[sync ${shop}] bulk sync pushed ${inputs.length} products`, totals);
  return { products: inputs.length, ...totals };
}

/** Refresh one product (webhooks). Deleted/archived products are removed from the core catalog. */
export async function syncProductById(admin: Admin, shop: string, productGid: string) {
  const d = await gql<{ product: ShopifyProductNode | null }>(admin, PRODUCT_QUERY, {
    id: productGid,
  });
  if (!d.product) return deleteProduct(shop, productGid);
  const input = toCatalogInput(d.product, shop, await shopCurrency(admin));
  if (input) await pushProducts(shop, [input]);
}

/** Small stores / manual "Sync now": paginated query instead of a bulk operation. */
export async function syncAllPaginated(admin: Admin, shop: string, maxPages = 20) {
  const currency = await shopCurrency(admin);
  const inputs = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const d: {
      products: {
        nodes: ShopifyProductNode[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await gql(
      admin,
      `#graphql
      query SyncPage($cursor: String) {
        products(first: 50, after: $cursor, query: "status:active") {
          nodes {
            id title description productType handle onlineStoreUrl tags status
            ingredients: metafield(namespace: "custom", key: "ingredients") { value }
            media(first: 1) { nodes { preview { image { url } } } }
            variants(first: 100) { nodes { id title sku price availableForSale } }
          }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { cursor },
    );
    for (const p of d.products.nodes) {
      const input = toCatalogInput(p, shop, currency);
      if (input) inputs.push(input);
    }
    if (!d.products.pageInfo.hasNextPage) break;
    cursor = d.products.pageInfo.endCursor;
  }
  return { products: inputs.length, ...(await pushProducts(shop, inputs)) };
}
