import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { listProducts } from "../core.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const page = Math.max(1, Number(new URL(request.url).searchParams.get("page") ?? 1));
  return listProducts(session.shop, page, 50);
};

export default function ProductTags() {
  const { products, total, page, limit } = useLoaderData<typeof loader>();
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <s-page heading="Product tags" back-action="/app">
      <s-section>
        <s-paragraph>
          The AI reads each product&apos;s description and ingredients to decide which concerns it
          helps. Marketing copy can mislead it, so check the important products and fix anything
          that looks wrong. Your edits are never overwritten.
        </s-paragraph>
      </s-section>
      <s-section padding="none">
        <s-table>
          <s-table-header-row>
            <s-table-header>Product</s-table-header>
            <s-table-header>Step</s-table-header>
            <s-table-header>Helps with</s-table-header>
            <s-table-header>Strength</s-table-header>
            <s-table-header>Source</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {products.map((p) => (
              <s-table-row key={p._id}>
                <s-table-cell>
                  <s-link href={`/app/products/${encodeURIComponent(p.externalId)}`}>
                    {p.title}
                  </s-link>
                  {!p.inStock && <s-badge tone="warning">Out of stock</s-badge>}
                </s-table-cell>
                <s-table-cell>{p.aiTags?.step ?? "—"}</s-table-cell>
                <s-table-cell>
                  {p.aiTags?.targetsConcerns.slice(0, 4).join(", ").replaceAll("_", " ") ||
                    "Not tagged yet"}
                </s-table-cell>
                <s-table-cell>{p.aiTags?.strength ?? "—"}</s-table-cell>
                <s-table-cell>
                  {p.aiTags ? (
                    <s-badge tone={p.aiTags.source === "EDITED" ? "success" : "info"}>
                      {p.aiTags.source === "EDITED" ? "Edited" : "AI"}
                    </s-badge>
                  ) : (
                    "—"
                  )}
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </s-section>
      <s-stack direction="inline" gap="base">
        {page > 1 && <s-button href={`/app/products?page=${page - 1}`}>Previous</s-button>}
        <s-text>
          Page {page} of {pages} · {total} products
        </s-text>
        {page < pages && <s-button href={`/app/products?page=${page + 1}`}>Next</s-button>}
      </s-stack>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
