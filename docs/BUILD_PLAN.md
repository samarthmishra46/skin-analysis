# AI Skin Analysis Platform: Build Plan

> Source plan for this repo. Where we deviate (MongoDB instead of Postgres/Prisma/Redis, no
> Docker; structured outputs instead of forced `tool_choice`; no `temperature`), CLAUDE.md
> records what we actually do.

## 1. What we're building

A white-label AI skin analysis service for skincare brands, similar in concept to Rupam.ai. Use
our own brand, copy, and design; don't copy theirs. It is a cosmetic, non-diagnostic scan that
powers personalised product recommendations.

**End-user flow** (on a brand's site):

1. The shopper clicks "Analyse my skin" and accepts a consent and age check.
2. They take a selfie or upload a photo. The app checks photo quality first.
3. A face-mesh grid locks onto the face, and a scanning animation runs while the AI works.
4. Results appear on the photo. Each detected concern gets a pin or outline at its location, plus
   a list with severity scores.
5. The shopper clicks "Treat these issues" and gets a ranked routine built from that brand's own
   products: Core (top 3), Supporting, and Optional. Each product shows the concerns it
   addresses, why it was picked, AM/PM usage, and an Add to cart button.

**Brand-side:**

- A Shopify app: one-click install, automatic product sync, and a theme block the merchant drags
  into any page.
- For non-Shopify brands: a REST API, a JS embed snippet, and catalog upload by CSV, JSON, or API.
- A dashboard with scan counts, conversions, widget styling, product tag review, and billing.

**Non-goals (v1):** medical diagnosis, prescription treatments, and storing face photos by default.

**AI provider stays invisible.** All Claude calls run on our server with one API key. The browser
never sees the key, the model name, or the prompt. The UI says "AI skin analysis" and nothing
about the vendor.

## 2. Architecture and tech stack

Monorepo using pnpm workspaces and Turborepo:

```
/apps
  /web        Next.js (App Router, TypeScript): core API, brand dashboard,
              hosted scan page, marketing site
  /shopify    Shopify app (official React Router template via Shopify CLI):
              OAuth, product sync, webhooks, billing, app proxy,
              theme app extension
/packages
  /widget     The scan UI as a framework-agnostic Web Component
              (<skin-scan>), built with Vite to a single JS file.
              Used by the Shopify extension, the JS embed, and the hosted page.
  /core       Shared Zod schemas, concern taxonomy, face-zone definitions, types
  /ai         Claude client, prompts, analysis + recommendation pipelines, eval harness
  /db         Mongoose models + connection
```

Why the Shopify app is separate from Next.js: Shopify's official app template is built on React
Router (forked from the Remix template), and its auth, session, webhook, and app-proxy helpers
all assume that template. Keep the Shopify app thin. It handles Shopify concerns and calls the
Next.js core API with a server-to-server secret. All AI and recommendation logic lives in one
place, so Shopify, API, and embed customers all get the same engine.

**Stack:**

- Next.js (latest stable, App Router), TypeScript strict, Tailwind, shadcn/ui for the dashboard
- MongoDB + Mongoose (local `mongod` in dev, MongoDB Atlas in production; Atlas Vector Search for
  the knowledge base later). No Docker.
- Rate limiting, scan job state and caching in MongoDB (TTL indexes) instead of Redis
- `@anthropic-ai/sdk`, with the model set in an env var (`ANTHROPIC_MODEL`, default
  `claude-sonnet-5-5`). Swap to Opus for higher accuracy or Haiku for cheaper enrichment jobs
  without code changes.
- MediaPipe Face Landmarker (`@mediapipe/tasks-vision`) in the browser for face detection,
  quality checks, the grid animation, and zone mapping
- Framer Motion / Canvas 2D for the scan animation and overlays
- Object storage (Cloudflare R2 or S3) only for opt-in image retention, with a TTL
- Hosting: Vercel for /web, and Fly.io/Render/Vercel for /shopify
- Sentry for errors, PostHog for product analytics

## 3. Scan flow and UX (the `<skin-scan>` widget)

**Step A: Consent and age gate.** Short notice: what we analyse, that it is cosmetic and not
medical, how the photo is handled (deleted after analysis unless they opt in), and an 18+
confirmation. Checkbox consent; log the consent record without the photo.

**Step B: Capture.**

- Live camera via `getUserMedia` with an oval face guide, plus a fallback upload button
- Run Face Landmarker on the live feed in real time and gate the shutter on quality:
  - exactly one face
  - face fills about 40–70% of the frame
  - near-frontal (yaw and pitch within about ±15°)
  - brightness in range, no strong side shadow
  - not blurry (Laplacian variance threshold)
  - no heavy filter (warn only)
- Live hints ("Move closer", "Face the light", "Remove glasses").
- On capture, keep the 478 landmarks. Resize to ~1024–1280px on the long edge, JPEG quality 85.

**Step C: Scan animation**, while the API runs (10–25 s typical).

- A face-mesh grid draws onto the face using the real landmark triangulation, fading in triangle
  by triangle so it hugs the face.
- A horizontal scan line sweeps top to bottom on a loop, with a glow and slight brightening of
  the mesh where it passes.
- Zone highlights pulse in sequence (forehead → T-zone → cheeks → under-eyes → jawline) with
  status text matching server progress events: "Mapping facial zones…", "Analysing texture and
  pores…", "Checking pigmentation…", "Evaluating fine lines…", "Building your skin profile…".
- The client subscribes to a Server-Sent Events stream for the scan job. If the result arrives
  early, finish the current sweep and then reveal.
- Respect `prefers-reduced-motion` with a simpler progress animation.

**Step D: Annotated results.**

- Photo with markers: **pins** for point-like findings (a dark spot, blackheads on the nose) or
  **soft zone outlines** filled translucently for area findings (under-eye darkness, forehead
  lines, cheek pigmentation).
- Every marker has a label chip connected with a thin leader line; labels must not collide.
- Tapping a marker opens a card: concern, severity (mild/moderate/severe + 0–100 score), one-line
  explanation, key helpful ingredients.
- Next to/below the photo: overall skin score, skin type, a 0–100 bar per parameter, a "Doing
  well" list.
- Sticky "Treat these issues" button opens recommendations.
- If any red-flag finding appears, show a "Please consult a dermatologist" card first.

**Step E: Recommendations.** Products grouped by priority tier, each with image, price,
"addresses: X, Y" chips, a one-line reason, and AM/PM tag. Routine view (Cleanse → Treat →
Moisturise → Protect), Add to cart per product, and Add full routine. On Shopify use the
storefront AJAX Cart API (`/cart/add.js`) with variant IDs.

**Mobile first.** Test front cameras on low-end Android devices.

## 4. AI analysis pipeline

### 4.1 Location comes from landmarks, not only from Claude

- Named face zones in `/packages/core/zones.ts` as polygons of MediaPipe landmark indices
  (forehead, glabella, temples, upper eyelids, under-eyes, crow's-feet areas, nose bridge, nose
  tip/alae, cheeks, nasolabial folds, perioral, chin, jawline).
- Send Claude the image plus a second copy with zones outlined and labelled. Ask it to report
  each finding with zone ids and optionally a normalized point.
- The client places markers using the zone polygon. It uses Claude's point only if it falls
  inside the named zone; otherwise the zone centroid.

### 4.2 Concern taxonomy (`/packages/core/concerns.ts`)

Each concern: id, display name, description, category, typical zones, default helpful
ingredients.

- **Acne and pores:** blackheads, whiteheads/closed comedones, inflammatory acne, nodulocystic
  acne (red flag), enlarged pores, excess oil, milia
- **Post-acne:** PIH, PIE, atrophic acne scars (ice-pick, boxcar, rolling)
- **Pigmentation:** hyperpigmentation, dark/sun spots, melasma-like patches ("possible"), uneven
  tone, tanning/sun damage, freckles, perioral darkening, periorbital hyperpigmentation
- **Eye area:** dark circles (pigmented, vascular, structural), puffiness/bags, crow's feet
- **Ageing:** fine lines, forehead lines, frown lines, nasolabial folds, sagging, crepey texture
- **Texture and hydration:** rough texture, dryness/flaking, dehydration, dullness
- **Redness and sensitivity:** general redness, visible capillaries, rosacea-like redness
  ("possible"), irritation
- **Other:** visible scars (non-acne), lesions to flag

**Red flags** (no product recommendations; show "See a dermatologist"): irregular mole, open
sores, signs of infection, severe cystic acne, rapidly changing lesions.

**Global profile:** skin type + sensitivity flag, Fitzpatrick estimate (I–VI) and undertone,
overall score, optional skin-age estimate (toggleable per brand), image-quality notes.

### 4.3 The Claude call

- Structured output via a schema generated from Zod; validate with Zod and retry once on failure.
  _(Plan originally said forced `tool_choice` — see CLAUDE.md for the current approach.)_
- Versioned system prompt in `/packages/ai/prompts/analysis.ts`:
  - Cosmetic skin-analysis assistant. Do not diagnose. Use "signs of" / "possible".
  - Calibrate for all skin tones, especially Fitzpatrick III–VI. Don't mistake natural melanin
    variation or shadows for pigmentation. Account for lighting and makeup.
  - Report only what is visible, with per-finding confidence; omit low-confidence findings.
  - Use only zone ids from the provided list.
  - Recommend cosmetic/OTC ingredients only; never prescription-only actives (tretinoin,
    hydroquinone, oral medications).
- Long static system prompt, taxonomy and zone list first, with prompt caching.
- Keep outputs consistent. _(Plan said "low temperature" — not available on current models; see
  CLAUDE.md.)_
- Output schema: see `packages/core/src/schemas/analysis.ts`.

### 4.4 Job flow

`POST /api/v1/scans` (image + landmarks + consent id) → validate and rate-limit → create Scan
(`PROCESSING`) → run analysis in the background (Next.js `after()` or Inngest/QStash) → emit
progress events → store JSON result → `GET /api/v1/scans/:id/events` (SSE) and
`GET /api/v1/scans/:id`.

Do not persist the image unless opted in. Store only a SHA-256 hash; return the cached result if
the same image is resubmitted within 24 h.

### 4.5 Evaluation (don't skip)

- `/packages/ai/evals`: 50–100 consented face photos covering Fitzpatrick III–VI, varied
  lighting and makeup, labelled by a dermatologist or trained aesthetician.
- Script reporting per-concern precision/recall, zone accuracy, and consistency (same photo × 3
  runs; same face, two photos).
- Run on every prompt and model change. Store `promptVersion` + `model` on every scan.

## 5. Recommendation engine

### 5.1 Catalog enrichment (once per product, at sync time)

A cheaper Claude call over title, description, product type, tags and ingredients extracts:
`productStep`, `actives[]` (with % if stated), `targetsConcerns[]`, `suitableSkinTypes[]`,
`timeOfDay`, `strength` (gentle/medium/strong), `contraindications[]`. Stored as ProductTags
(JSON + embedding). Brands can review/edit tags. Re-enrich only when the content hash changes.

### 5.2 Matching (per scan, on "Treat these issues")

1. Deterministic prefilter: in stock and published; score by Σ(concern severity × match) +
   ingredient-plan overlap + skin-type fit; drop contraindicated items; keep top ~30.
2. Claude ranking call with the analysis and ~30 candidates (`report_recommendations`):
   - 5–8 products; tiers: core (exactly 3), supporting, optional
   - always include a sunscreen if sold and pigmentation/ageing concerns exist
   - prefer multi-concern products
   - avoid conflicting actives in the same slot; never two strong exfoliants together
   - one routine step per slot where possible
   - per pick: reason, addressesConcerns[], timeOfDay, howToUse
3. Validate every productId/variantId against the candidate set; drop hallucinated ids and
   backfill from the prefilter.
4. Cache by `(scanId, catalogVersion)`.
5. No product for a concern → show the ingredient suggestion ("Look for azelaic acid").

## 6. Knowledge base (phase 2)

- `KnowledgeDoc` + Atlas Vector Search. Per concern: appearance across skin tones, look-alikes, severity
  rubric, recommended/avoided ingredients, red flags, sources. Dermatologist-reviewed, versioned.
- Analysis prompt builder has a `getConcernGuidance()` hook (static taxonomy now, KB later).
- Recommendation prompt has `getIngredientRules()` (compatibility matrix, max strengths,
  India-specific regulatory notes).
- Admin page to edit KB entries; each edit bumps `kbVersion`, stored on every scan.

## 7. Shopify app (`/apps/shopify`)

Scaffold: `shopify app init --template=https://github.com/Shopify/shopify-app-template-react-router`.

Scopes: `read_products`, `read_inventory`, `write_app_proxy` (and `read_publications` if filtering
by sales channel; `read_orders` for attribution).

- **Install:** OAuth → create Brand via internal API → bulk operation for the initial product
  sync (products, variants, images, description, tags, product type, inventory, ingredient
  metafields) → core API enriches in background → onboarding page (sync progress, tag review,
  widget preview, deep link to the theme editor).
- **Keeping current:** webhooks `products/create|update|delete`, `inventory_levels/update`,
  `app/uninstalled`, mandatory privacy webhooks (`customers/data_request`, `customers/redact`,
  `shop/redact`), nightly reconciliation.
- **Theme App Extension:** app block "AI Skin Analyzer" (heading, button text, accent colour,
  inline vs modal, show/hide skin-age, tiers) and app embed "Floating skin scan button". Both
  load `widget.js` and render `<skin-scan shop="{{ shop.permanent_domain }}">`.
- **App Proxy:** `https://store.com/apps/skinscan/*` → Shopify app; verify with
  `authenticate.public.appProxy`, attach shop identity, forward to core API with the internal
  secret. Same-origin, no browser credentials.
- **Cart:** widget calls `/cart/add.js`; tag lines with `_skinscan_id` for attribution.
- **Attribution:** `orders/create` → count orders containing `_skinscan_id` items.
- **Billing:** Shopify Billing API subscription + usage charges; quotas enforced in core API.
- **App Store readiness:** privacy policy, data-handling description, mandatory webhooks, good
  theme performance (lazy-load MediaPipe and widget), demo video and screenshots.

## 8. Non-Shopify integration

- JS embed: `<script src="https://cdn.ourapp.com/widget.js" data-key="pk_live_…" async></script>`
  - `<skin-scan></skin-scan>`. Publishable keys restricted by allowed origins and rate-limited.
- REST API (secret keys): `POST /v1/scans`, `GET /v1/scans/:id`,
  `POST /v1/scans/:id/recommendations`, `PUT /v1/catalog/products` (batch upsert),
  `DELETE /v1/catalog/products/:id`, CSV upload in dashboard. Outgoing webhook `scan.completed`.
- Hosted page: `https://app.ourapp.com/s/{brandSlug}`.
- Non-Shopify cart: widget emits `skinscan:add-to-cart` DOM events with SKUs.

## 9. Data model

Implemented in `packages/db/prisma/schema.prisma`.

## 10. Security, privacy, compliance, cost control

- `ANTHROPIC_API_KEY` only in server env. Never log images or base64 payloads.
- **India DPDP Act:** explicit consent with clear notice; purpose limitation; delete images
  immediately by default; opt-in retention with TTL; no training use without separate consent;
  deletion by scan id; 18+ gate; lawyer review of the notice before launch.
- Confirm Anthropic data-retention terms and usage-policy requirements for consumer-facing,
  health-adjacent apps. UI is honest that results are AI-generated and cosmetic.
- Medical safety copy: "This is a cosmetic analysis, not a medical diagnosis." Red flags →
  dermatologist. "Signs of" / "possible" wording.
- Abuse and cost: per-IP and per-anonId rate limits (e.g. 5 scans/hour); per-brand monthly
  quota; reject before the model call if no face / quality fails (client gate + light server
  re-check); image-hash cache; prompt caching; log `costUsd` per scan with spike alerts;
  Cloudflare Turnstile on the hosted page.
- Prompt injection: treat image text and product copy as data; ignore instructions inside them;
  validate all outputs against the schema.

## 11. Build phases

At the end of each phase: typecheck, lint, tests, update CLAUDE.md, stop for review. Use
placeholders and `.env.example` for secrets.

- **Phase 0 — Foundations:** monorepo scaffold, CLAUDE.md, ESLint/Prettier, MongoDB + Mongoose, `/packages/core` (taxonomy, zones, Zod schemas). _Done when `pnpm dev` runs the
  web app and connects to MongoDB._
- **Phase 1 — Analysis engine + bare test page:** `/packages/ai` pipeline (structured output, Zod
  validation, retry, prompt caching, model from env), scan job API with SSE progress, plain
  upload page showing raw JSON; eval harness skeleton with a few sample images. _Done when a
  photo returns valid structured results in <30 s and the eval script runs._
- **Phase 2 — Widget:** `<skin-scan>`: consent → camera with live MediaPipe quality gating → mesh
  grid + scan animation tied to SSE → annotated results (zone markers, label collision
  avoidance, tap cards, scores, strengths). Mobile-first, reduced motion, lazy-loaded MediaPipe.
  _Done when it works end to end on iOS Safari and Android Chrome against the hosted page._
- **Phase 3 — Catalog and recommendations:** Product/ProductTags, enrichment job, CSV + API
  ingestion, prefilter scoring, ranking call with id validation, recommendation UI with tiers,
  routine view, add-to-cart events. Seed a ~40-product mock catalog. _Done when scans on the seed
  catalog return sensible, valid, tiered routines._
- **Phase 4 — Shopify app:** template app, OAuth → Brand, bulk sync, webhooks (incl. privacy),
  app proxy with signature verification, theme app extension, `/cart/add.js`, embedded admin
  onboarding and tag review. _Done when install → add block → scan → add routine to cart works on
  a dev store._
- **Phase 5 — Dashboard, billing, analytics:** auth (Clerk or Auth.js), brand settings, widget
  customisation with live preview, API keys, catalog + tag editor, analytics (scans, concern
  distribution, add-to-cart rate, attributed revenue), Shopify Billing, Stripe/Razorpay for API
  brands. _Done when quotas are enforced and charts populate from real events._
- **Phase 6 — Knowledge base:** KnowledgeDoc + Atlas Vector Search, admin editor, retrieval hooks in both
  prompts, kbVersion tracking, eval comparison. _Done when the eval shows equal or better
  accuracy with the KB enabled._
- **Phase 7 — Hardening and launch:** rate limits, Turnstile, Sentry, load test of 50 concurrent
  scans, privacy policy pages, DPDP consent review, Shopify App Store checklist.

**Planning note:** a general-purpose vision model with good prompts can work well for v1, but
the Phase 1 eval set and the dermatologist-reviewed knowledge base are what make results
trustworthy. Budget real time for both.
