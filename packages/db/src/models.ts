/**
 * MongoDB collections (plan §9, adapted to documents):
 * - Variants and AI product tags are embedded in Product (always read together).
 * - Money is stored as integer minor units (`priceMinor`, paise/cents) to keep totals exact.
 * - Face images are never stored here; Scan keeps only a SHA-256 hash unless the shopper opted in.
 */

import { SCAN_PROGRESS_STAGES, SCAN_STATUSES } from "@repo/core";
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const { ObjectId } = Schema.Types;

/** Reuse compiled models across Next.js hot reloads. */
function defineModel<TSchema extends Schema>(name: string, schema: TSchema) {
  type Doc = InferSchemaType<TSchema>;
  return (mongoose.models[name] as Model<Doc> | undefined) ?? mongoose.model<Doc>(name, schema);
}

export const PLATFORMS = ["SHOPIFY", "API"] as const;
export const API_KEY_TYPES = ["PUBLISHABLE", "SECRET"] as const;
export const TAG_SOURCES = ["AI", "EDITED"] as const;
export const CONVERSION_TYPES = ["ADD_TO_CART", "ORDER"] as const;

// ---------------------------------------------------------------------------- Brand

const brandSchema = new Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    shopDomain: { type: String },
    plan: { type: String, default: "free" },
    scanQuota: { type: Number, default: 100 },
    /** Widget styling + feature toggles (accent colour, layout, showSkinAge, tiers…). */
    widgetConfig: { type: Schema.Types.Mixed, default: () => ({}) },
    /** ISO 3166-1 alpha-2 market for ingredient rules (adapalene is Rx-only in IN). */
    market: { type: String, default: "IN" },
    /** False after the Shopify app is uninstalled (data kept until shop/redact). */
    active: { type: Boolean, default: true },
    uninstalledAt: { type: Date },
    /** Shopify billing state (Phase 5). */
    billing: { type: Schema.Types.Mixed, default: () => ({}) },
    /** Bumped on every catalog change; recommendations are cached per (scan, catalogVersion). */
    catalogVersion: { type: Number, default: 0 },
  },
  { timestamps: true, minimize: false },
);
brandSchema.index(
  { shopDomain: 1 },
  { unique: true, partialFilterExpression: { shopDomain: { $type: "string" } } },
);

export const Brand = defineModel("Brand", brandSchema);
export type BrandDoc = InferSchemaType<typeof brandSchema>;

// ---------------------------------------------------------------------------- ApiKey

const apiKeySchema = new Schema(
  {
    brandId: { type: ObjectId, ref: "Brand", required: true, index: true },
    type: { type: String, enum: API_KEY_TYPES, required: true },
    /** Shown in the dashboard to identify the key, e.g. "pk_live_ab12". */
    prefix: { type: String, required: true },
    /** SHA-256 of the full key. Secret keys are shown once and never stored in raw form. */
    hash: { type: String, required: true, unique: true },
    /** Raw token for PUBLISHABLE keys only (they are public by design, embedded in pages). */
    token: { type: String },
    label: { type: String },
    allowedOrigins: { type: [String], default: [] },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const ApiKey = defineModel("ApiKey", apiKeySchema);
export type ApiKeyDoc = InferSchemaType<typeof apiKeySchema>;

// ---------------------------------------------------------------------------- Product

const variantSchema = new Schema(
  {
    externalId: { type: String, required: true },
    title: { type: String, required: true },
    sku: { type: String },
    priceMinor: { type: Number },
    inStock: { type: Boolean, default: true },
  },
  { _id: false },
);

const productTagsSchema = new Schema(
  {
    /** cleanser | toner | serum | moisturiser | sunscreen | spot_treatment | mask | eye_cream | exfoliant | … */
    step: { type: String, required: true },
    actives: {
      type: [new Schema({ ingredient: String, name: String, percent: Number }, { _id: false })],
      default: [],
    },
    targetsConcerns: { type: [String], default: [] },
    skinTypes: { type: [String], default: [] },
    timeOfDay: { type: String, enum: ["AM", "PM", "both"], default: "both" },
    strength: { type: String, enum: ["gentle", "medium", "strong"], default: "gentle" },
    contraindications: { type: [String], default: [] },
    source: { type: String, enum: TAG_SOURCES, default: "AI" },
    /** Product contentHash these tags were produced from; re-enrich when it changes. */
    enrichedFromHash: { type: String },
    /** "heuristic" | model id, for auditing tag quality. */
    enrichedBy: { type: String },
    enrichedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const productSchema = new Schema(
  {
    brandId: { type: ObjectId, ref: "Brand", required: true },
    /** Shopify GID or the brand's own product id. */
    externalId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    productType: { type: String },
    handle: { type: String },
    url: { type: String },
    imageUrl: { type: String },
    /** Lowest variant price in minor units. */
    priceMinor: { type: Number },
    currency: { type: String, default: "INR" },
    inStock: { type: Boolean, default: true },
    published: { type: Boolean, default: true },
    tags: { type: [String], default: [] },
    raw: { type: Schema.Types.Mixed, default: () => ({}) },
    /** Hash of the fields used for enrichment. */
    contentHash: { type: String, required: true },
    variants: { type: [variantSchema], default: [] },
    aiTags: { type: productTagsSchema },
    /** Embedding for Atlas Vector Search (Phase 6). Not loaded unless selected. */
    embedding: { type: [Number], select: false },
  },
  { timestamps: true, minimize: false },
);
productSchema.index({ brandId: 1, externalId: 1 }, { unique: true });
productSchema.index({ brandId: 1, inStock: 1, published: 1 });

export const Product = defineModel("Product", productSchema);
export type ProductDoc = InferSchemaType<typeof productSchema>;

// ---------------------------------------------------------------------------- Consent

const consentSchema = new Schema(
  {
    brandId: { type: ObjectId, ref: "Brand", required: true },
    anonId: { type: String, required: true },
    ageConfirmed: { type: Boolean, required: true },
    noticeVersion: { type: String, required: true },
    retainImage: { type: Boolean, default: false },
    /** Salted SHA-256 of the client IP, never the raw IP. */
    ipHash: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
consentSchema.index({ brandId: 1, anonId: 1 });

export const Consent = defineModel("Consent", consentSchema);
export type ConsentDoc = InferSchemaType<typeof consentSchema>;

// ---------------------------------------------------------------------------- Scan

const scanSchema = new Schema(
  {
    brandId: { type: ObjectId, ref: "Brand", required: true },
    consentId: { type: ObjectId, ref: "Consent", required: true },
    anonId: { type: String, required: true },
    /** SHA-256 of the uploaded JPEG, for dedupe and the 24 h result cache. */
    imageHash: { type: String, required: true },
    /** Object-storage key, only when the shopper opted in to retention. */
    imageKey: { type: String },
    imageExpiresAt: { type: Date },
    status: { type: String, enum: SCAN_STATUSES, default: "PROCESSING" },
    progress: { type: String, enum: SCAN_PROGRESS_STAGES, default: "queued" },
    /** Validated SkinAnalysis (@repo/core SkinAnalysisSchema). */
    result: { type: Schema.Types.Mixed },
    /** 478 landmarks from the client, kept for re-rendering markers. */
    landmarks: { type: Schema.Types.Mixed, select: false },
    error: { type: String },
    model: { type: String },
    promptVersion: { type: String },
    kbVersion: { type: String },
    latencyMs: { type: Number },
    inputTokens: { type: Number },
    outputTokens: { type: Number },
    cacheReadTokens: { type: Number },
    costUsd: { type: Number },
    completedAt: { type: Date },
  },
  { timestamps: true },
);
scanSchema.index({ brandId: 1, createdAt: -1 });
scanSchema.index({ brandId: 1, imageHash: 1, createdAt: -1 });
scanSchema.index({ anonId: 1, createdAt: -1 });

export const Scan = defineModel("Scan", scanSchema);
export type ScanDoc = InferSchemaType<typeof scanSchema>;

// ---------------------------------------------------------------------------- Recommendation

const recommendationSchema = new Schema(
  {
    scanId: { type: ObjectId, ref: "Scan", required: true },
    catalogVersion: { type: String, required: true },
    /** Absent while the ranking is running (see `pendingUntil`). */
    result: { type: Schema.Types.Mixed },
    /** Set while a request is ranking; others wait instead of starting a second ranking. */
    pendingUntil: { type: Date },
    model: { type: String },
    promptVersion: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
recommendationSchema.index({ scanId: 1, catalogVersion: 1 }, { unique: true });

export const Recommendation = defineModel("Recommendation", recommendationSchema);
export type RecommendationDoc = InferSchemaType<typeof recommendationSchema>;

// ---------------------------------------------------------------------------- ConversionEvent

const conversionEventSchema = new Schema(
  {
    scanId: { type: ObjectId, ref: "Scan", required: true, index: true },
    brandId: { type: ObjectId, ref: "Brand", required: true },
    type: { type: String, enum: CONVERSION_TYPES, required: true },
    productIds: { type: [String], default: [] },
    valueMinor: { type: Number },
    currency: { type: String },
    /** Shopify order id etc., for idempotent webhook handling. */
    externalId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
conversionEventSchema.index(
  { type: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: "string" } } },
);
conversionEventSchema.index({ brandId: 1, createdAt: -1 });

export const ConversionEvent = defineModel("ConversionEvent", conversionEventSchema);
export type ConversionEventDoc = InferSchemaType<typeof conversionEventSchema>;

// ---------------------------------------------------------------------------- UsageRecord

const usageRecordSchema = new Schema({
  brandId: { type: ObjectId, ref: "Brand", required: true },
  /** Billing period, e.g. "2026-12". */
  period: { type: String, required: true },
  scans: { type: Number, default: 0 },
  billedAt: { type: Date },
});
usageRecordSchema.index({ brandId: 1, period: 1 }, { unique: true });

export const UsageRecord = defineModel("UsageRecord", usageRecordSchema);
export type UsageRecordDoc = InferSchemaType<typeof usageRecordSchema>;

// ---------------------------------------------------------------------------- KnowledgeDoc

const knowledgeDocSchema = new Schema(
  {
    /** "concern" (key = concernId) or "ingredient_rule" (key = short slug). */
    kind: { type: String, enum: ["concern", "ingredient_rule"], default: "concern" },
    key: { type: String, required: true },
    /** Kept for older docs/queries: same as key for kind=concern. */
    concernId: { type: String },
    version: { type: Number, default: 1 },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    title: { type: String, default: "" },
    /** Structured guidance (concern docs). */
    appearanceBySkinTone: { type: String, default: "" },
    lookAlikes: { type: String, default: "" },
    severityRubric: { type: String, default: "" },
    recommendedIngredients: { type: [String], default: [] },
    avoidIngredients: { type: [String], default: [] },
    redFlags: { type: String, default: "" },
    /** Free text (ingredient rules, extra notes). */
    content: { type: String, default: "" },
    sources: { type: [String], default: [] },
    /** For Atlas Vector Search (voyage-3.5, 1024 dims). Not loaded unless selected. */
    embedding: { type: [Number], select: false },
    createdBy: { type: String },
    reviewedBy: { type: String },
    publishedAt: { type: Date },
  },
  { timestamps: true },
);
knowledgeDocSchema.index({ kind: 1, key: 1, version: 1 }, { unique: true });
knowledgeDocSchema.index({ status: 1, kind: 1, key: 1, version: -1 });

export const KnowledgeDoc = defineModel("KnowledgeDoc", knowledgeDocSchema);
export type KnowledgeDocDoc = InferSchemaType<typeof knowledgeDocSchema>;

// ---------------------------------------------------------------------------- User (dashboard)

export const ROLES = ["owner", "admin", "viewer"] as const;

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, default: "" },
    /** scrypt$N$salt$hash */
    passwordHash: { type: String, required: true, select: false },
    memberships: {
      type: [
        new Schema(
          {
            brandId: { type: ObjectId, ref: "Brand", required: true },
            role: { type: String, enum: ROLES, default: "owner" },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Platform staff (knowledge-base editing). */
    isPlatformAdmin: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);
userSchema.index({ "memberships.brandId": 1 });

export const User = defineModel("User", userSchema);
export type UserDoc = InferSchemaType<typeof userSchema>;

// ---------------------------------------------------------------------------- RateLimit

const rateLimitSchema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  /** TTL index: MongoDB deletes the window document after it expires. */
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const RateLimit = defineModel("RateLimit", rateLimitSchema);

export const ALL_MODELS = [
  Brand,
  ApiKey,
  Product,
  Consent,
  Scan,
  Recommendation,
  ConversionEvent,
  UsageRecord,
  KnowledgeDoc,
  RateLimit,
  User,
] as const;
