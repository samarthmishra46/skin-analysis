import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { PLANS, type Plan } from "@repo/core";
import { MongoDBSessionStorage } from "@shopify/shopify-app-session-storage-mongodb";
import { installShop } from "./core.server";
import { startBulkSync } from "./catalog-sync.server";

function sessionStorage() {
  const uri = process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/skin_analysis";
  const url = new URL(uri);
  const dbName = url.pathname.replace(/^\//, "") || "skin_analysis";
  // Sessions live in the same database as the core app, collection "shopify_sessions".
  // TLS is required for remote databases (Atlas uses mongodb+srv://); plain connections are
  // allowed only to a database on this machine.
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return new MongoDBSessionStorage(url, dbName, {
    sessionCollectionName: "shopify_sessions",
    ...(local ? { allowInsecureConnection: true } : {}),
  });
}

/** Shopify Billing plans from the shared plan table (recurring fee + metered overage). */
function billingPlan(p: Plan) {
  const cap = Math.max(1, Math.round(p.overageUsd * p.scanQuota * (p.overageCapFactor - 1)));
  return {
    lineItems: [
      { amount: p.priceUsd, currencyCode: "USD", interval: BillingInterval.Every30Days as const },
      {
        amount: cap,
        currencyCode: "USD",
        interval: BillingInterval.Usage as const,
        terms: `${p.scanQuota.toLocaleString("en-US")} scans included; then $${p.overageUsd} per scan, up to $${cap}/month.`,
      },
    ],
  };
}
export const BILLING_PLANS = {
  Starter: PLANS.starter,
  Growth: PLANS.growth,
  Scale: PLANS.scale,
} as const;
export type BillingPlanName = keyof typeof BILLING_PLANS;
export const billingIsTest = () => process.env.SHOPIFY_BILLING_TEST !== "false";

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.October26,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: sessionStorage(),
  distribution: AppDistribution.AppStore,
  future: { expiringOfflineAccessTokens: true },
  billing: {
    Starter: billingPlan(PLANS.starter),
    Growth: billingPlan(PLANS.growth),
    Scale: billingPlan(PLANS.scale),
  },
  hooks: {
    /** Install / re-auth: register the brand in the core API, then start the initial product sync. */
    afterAuth: async ({ session, admin }) => {
      const res = await admin.graphql(`#graphql
        query ShopInfo { shop { name currencyCode billingAddress { countryCodeV2 } } }`);
      const { data } = (await res.json()) as {
        data?: {
          shop: { name: string; currencyCode: string; billingAddress?: { countryCodeV2?: string } };
        };
      };
      await installShop({
        shop: session.shop,
        name: data?.shop.name ?? session.shop,
        currency: data?.shop.currencyCode,
        market: data?.shop.billingAddress?.countryCodeV2,
      });
      await startBulkSync(admin).catch((err) =>
        console.error(`[sync ${session.shop}] bulk start failed`, err),
      );
    },
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.October26;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStore = shopify.sessionStorage;
