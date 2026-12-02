export * from "./analyze";
export {
  getAiConfig,
  isPlaceholderKey,
  providerFromEnv,
  type AiConfig,
  type Effort,
  type LlmProvider,
} from "./config";
export { checkFaceGeometry, ImageRejectedError, MAX_LONG_EDGE, prepareImage } from "./image";
export { MOCK_MODEL } from "./mock";
export { costUsd, type TokenUsage } from "./pricing";
export { stageFromPartialJson } from "./progress";
export {
  ANALYSIS_PROMPT_VERSION,
  buildAnalysisSystemPrompt,
  staticConcernGuidance,
  type ConcernGuidanceProvider,
} from "./prompts/analysis";
export { DISCLAIMER, sanitizeAnalysis } from "./sanitize";
export { heuristicEnrichment, type EnrichableProduct } from "./catalog/heuristics";
export { enrichProduct, type EnrichResult } from "./catalog/enrich";
export {
  deterministicPicks,
  prefilter,
  recommendProducts,
  validatePicks,
  type CatalogItem,
  type RecommendInput,
  type RecommendOutput,
} from "./recommend/engine";
export {
  ENRICH_PROMPT_VERSION,
  RANK_PROMPT_VERSION,
  staticIngredientRules,
  type IngredientRulesProvider,
} from "./prompts/catalog";
export { concernGuidanceFromKb, ingredientRulesFromKb, type KbEntry } from "./knowledge/guidance";
export {
  cosine,
  embeddingsConfigured,
  embedTexts,
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  keywordScore,
} from "./knowledge/embeddings";
