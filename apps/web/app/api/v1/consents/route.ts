import { ConsentInputSchema } from "@repo/core";
import { Consent, hitRateLimit } from "@repo/db";
import {
  authenticate,
  clientIp,
  corsHeaders,
  errorResponse,
  fromOwnOrigin,
  hashIp,
  HttpError,
  json,
  preflight,
  verifyTurnstile,
} from "@/lib/http";

export const OPTIONS = preflight;

/** Record consent (no photo). Returns the consent id the scan request must reference. */
export async function POST(request: Request) {
  let cors: Record<string, string> = {};
  try {
    const auth = await authenticate(request);
    cors = corsHeaders(request, auth);
    const body = ConsentInputSchema.safeParse(await request.json().catch(() => null));
    if (!body.success)
      throw new HttpError(
        400,
        "invalid_request",
        "Please confirm you are 18 or older and accept the notice.",
      );

    // Bot protection on the hosted page (/s/[slug]) when Turnstile is configured.
    if (process.env.TURNSTILE_SECRET_KEY && auth.kind === "PUBLISHABLE" && fromOwnOrigin(request)) {
      if (!(await verifyTurnstile(request.headers.get("x-turnstile-token"), clientIp(request)))) {
        throw new HttpError(
          403,
          "bot_check_failed",
          "Please complete the verification and try again.",
        );
      }
    }
    const ipHash = hashIp(clientIp(request));
    const rl = await hitRateLimit(`consent:${ipHash}`, 30, 3600);
    if (!rl.allowed)
      throw new HttpError(429, "rate_limited", "Too many requests. Please try again later.");

    const consent = await Consent.create({ brandId: auth.brand._id, ...body.data, ipHash });
    return json({ consentId: String(consent._id) }, { status: 201 }, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
