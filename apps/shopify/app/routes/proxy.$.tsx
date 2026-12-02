import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { forwardToCore } from "../core.server";
import { forwardQuery } from "../lib/mapping";
import { authenticate } from "../shopify.server";

/**
 * App proxy: https://{shop}/apps/skinscan/api/v1/* → here (/proxy/api/v1/*) → core /api/v1/*.
 * The signature check proves the request came through Shopify for this shop; the browser never
 * holds a credential and calls are same-origin with the store (no CORS).
 */
const ALLOWED =
  /^api\/v1\/(consents|scans(\/[a-f0-9]{24}(\/(recommendations|events\/conversion))?)?)$/;

async function forward(request: Request, splat: string | undefined) {
  await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const path = (splat ?? "").replace(/^\/+/, "");
  if (!shop || !ALLOWED.test(path))
    return Response.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  const res = await forwardToCore(
    shop,
    `${path.slice("api/v1/".length)}${forwardQuery(url.searchParams)}`,
    {
      method: request.method,
      headers: request.headers,
      body: request.method === "GET" || request.method === "HEAD" ? null : request.body,
    },
  );
  return new Response(res.body, {
    status: res.status,
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}

export const loader = ({ request, params }: LoaderFunctionArgs) => forward(request, params["*"]);
export const action = ({ request, params }: ActionFunctionArgs) => forward(request, params["*"]);
