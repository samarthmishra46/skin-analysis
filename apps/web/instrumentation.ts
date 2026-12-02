import type { Instrumentation } from "next";

export async function register() {}

/** Unhandled errors in route handlers, server components and server actions. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./lib/observability");
  await reportError(err, {
    tags: { routePath: context.routePath, routeType: context.routeType, method: request.method },
    extra: { path: request.path },
  });
};
