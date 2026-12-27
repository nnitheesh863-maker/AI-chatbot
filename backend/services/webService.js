/**
 * Compatibility Shim — delegates cleanly to dateUtils + queryClassifier + webScraperService
 * so existing imports keep working with zero duplicate scraping logic.
 */

export { getLiveTimeSnapshot, buildLiveTimeContext } from "../utils/dateUtils.js";
export { isSafePublicUrl } from "../utils/textExtractor.js";
import { classifyQuery } from "./queryClassifier.js";
import { scrapeForClassification } from "./webScraperService.js";

export async function gatherWebContext(prompt, options = {}) {
  const classification = classifyQuery(prompt);
  const result = await scrapeForClassification(classification, options);
  const cleanSources = result.sources.map(({ _era, ...rest }) => rest);
  return {
    contextText: result.contextText,
    sources: cleanSources,
    usedWebSearch: result.status === "success",
    categories: result.categories,
    retrievalStatus: result.status,
    retrievedAt: result.retrievedAt,
    classification: classification.category,
  };
}
