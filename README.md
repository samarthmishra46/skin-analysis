# AI Skin Analysis Platform

White-label, cosmetic (non-diagnostic) AI skin analysis for skincare brands: selfie → face-mesh scan →
concerns mapped to face zones → a ranked routine from the brand's own catalog. Delivered as a Shopify
app, a JavaScript embed (`<skin-scan>`), a hosted page and a REST API.

- Plan: [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) · Launch checklist: [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md)
- Architecture, conventions and decisions: [CLAUDE.md](CLAUDE.md)

## Quick start (local, no Docker)

Requirements: Node 22, pnpm 12, MongoDB running locally (or an Atlas URI).

```bash
pnpm install
cp .env.example .env            # set MONGODB_URI; without ANTHROPIC_API_KEY scans return demo results
pnpm db:sync-indexes
pnpm db:seed                    # demo brand + keys + 40-product catalog + dev dashboard login
pnpm --filter @repo/widget mediapipe:sync   # self-host MediaPipe assets (optional)
pnpm dev                        # http://localhost:3000
```

- Hosted scan page: http://localhost:3000/s/demo
- Dashboard: http://localhost:3000/login (dev login in `packages/db/src/scripts/demo-user.ts`)
- API test page: http://localhost:3000/dev/scan

## Checks

```bash
pnpm check                              # typecheck + lint + unit tests (all packages)
pnpm --filter @repo/web smoke           # API end to end (needs pnpm dev)
pnpm --filter @repo/web e2e             # widget in headless Chrome
pnpm --filter @repo/web e2e:dashboard   # dashboard in headless Chrome
pnpm --filter @repo/shopify build && pnpm --filter @repo/shopify integration   # Shopify app, signed requests
pnpm --filter @repo/web load-test http://localhost:3000 50
pnpm --filter @repo/ai eval -- --self-test
```

## Repository

```
apps/web         Next.js: core API, dashboard, hosted page, marketing, legal pages
apps/shopify     Shopify app (React Router template): OAuth, sync, webhooks, proxy, billing, theme extension
packages/core    Concern taxonomy, face zones, ingredients, plans, schemas
packages/ai      Analysis, enrichment and ranking pipelines, prompts, evals
packages/db      Mongoose models, catalog, knowledge base, rate limiting, seed scripts
packages/widget  <skin-scan> Web Component (single widget.js)
```
# skin-analysis
