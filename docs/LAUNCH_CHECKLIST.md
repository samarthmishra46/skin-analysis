# Launch checklist

Status legend: ✅ done in code · ⏳ needs you (account, key, content or decision) · 🔍 verify before launch

## 1. Accounts, keys and environment (⏳)

| Item                                                                | Where                                                    | Notes                                                                                                                                                                     |
| ------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                                 | `.env` / Vercel env                                      | Until set, scans return **demo (mock) results**. Confirm Anthropic data-retention terms and usage-policy requirements for a consumer-facing, health-adjacent app.         |
| MongoDB Atlas cluster                                               | `MONGODB_URI`                                            | `mongodb+srv://…` (TLS). Run `pnpm db:sync-indexes` on deploy (also creates the `knowledge_vector` search index on Atlas).                                                |
| `AUTH_SECRET`, `INTERNAL_API_SECRET`, `CRON_SECRET`, `IP_HASH_SALT` | both apps                                                | Long random values; `INTERNAL_API_SECRET` identical in web + Shopify app.                                                                                                 |
| Object storage (R2/S3)                                              | `S3_*`, `IMAGE_RETENTION_TTL_DAYS`                       | Only for shoppers who opt in to keeping photos. Also add a bucket lifecycle rule deleting `scans/` objects after the TTL.                                                 |
| Razorpay                                                            | `RAZORPAY_*`                                             | Create plans for starter/growth/scale, set their ids; webhook → `/api/billing/razorpay`.                                                                                  |
| Shopify Partner app + dev store                                     | `shopify app config link`                                | Then `pnpm --filter @repo/shopify shopify:dev`, install on the dev store, add the block, scan, add routine to cart. Set `SHOPIFY_BILLING_TEST=false` only for production. |
| Cloudflare Turnstile                                                | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Protects the hosted page.                                                                                                                                                 |
| Sentry                                                              | `SENTRY_DSN`                                             | Errors from API routes, scan failures and `onRequestError`.                                                                                                               |
| Voyage AI (optional)                                                | `VOYAGE_API_KEY`                                         | Semantic KB search; keyword search works without it.                                                                                                                      |
| Pricing                                                             | `packages/core/src/plans.ts`                             | Prices are placeholders.                                                                                                                                                  |

## 2. Accuracy and clinical content (⏳ — budget real time here)

- [ ] Collect 50–100 consented, labelled photos (Fitzpatrick III–VI, varied lighting, with/without makeup, two photos of the same face for a subset) → `packages/ai/evals/dataset` (see its README).
- [ ] Baseline: `pnpm --filter @repo/ai eval` with the real key; record precision/recall per concern, zone accuracy, consistency, per-Fitzpatrick F1.
- [ ] Dermatologist fills and publishes knowledge-base entries in `/dashboard/knowledge` (drafts already exist for all 37 concerns).
- [ ] Re-run with `--kb` (snapshot from `pnpm --filter @repo/db kb:export`) and `eval:compare` — publish the KB only if accuracy is equal or better.
- [ ] Tune `ANALYSIS_EFFORT` (low/medium/high) for latency vs accuracy; target < 30 s end to end.

## 3. Legal and privacy (⏳ lawyer review)

- [ ] Review `/privacy` and `/terms` (drafts, India DPDP Act 2023): operator details, grievance officer, sub-processors, retention periods, cross-border transfer.
- [ ] Review the in-widget consent copy (`packages/widget/src/copy.ts`, `NOTICE_VERSION`); bump the version on any change.
- [ ] Data processing agreement template for brands (brand = data fiduciary, you = processor).
- ✅ Photos deleted after analysis by default; opt-in retention with TTL; face landmarks stored only on opt-in.
- ✅ 18+ gate, consent record with hashed IP, delete-by-scan-id (`DELETE /api/v1/scans/:id`, "Delete my scan").
- ✅ Shopify GDPR webhooks (customers/data_request, customers/redact, shop/redact).

## 4. Shopify App Store

- ✅ OAuth, mandatory privacy webhooks, app proxy with signature verification, billing API, theme app extension (app block + app embed).
- ✅ Widget script loads only when the block is visible or the launcher is tapped; MediaPipe loads only when the scanner opens.
- [ ] 🔍 Run Lighthouse on a theme with the block installed (performance impact).
- [ ] ⏳ App listing: name, icon, screenshots, demo video, privacy policy URL, data-handling answers ("photos processed transiently, deleted after analysis").
- [ ] ⏳ Test on a development store end to end, including uninstall → reinstall and plan changes.

## 5. Devices (⏳ needs real phones)

- [ ] iOS Safari (front camera, permissions prompt, upload fallback).
- [ ] Android Chrome on a low-end device (CPU fallback for MediaPipe, frame rate of the quality gate).
- [ ] `prefers-reduced-motion` and screen-reader pass on the widget.

## 6. Infrastructure

- ✅ Web: Vercel (`apps/web/vercel.json` schedules `/api/cron/purge-images` at 03:00 and `/api/cron/enrich` at 03:30 UTC, both daily because Hobby allows crons at most once a day and fires them anywhere within the hour; Vercel sends `CRON_SECRET`. On Pro, set enrich back to `*/15 * * * *`). Build runs `sync-mediapipe` (self-hosted assets) then `next build`.
- [ ] ⏳ Shopify app host (Fly.io / Render / Vercel): build `pnpm install && pnpm --filter @repo/shopify build`, start `pnpm --filter @repo/shopify start`; env from `.env.example`. Schedule `/cron/reconcile` (nightly) and `/cron/usage` (hourly) with `Authorization: Bearer $CRON_SECRET`.
- [ ] ⏳ CDN/custom domain for `widget.js` (`https://cdn.yourdomain/widget.js`) if you don't want to serve it from the app domain.
- ✅ Load test: 50 concurrent shoppers completed 50/50 against a production build (mock analysis) — re-run with the real model to size rate limits and Anthropic tier: `pnpm --filter @repo/web load-test <url> 50`.

## 7. Security

- ✅ Rate limits: scans (per IP + per shopper), consents, recommendations, conversions, SSE, catalog writes, login/signup.
- ✅ Proxy IP headers trusted only on Vercel or with `TRUST_PROXY=1`.
- ✅ Security headers; dashboard/auth pages not frameable; API keys and passwords hashed; secret keys shown once.
- ✅ Prompt-injection posture: image/product text treated as data; all model output schema-validated and sanitised (prescription actives removed, red flags enforced).
- [ ] 🔍 Rotate every secret that was ever in a local `.env` before production.
