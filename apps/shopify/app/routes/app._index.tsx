import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { startBulkSync, syncAllPaginated } from "../catalog-sync.server";
import { installShop, shopStatus } from "../core.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  let status;
  try {
    status = await shopStatus(session.shop);
  } catch {
    // Brand missing (e.g. core DB reset): re-register and show an empty state.
    await installShop({ shop: session.shop, name: session.shop });
    status = await shopStatus(session.shop);
  }
  const apiKey = process.env.SHOPIFY_API_KEY ?? "";
  const editor = `https://${session.shop}/admin/themes/current/editor`;
  return {
    shop: session.shop,
    status,
    links: {
      addBlock: `${editor}?template=index&addAppBlockId=${apiKey}/skin-scan&target=newAppsSection`,
      enableEmbed: `${editor}?context=apps&activateAppId=${apiKey}/floating-launcher`,
    },
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  if (form.get("intent") === "sync") {
    const { products } = await shopStatus(session.shop);
    if (products > 500) return { started: await startBulkSync(admin), mode: "bulk" as const };
    return { ...(await syncAllPaginated(admin, session.shop)), mode: "direct" as const };
  }
  return null;
};

export default function Index() {
  const { status, links } = useLoaderData<typeof loader>();
  const sync = useFetcher<typeof action>();
  const syncing = sync.state !== "idle";
  const pct = status.products ? Math.round((status.tagged / status.products) * 100) : 0;
  const result = sync.data;

  return (
    <s-page heading="AI Skin Analysis">
      <s-button slot="primary-action" href={links.addBlock} target="_top">
        Add to theme
      </s-button>

      {status.products === 0 && (
        <s-banner tone="info" heading="Syncing your products">
          We&apos;re importing your catalog. Large catalogs can take a few minutes; refresh this
          page to see progress.
        </s-banner>
      )}

      <s-section heading="1. Products">
        <s-paragraph>
          {status.products} products synced · {status.tagged} tagged by AI ({pct}%) ·{" "}
          {status.edited} edited by you
        </s-paragraph>
        <s-stack direction="inline" gap="base">
          <sync.Form method="post">
            <input type="hidden" name="intent" value="sync" />
            <s-button type="submit" {...(syncing ? { loading: true } : {})}>
              Sync products now
            </s-button>
          </sync.Form>
          <s-button variant="secondary" href="/app/products">
            Review AI product tags
          </s-button>
        </s-stack>
        {result && "products" in result && (
          <s-paragraph>
            Synced {result.products} products ({result.created} new, {result.updated} updated).
          </s-paragraph>
        )}
        {result && "started" in result && (
          <s-paragraph>Bulk sync started; it finishes in the background.</s-paragraph>
        )}
      </s-section>

      <s-section heading="2. Add the scanner to your store">
        <s-paragraph>
          Drag the <strong>AI Skin Analyzer</strong> block onto any page (home, product page or a
          dedicated skin quiz page), or turn on the floating button for every page.
        </s-paragraph>
        <s-stack direction="inline" gap="base">
          <s-button href={links.addBlock} target="_top">
            Add block in theme editor
          </s-button>
          <s-button variant="secondary" href={links.enableEmbed} target="_top">
            Enable floating button
          </s-button>
          <s-button variant="tertiary" href={status.hostedUrl} target="_blank">
            Preview scanner
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading="3. Usage">
        <s-paragraph>
          Plan: {status.brand.plan} · {status.scansThisMonth} / {status.brand.scanQuota} scans this
          month · {status.scans} total
        </s-paragraph>
      </s-section>

      <s-section slot="aside" heading="How it works">
        <s-unordered-list>
          <s-list-item>Shoppers take a selfie; the AI maps visible skin concerns.</s-list-item>
          <s-list-item>They get a routine built only from your products.</s-list-item>
          <s-list-item>
            Cosmetic analysis, not a medical diagnosis. Photos are deleted after analysis.
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
