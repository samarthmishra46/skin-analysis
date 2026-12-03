# AI Skin Analysis Platform

White-label, **cosmetic (non-diagnostic)** AI skin analysis for skincare brands: selfie →
face-mesh scan → annotated concerns → ranked routine from the brand's own catalog. Delivered as
a Shopify app, a JS embed and a REST API. The full plan is in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

**Work phase by phase.** At the end of each phase: `pnpm check` (typecheck + lint + test), update
this file (status, decisions, commands), and **stop for review**.

## Status

| Phase | Scope                                                       | State                                     |
| ----- | ----------------------------------------------------------- | ----------------------------------------- |
| 0     | Monorepo, tooling, MongoDB + Mongoose, `@repo/core`         | ✅ done                                   |
| 1     | `@repo/ai` analysis pipeline, scan API + SSE, eval skeleton | ✅ done (real-key run pending)            |
| 2     | `<skin-scan>` widget (`packages/widget`)                    | ✅ done (real-device test pending)        |
| 3     | Catalog enrichment + recommendations                        | ✅ done                                   |
| 4     | Shopify app (`apps/shopify`)                                | ✅ done (dev-store install pending)       |
| 5     | Dashboard, billing, analytics                               | ✅ done (payment-provider keys pending)   |
| 6     | Knowledge base (Atlas Vector Search)                        | ✅ done (clinical content + eval pending) |
| 7     | Hardening & launch                                          | ✅ done (see docs/LAUNCH_CHECKLIST.md)    |
| R     | Results carousel, per-category overlays, PDF report         | ✅ done (3 live xAI scans run)            |
| S     | Scan speed: low effort, time budget, streamed progress      | ✅ done (~30–40 s, was 55–105 s)          |
| T     | 5 more face features (tabs), brand renamed Damyni           | ✅ done                                   |

## Layout

```
apps/web        Next.js 16 (App Router): core API, dashboard, hosted scan page, marketing
packages/core   Concern taxonomy, face zones, ingredients, parameters, geometry, Zod schemas
packages/db     Mongoose models, connection, MongoDB rate limiter, API keys, seed
packages/ai     Claude client, versioned prompts, analysis + enrichment + ranking, mock mode, evals/
apps/shopify    Shopify app (React Router template): OAuth, sync, webhooks, app proxy, theme extension
packages/widget <skin-scan> Web Component (Vite → single IIFE widget.js, copied to apps/web/public/widget/)
```

Internal packages are consumed as TypeScript source (`exports` → `src/index.ts`); `apps/web`
lists them in `transpilePackages`. Package scope is `@repo/*`.

## Commands

```bash
pnpm install
cp .env.example .env          # single .env at the repo root; next.config.ts and db scripts load it
pnpm db:sync-indexes          # create/update MongoDB indexes (dev auto-creates them too; run on every deploy)
pnpm db:seed                  # demo brand (slug "demo") + publishable/secret keys for localhost
pnpm dev                      # http://localhost:3000, health: /api/health, test page: /dev/scan
pnpm --filter @repo/web smoke # end-to-end API check against the running dev server (mock mode ok)
pnpm --filter @repo/web e2e   # headless Chrome walkthrough of /s/demo (screenshots in apps/web/e2e/screenshots)
                              # FACE_IMAGE=/path/selfie.jpg uses a real photo (run against a mock-mode server)
pnpm --filter @repo/web e2e:dashboard   # dashboard walkthrough with the seeded demo login
pnpm --filter @repo/widget build   # rebuild widget.js (pnpm dev runs it in watch mode)
pnpm --filter @repo/ai eval -- --self-test   # eval harness check; drop --self-test for the real dataset
pnpm --filter @repo/ai eval:speed -- --image a.jpg --setup grok-4.7:medium --setup grok-4.7:low
                              # live latency/cost/agreement benchmark (a.meta.json = widget upload meta)
pnpm check                    # typecheck + lint + test (all packages, via turbo)
pnpm build
pnpm format                   # prettier
pnpm --filter @repo/core test # one package
```

## Toolchain versions (pinned on purpose)

- Node 22, **pnpm 12** (`packageManager` field). Dependency build scripts must be allow-listed
  under `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds <pkg>`).
- **TypeScript 6.0**, not 7: typescript-eslint 8.x supports `<6.1`. TS 6 defaults `types` to
  `[]`, so each tsconfig lists `"types": ["node"]`.
- **ESLint 9**, not 10: eslint-config-next's plugins (react, import, jsx-a11y) don't declare
  ESLint 10 support yet. Root `eslint.config.mjs` covers `packages/*`; `apps/web` has its own
  config (Next rules).
- **No Docker.** The only service is MongoDB: local `mongod` (8.0 on the dev machine) or an
  Atlas connection string in `MONGODB_URI`. Redis was dropped; rate limits and job state live in
  MongoDB (TTL indexes).
- **Mongoose 9.** Models use `defineModel()` so Next.js hot reload doesn't recompile them;
  types come from `InferSchemaType`. Don't rename timestamp fields (e.g. `createdAt: "at"`):
  it breaks `InferSchemaType` (index-signature typing bug). `mongoose`/`mongodb` are in
  `serverExternalPackages`; use them only from Node-runtime routes, never Edge.
- db tests use `mongodb-memory-server` (throwaway instance, never `MONGODB_URI`); vitest points
  it at `/usr/bin/mongod` when present, otherwise it downloads a binary on first run.
- Next 16.4, React 19.3, Tailwind 4 (CSS `@theme`, no tailwind.config), Zod 4 (`z.toJSONSchema`),
  Vitest 4.

## Domain conventions (`@repo/core`)

- **Left/right = the subject's anatomical side.** In an unmirrored photo, `left_*` zones appear
  on the image's right. Front-camera previews are usually mirrored; un-mirror before sending
  landmarks/images, or be explicit about it.
- **Score directions:** parameter scores (bars) 0–100 **higher = better**; concern scores 0–100
  **higher = more severe**; `profile.overallScore` higher = better.
- Zones are polygons of MediaPipe Face Landmarker indices (478 landmarks; zones use only 0–467).
  Left polygons are exact mirrors of right ones. `test/zones.test.ts` validates every polygon
  (simple, symmetric, correct side, label point inside) against MediaPipe's canonical face model
  (`test/fixtures/canonical_face_model.obj`, Apache-2.0). Edit zones → keep those tests green.
- `perioral` and `full_face` have holes (lips, eyes) — fill with the even-odd rule.
- Marker placement: `resolveMarkerPoint()` uses the model's point only if it falls inside a named
  zone, else the zone's `labelPoint()` (always inside, even for crescent zones like under-eye).
- Medical safety: condition-like concerns have `possible: true` (UI says "Possible …"); red-flag
  concerns (`alwaysRedFlag`) have no ingredients and route to "consult a dermatologist".
  Consumer copy never names a definite disease (tested).
- Ingredients are a closed enum of cosmetic/OTC actives. `PROHIBITED_ACTIVES` +
  `findProhibitedActives()` reject prescription-only actives in free text. `prescriptionIn`
  marks market-specific restrictions (adapalene is prescription-only in India; `Brand.market`
  defaults to `IN`).
- Schema deviation from the plan sketch: points are `{x, y}` objects (not `[x, y]` tuples),
  optional fields are `nullable` rather than omitted, and findings carry `redFlagReason`.
  This keeps the schema inside what structured outputs support.

## Data & privacy decisions (`@repo/db`)

- Images are not stored by default: `Scan.imageHash` (SHA-256) is used for dedupe/24h cache;
  `imageKey`/`imageExpiresAt` only when the shopper opted in.
- Documents, not joins: Product embeds `variants[]` and `aiTags` (the plan's ProductTags).
- Money is integer minor units (`priceMinor`, `valueMinor`: paise/cents), never floats.
- `hitRateLimit(key, limit, windowSeconds)`: fixed window, one atomic upsert; expired windows
  are deleted by the TTL index on `RateLimit.expiresAt`.
- Consent stores a salted IP hash, never the raw IP. API keys are stored as SHA-256 + display
  prefix.
- Embeddings are `number[]` (`select: false`) on Product and KnowledgeDoc, for Atlas Vector
  Search in Phase 6 (needs Atlas, not local mongod). Plan on 1024 dims (Voyage AI `voyage-3.5`;
  Anthropic has no embeddings endpoint).
- `Scan` records `model`, `promptVersion`, `kbVersion`, tokens, `costUsd` and `latencyMs`.
- `ConversionEvent` has a unique partial index on `(type, externalId)` so order webhooks are
  idempotent while add-to-cart events (no externalId) aren't deduped.

## Scan API (Phase 1)

- `POST /api/v1/consents` → `{consentId}`; `POST /api/v1/scans` (multipart `image` + `meta` JSON)
  → 202 `{scan}`; `GET /api/v1/scans/:id`; `GET /api/v1/scans/:id/events` (SSE: `progress`,
  `result`, `failed`, `timeout`); `DELETE /api/v1/scans/:id`.
- Auth: publishable key in `x-skinscan-key` (or `?key=` for EventSource), checked against the
  key's `allowedOrigins` (empty list = unrestricted); shoppers can only see their own scans
  (`anonId`). Secret keys (`sk_…`) are server-to-server and see all brand scans.
- Background work uses `after()` from `next/server`; the image lives only in that closure.
  Progress is written to the Scan document; SSE polls MongoDB (works across instances).
- Same image + brand within 24 h → a COMPLETED copy of the cached result (no model call, no
  quota). Quota is consumed atomically per month (`UsageRecord`), refunded if the image is rejected.
- Public scan JSON never contains model name, prompt version, cost or landmarks (`toPublicScan`).
- **Mock mode** turns on automatically when `ANTHROPIC_API_KEY` is a placeholder (or
  `AI_MOCK=1`): deterministic demo results, `scan.demo: true`, staged progress over
  `AI_MOCK_DELAY_MS`.
- Pipeline: `prepareImage` (auto-orient, ≤1280px, JPEG q85, strips EXIF, zone overlay drawn with
  sharp) → `client.beta.messages.stream` with `betaZodOutputFormat(SkinAnalysisSchema)`, cached
  static system prompt, `fallbacks: "default"` → progress parsed from streamed JSON → Zod
  validation (one retry) → `sanitizeAnalysis` (confidence floor, red flags, severity bands,
  market Rx rules, SPF, prohibited actives, disclaimer).

## Widget (Phase 2)

- Plain TS + Shadow DOM + Canvas 2D, no framework (~27 kB gzip). Imports only
  `@repo/core/taxonomy` (zod-free) and types. MediaPipe (`@mediapipe/tasks-vision` 1.2.3) is
  dynamically imported from jsDelivr only when the scanner opens; `assets-base` self-hosts it.
- Modes: direct (publishable key, SSE with polling fallback) or Shopify proxy (`shop` attribute,
  same-origin `/apps/skinscan/api/v1`, polling, `/cart/add.js` with `_skinscan_id`).
- Preview is mirrored, captured image is not (left/right stay anatomical). Quality gate in
  `quality.ts` (pure, tested): one face, 40–75% fill, centred, |yaw|,|pitch| ≤ 15° from the
  transformation matrix, luma 70–215, side shadow, Laplacian sharpness; must hold 700 ms.
- Results: see "Results screen" below (carousel + tabs + PDF); red-flag card first;
  `full_face` concerns are never drawn.
- React drops a `key` prop, so pages pass `publishable-key="pk_…"`. The app's own origin may
  always use a brand's publishable key (hosted page `/s/[slug]`).
- `dev-fake-face` (localhost only) uses the canonical mesh when no face is found, so any image
  can exercise the flow (used by the e2e test).

## Results screen (carousel, grades, PDF)

- Layout follows the brand's reference design: header (heading / subheading / Download PDF),
  dark card with a swipeable photo carousel (CSS scroll-snap + ‹ › arrows), Overview slide first
  with the score bar ("82 / 100 · combination · Wheatish"), then one slide per category; title +
  grade chip + word; horizontally scrolling graded tabs synced with the carousel; "Our
  Recommendation" panel (per tab); "Treat these issues" is a normal button (a pinned bar covered
  the score).
- Categories (`@repo/core` `categories.ts`): a category = a skin parameter. 13 core tabs always
  (Acne, Blackheads, Wrinkles, Fine Lines, Pigmentation, Skin Tone, Pores, Acne Scars, Dark
  Circles, Eye Bags, Oiliness, Redness, Texture); Hydration / Radiance / Firmness only when they
  have findings. Findings belong to their concern's `parameter`; `parameter: null` (spot worth
  checking) → Overview ring + derm card only.
- Dec 3 2026: 5 parameters added (`blackheads`, `eye_bags`, `fine_lines`, `skin_tone`, `scars`)
  by giving existing concerns their own tab: blackheads (was pores), under_eye_puffiness (was
  dark_circles), fine_lines + crepey_texture (were wrinkles/texture), uneven_skin_tone (was
  pigmentation), atrophic_acne_scars + scars (were texture). Prompt `analysis-2026-12-03.2`
  derives the categoryNotes list from `CORE_CATEGORY_IDS` and tells related parameters apart.
  Old scans have no scores for the new ids → score 100, grade from findings only. Live check:
  all 16 parameters + 13 notes returned; ~41 s / $0.035 (more output than with 8 tabs).
- Grade = worse of the parameter score band (A ≥75, B ≥50, C ≥25, D) and the worst finding
  (mild B, moderate C, severe D), so a slide with drawings is never "A". Words: A = None
  (Texture "Smooth"), B Mild, C Moderate, D Severe. Tone words from Fitzpatrick (I Fair … III
  Wheatish … VI Deep), override with `tone-labels`.
- Tips: `SkinAnalysis.categoryNotes` (model, ≤3 per category, sanitised: no prohibited / market-Rx
  actives, no condition names; red-flag categories get `RED_FLAG_TIP`), fallback to built-in
  `CATEGORIES[*].tips`. Old scans without `categoryNotes` still render. Overview = first tip of
  each graded category, worst first.
- Overlays (`widget/src/overlays.ts`, pure → `Shape[]` in image px; `draw.ts` renders SVG and
  canvas so the PDF matches): acne boxes, wrinkle outlines, pigmentation pins + zone labels,
  pore scatter (model points + deterministic in-zone fill, density by severity, seeded by scan
  id: illustrative density, not a pore count), dark-circle dashed ovals in a white frame,
  oiliness sheen, redness tint, dotted outlines for texture/hydration/radiance/firmness.
  Stroke/label sizes scale with image width (≈ display width), spacing with face width.
- `points` max is 24 (was 12) so spots can be marked individually. Prompt
  `analysis-2026-12-03.1` also asks for parameter/finding consistency (a parameter < 75 needs a
  finding).
- PDF (`pdf.ts` ~4 kB writer: A4, JPEG/DCTDecode, Helvetica WinAnsi, ₹ → "Rs."; `report.ts`
  layout): built in the browser because the photo isn't stored server-side. Page 1 overview +
  grade table + tips, 4 categories per page, routine page (recommendations fetched if needed).
  iOS uses the share sheet. The PDF waits at most 6 s for the routine (live ranking can take
  longer) and is built without it otherwise. Widget attributes: `subheading`, `pdf="off"`, `tone-labels`; event
  `skinscan:report-download`. Shopify block settings: subheading, show_pdf, tone_labels.
- Widget is ~39 kB gzip after this (was ~27 kB).

## Catalog & recommendations (Phase 3)

- Ingest: `PUT /api/v1/catalog/products` (≤500, secret key), `POST /api/v1/catalog/import` (CSV,
  Shopify export headers accepted), `DELETE /api/v1/catalog/products/:externalId`, `GET` list.
  `upsertCatalog` hashes enrichment fields; only new/changed products are re-tagged, brand-edited
  tags (`source: EDITED`) are never overwritten. Every change bumps `Brand.catalogVersion`.
- Enrichment: `enrichProduct` (enrich model, structured output) with `heuristicEnrichment`
  fallback (also mock mode). Runs via `after()`; `/api/cron/enrich` (Bearer `CRON_SECRET`) is the
  safety net.
- Ranking: `prefilter` (stock, market Rx, sensitivity, concern × severity + plan overlap + skin
  type, top 30 + basics) → model ranking (`rankModel`, default = the enrich model, `RANK_EFFORT`
  default low, hard budget `RANK_TIMEOUT_MS` default 40 s → deterministic ranker; override with
  `XAI_RANK_MODEL` / `ANTHROPIC_RANK_MODEL`. Live test on the same scan: grok-4.7 medium 90 s
  ≈ $0.06, grok-4.7 low 47 s $0.036, grok-4.3 low 27 s $0.012, identical picks) (structured output, fallback "default") →
  `validatePicks` (unknown ids dropped, one per step, max 2 serums AM/PM, ≤1 strong exfoliant,
  sunscreen rule, exactly 3 core, 5–8 total, backfill) → `RecommendationResult`. Deterministic
  ranker = mock mode + failure fallback. Cached per (scan, catalogVersion).
- `POST /scans/:id/recommendations` is **asynchronous**: it claims the job (Recommendation doc
  with `pendingUntil`, unique index stops a second ranking), waits ≤6 s, else answers 202
  `{status:"pending", retryAfterMs}` and finishes in `after()`. Clients repeat the POST until
  200 (widget `getRecommendations` polls, retries 5xx/network, gives up after 120 s). Reason: a
  live ranking outlasted Vercel's 60 s `maxDuration` and any proxy timeout (Shopify app proxy
  timeout is undocumented) → "Something went wrong". The widget prefetches the routine as soon
  as results show (one ranking per completed scan, ~$0.01 with grok-4.3), so "Treat these issues"
  is usually instant; routine errors show an inline "Try again" (not the retake screen).
- Routine view numbers products in priority order (core tier first, then ranker order), "#1 Best
  match" badge, and a "Picked from our catalogue for your …" line.
- Changing a Mongoose schema (e.g. `pendingUntil`) needs a `pnpm dev` restart: `defineModel()`
  keeps the old compiled model across hot reloads, and strict mode drops unknown fields.
- `cartId`: Shopify numeric variant id (from GID) or the brand's variant id/SKU.
- Demo catalog: 40 fictional products in `@repo/core/testing` (`DEMO_CATALOG`), seeded by
  `pnpm db:seed`.

## Shopify app (Phase 4)

- Based on Shopify's React Router template (React 18, RR 7.18, `@shopify/shopify-app-react-router`
  v3, Polaris web components). Prisma removed; sessions in MongoDB (`shopify_sessions`
  collection, same DB). TLS is enforced for non-local MongoDB hosts.
- Thin by design: every AI/catalog/recommendation call goes to the core API with
  `x-internal-secret` + `x-shop-domain` + `x-internal-scope` (`admin` = secret-key powers,
  `storefront` = publishable semantics with anonId scoping). `INTERNAL_API_SECRET` must match in
  both apps (values starting `change-me` are rejected).
- Install (`afterAuth`): `/api/internal/shopify/install` creates/reactivates the Brand (+ a
  publishable key for the hosted preview), then a bulk operation syncs products;
  `bulk_operations/finish` pushes the JSONL to `PUT /api/v1/catalog/products`. Product/inventory
  webhooks re-read the product via GraphQL; nightly `/cron/reconcile` re-runs the bulk sync.
- App proxy `/apps/skinscan/*` → `/proxy/*` (signature verified, allow-listed paths) → core.
- Compliance webhooks: customers/data_request + customers/redact (no customer-linked data is
  stored), shop/redact deletes all brand data (`deleteBrandData`).
- Attribution: widget adds `_skinscan_id` line properties; `orders/create` → ORDER conversion,
  idempotent per (order, scan).
- Theme extension `extensions/skin-scan`: app block "AI Skin Analyzer" + app embed "Floating
  skin scan button"; `widget.js` is injected only when the block is visible or the button tapped.
- Commands: `pnpm --filter @repo/shopify build && pnpm --filter @repo/shopify integration`
  (signed proxy/webhook test against the core, no store needed), `config:link`, `shopify:dev`.

## Dashboard, billing, analytics (Phase 5)

- `/signup`, `/login`, `/dashboard/*` (Overview, Widget, Catalog, API keys, Billing, Settings;
  Knowledge base for `isPlatformAdmin`). UI: shadcn/ui (base-nova preset on Base UI) + Tailwind 4,
  charts with Recharts (single-series → one hue, no legend, tooltip, table view).
- Auth is deliberately small: scrypt passwords (`@repo/db` `hashPassword`) + HS256 JWT in an
  httpOnly cookie (`jose`, `AUTH_SECRET`), `requireUser()` / `requireRole()` in server code;
  login/signup rate-limited. Next-auth v5 is still beta and Clerk needs an account; swap behind
  `requireUser()` if wanted. Forms echo submitted values back because React 19 resets
  uncontrolled inputs after a form action.
- Roles per brand membership: owner / admin / viewer. Dev demo login (seeded, never in
  production): `packages/db/src/scripts/demo-user.ts`.
- Plans in `@repo/core/plans.ts` (prices are placeholders). Paid plans allow metered overage up to
  `overageCapFactor × quota` (`scanCeiling`); free stops at quota — enforced atomically in
  `consumeQuota`.
- API brands: Razorpay Subscriptions via REST (`lib/billing/razorpay.ts`), webhook
  `/api/billing/razorpay` (HMAC verified) sets plan/quota. Disabled until RAZORPAY_* are set.
- Shopify brands: Shopify Billing in `apps/shopify` (`billing` config from the plan table:
  recurring + usage line item), `/app/billing` subscribes/cancels and syncs the core via
  `/api/internal/shopify/plan`; `/cron/usage` bills overage with `appUsageRecordCreate`
  (idempotency key per shop+period+count). `SHOPIFY_BILLING_TEST` defaults to test charges.
- Analytics (`lib/analytics.ts`): MongoDB aggregations over Scan + ConversionEvent (scans/day,
  completion, concern frequency, add-to-cart rate, attributed revenue, latency). AI cost is
  deliberately not shown to brands (still stored per scan as `costUsd` for internal use).
- `connectDb` caches its promise on the mongoose module object and reconnects if dropped (fixes
  "buffering timed out" when Next dev ended up with a disconnected instance).
- If the dev server starts reloading every page in a loop, restart `pnpm dev` (stale Turbopack
  state after many file additions).

## Knowledge base (Phase 6)

- `KnowledgeDoc` entries per (kind, key): `concern` (key = concernId, structured fields:
  appearance by skin tone, look-alikes, severity rubric, red flags, preferred/avoid ingredients)
  and `ingredient_rule`. Every save is a new **draft** version; only the latest **published**
  version (requires a named reviewer) reaches the prompts. Unpublish archives it.
- `loadKb()` (apps/web/lib/knowledge.ts) caches the published set for 60 s and reuses provider
  functions per `kbVersion` so the system prompt stays byte-identical (prompt cache).
  `concernGuidanceFromKb` / `ingredientRulesFromKb` (@repo/ai) append reviewed text to the static
  taxonomy/rules; prescription actives in KB "prefer" lists are filtered out.
- `kbVersion` (hash of published key@version pairs, `static` when empty) is stored on every scan
  and is part of the recommendation cache key. `KB_ENABLED=0` forces the static taxonomy.
- Editor: `/dashboard/knowledge` (platform admins). `pnpm --filter @repo/db kb:seed-drafts`
  creates taxonomy-prefilled **drafts** for all concerns; clinical fields are intentionally empty
  for a dermatologist to write.
- Search: Voyage `voyage-3.5` embeddings (VOYAGE_API_KEY) on publish → Atlas `$vectorSearch`
  (index `knowledge_vector`, created by `pnpm db:sync-indexes` on Atlas) → in-app cosine →
  keyword fallback.
- Eval comparison: `pnpm --filter @repo/db kb:export > kb.json`, then
  `pnpm --filter @repo/ai eval -- --kb kb.json` vs without, and
  `pnpm --filter @repo/ai eval:compare -- A.json B.json --fail-on-regression 0.02`.
- MediaPipe is self-hosted at `/mediapipe` (`pnpm --filter @repo/widget mediapipe:sync`, run on
  deploy); the widget falls back to the public CDN.

## Hardening (Phase 7)

- Rate limits everywhere (`enforceRateLimit`); `clientIp` trusts proxy headers only on Vercel or
  `TRUST_PROXY=1` (else one shared bucket). Security headers in `next.config.ts`; dashboard and
  auth pages are not frameable; `/s/*` gets `Permissions-Policy: camera=(self)`.
- Turnstile on the hosted page: widget attribute `turnstile-sitekey` renders it via a light-DOM
  slot; `/api/v1/consents` verifies `x-turnstile-token` for own-origin requests when
  `TURNSTILE_SECRET_KEY` is set.
- Opt-in image retention: `lib/storage.ts` (SigV4 client verified against the AWS test vector,
  works with R2/S3/MinIO); `/api/cron/purge-images`; objects deleted on scan/brand deletion and
  shop/redact. Landmarks are stored only with retention opt-in.
- Errors: `lib/observability.ts` posts Sentry envelopes when `SENTRY_DSN` is set (Next
  `onRequestError` in `instrumentation.ts`, API 500s, failed scans). Swap for `@sentry/nextjs`
  if preferred (npm was unreachable when this was built).
- Legal pages `/privacy` and `/terms` are DRAFTS for lawyer review.
- Load test: `pnpm --filter @repo/web load-test <url> 50` (50/50 passed on a production build in
  mock mode). Vercel crons in `apps/web/vercel.json`, both **daily** (Vercel Hobby
  allows at most one run per day per cron; enrich is only a safety net behind `after()`). Launch steps: `docs/LAUNCH_CHECKLIST.md`.

## Claude API notes (checked against current API docs, Dec 2026)

The plan predates some API changes. **Where they conflict, do this:**

- **Forced `tool_choice` (`{type:"tool"}` / `any`) returns 400** on `claude-sonnet-5-5`,
  `claude-opus-5-5` and Fable 5.1+. To get guaranteed JSON, use **structured outputs**
  (`output_config: { format: … }`, SDK helper `client.messages.parse()` with a Zod schema),
  or `tool_choice: auto` + `strict: true` + a prompt naming the tool. Still validate with
  `SkinAnalysisSchema` and retry once.
- **`temperature` / `top_p` / `top_k` can't be used for consistency.** Non-default values return
  400 on Sonnet 5.5, and the `2026-10-21` API version rejects them on every model. Consistency
  comes from a tight prompt plus schema, and `output_config.effort`.
- Thinking: Sonnet 5.5 runs adaptive thinking by default (`{type:"disabled"}` returns 400); tune
  cost and latency with `output_config.effort` (`low`/`medium`/…). Opus 5.5 defaults to
  `medium` effort.
- Refusals: check `stop_reason === "refusal"` before reading content. The docs recommend the
  server-side fallback (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`).
- Prompt caching: static system prompt + taxonomy + zone list first, `cache_control` on the last
  static block; verify `usage.cache_read_input_tokens > 0`. Nothing per-request may come before
  the breakpoint.
- Model from env: `ANTHROPIC_MODEL` (default `claude-sonnet-5-5` per plan),
  `ANTHROPIC_ENRICH_MODEL` (default `claude-haiku-5-5`). Read the `claude-api` skill before
  writing SDK code; don't guess SDK signatures.
- Key, model name and prompt never reach the browser; UI copy says "AI skin analysis" only.

## LLM provider switch (xAI)

- `LLM_PROVIDER` = `claude` (default; also `anthropic`) or `xai` (also `grok`); anything else
  throws. `getAiConfig()` then uses that provider's key and models: `ANTHROPIC_*` or
  `XAI_API_KEY` / `XAI_MODEL` (default `grok-4.7`, vision) / `XAI_ENRICH_MODEL` (default
  `grok-4.3`). Mock mode follows the **selected** provider's key.
- `packages/ai/src/xai.ts`: plain `fetch` to `POST https://api.x.ai/v1/responses` (override with
  `XAI_BASE_URL`), no SDK. Images as `input_image` data URLs, output via `text.format`
  json_schema `strict: true` (`z.toJSONSchema`, `$schema` stripped), `reasoning.effort`
  (`max` → `xhigh`), **`store: false`** so selfies aren't retained by xAI. Two retries on
  429/5xx/network; cost from the response's `cost_in_nano_usd`, else the price table.
- Same contract as the Claude path: Zod validation + one retry, `sanitizeAnalysis`, refusal →
  `refused`, 401/403 → `auth`, 429 → `rate_limited`; enrichment/ranking fall back to
  heuristic/deterministic. Not streamed, so scan progress jumps (mapping → texture → done).
- Verified on live `grok-4.7` responses (Dec 3 2026, 3 scans): `output_tokens` already
  **includes** `reasoning_tokens` (input + output = total), and cost comes as
  `cost_in_usd_ticks` (1 tick = 1e-10 USD; matches the price table exactly). Analysis ≈ $0.042 and
  ≈ 55–60 s per scan (~3.4k reasoning tokens at medium effort). Product ranking (main model,
  medium effort, once per scan, cached) cost $0.046–0.063, more than the analysis: consider the
  enrich model or low effort there. `XAI_LOG_USAGE=1` logs raw usage (counts only).
- Still unverified: how refusals look (handled as a `refusal` content part or `content_filter`).
- Live results on a dim ~800 px screenshot crop were consistent across 3 re-encodes (score
  73/77/79, same lines + mild dark circles, no point findings), so the boxes/pins/scatter
  styles have only been exercised with mock data; check them on a sharp, close selfie.

## Scan speed (phase S)

- Almost all scan time is the model: image prep (sharp) ≈ 0.2 s, upload + DB ≈ 1 s. Model time is
  ≈ output tokens / 85 per s, and output is mostly reasoning, so **effort** is the lever.
- Benchmark (Dec 3 2026, 3 widget uploads of the same face, `eval:speed`):
  grok-4.7 medium 74 s / $0.048 · **grok-4.7 low 30 s (max 43 s) / $0.018–0.028** ·
  grok-4.3 medium 41 s · grok-4.3 low 20 s / $0.010 · grok-4.3 low without overlay 17 s.
  grok-4.7 low kept the core findings (forehead + frown lines, dark circles) on every run and
  stayed within medium's own run-to-run spread (medium scored the same face 73 and 80 in two
  batches). grok-4.3 added concerns (pores, dullness) and scored 6–17 lower; dropping the zone
  overlay made results worse. → `ANALYSIS_EFFORT` default is now **low**.
- `ANALYSIS_TIMEOUT_MS` (default 90 s) bounds the whole analysis, retries included; the
  invalid-output retry only starts with ≥ 35 s left; budget expiry → `AnalysisError("timeout")`
  ("taking longer than usual"). Order of limits: 90 s budget < 110 s SSE < 120 s maxDuration.
- xAI analysis is **streamed** (`stream: true`, OpenAI-style SSE verified live; the final
  `response.completed` event carries the same body incl. usage/`cost_in_usd_ticks`), so stages
  move live (texture ≈ 0.4 s, lines ≈ 22 s, profile ≈ 25 s, done ≈ 31–37 s). The last ~8 s is the
  routine/tips JSON; trimming output is the next lever if more speed is needed.
- Widget: the progress bar eases forward on a time curve between real stages
  (`widget/src/progress.ts`, never 100% before the result), and MediaPipe starts loading on the
  consent screen instead of the capture step.
- Live end-to-end through `pnpm dev` (uncached photo, headless Chrome): photo → results 49 s =
  ~4 s client (face detection on a software GPU in headless; a phone's camera path is already
  warm) + 41 s analysis + ~3 s render. Repeat photos within 24 h return from cache in ~7 s.

## Local environment gotchas

- Local MongoDB runs as a systemd service on `127.0.0.1:27017`. This project uses the
  `skin_analysis` database; the same server holds other projects' databases, so never drop
  or modify anything outside it.
- The long-running `pnpm dev` (started Dec 2) still uses the **local** DB; scans it makes are in
  local `skin_analysis`, not Atlas. Restart it after schema changes (Recommendation `pendingUntil`).
- `.env` `MONGODB_URI` currently points at an **Atlas** cluster (the seeded demo brand lives in
  the local DB). For local test servers pass
  `MONGODB_URI=mongodb://127.0.0.1:27017/skin_analysis`. With `LLM_PROVIDER=xai` and a real key the
  dev server is NOT in mock mode: e2e runs cost money unless the server has `AI_MOCK=1`.
- `NEXT_PUBLIC_APP_URL` is inlined at build time; a production server on another port needs a
  build with that URL or the publishable key's own-origin check returns 403.
- `ANTHROPIC_API_KEY` in `.env` is a dummy placeholder until the user adds a real key
  (likewise `XAI_API_KEY` when `LLM_PROVIDER=xai`).
