/**
 * Source Verification & Priority Ranking Service
 * ----------------------------------------------
 * Normalizes every retrieved source into the exact audit schema:
 * {
 *   title, url, domain, publishedAt, updatedAt, retrievedAt,
 *   content, sourceType, reliability
 * }
 *
 * Priority order:
 *   1. Official government websites (official_government)
 *   2. Official company websites & technical docs (official_company / official_docs)
 *   3. Research & encyclopedic references (research_reference)
 *   4. Reputable news organizations (news)
 *   5. General web sources (web)
 *
 * Never treats `retrievedAt` as `publishedAt`. Never invents dates.
 */

import { extractDomain, isSafePublicUrl, neutralizeUntrustedText } from "../utils/textExtractor.js";
import { parseSafeDate } from "../utils/dateUtils.js";

const OFFICIAL_DOCS_DOMAINS = new Set([
  "nodejs.org",
  "react.dev",
  "legacy.reactjs.org",
  "reactjs.org",
  "developer.mozilla.org",
  "docs.python.org",
  "python.org",
  "docs.oracle.com",
  "dev.java",
  "typescriptlang.org",
  "nextjs.org",
  "vuejs.org",
  "angular.dev",
  "angular.io",
  "go.dev",
  "rust-lang.org",
  "docs.docker.com",
  "kubernetes.io",
  "docs.github.com",
  "web.dev",
  "w3.org",
]);

const OFFICIAL_COMPANY_DOMAINS = new Set([
  "microsoft.com",
  "news.microsoft.com",
  "openai.com",
  "anthropic.com",
  "blog.google",
  "ai.google",
  "deepmind.google",
  "meta.com",
  "ai.meta.com",
  "nvidia.com",
  "huggingface.co",
  "apple.com",
  "amazon.com",
  "open-meteo.com",
  "coingecko.com",
  "open.er-api.com",
  "twelvedata.com",
  "api.twelvedata.com",
]);

const RESEARCH_DOMAINS = new Set([
  "arxiv.org",
  "nature.com",
  "science.org",
  "ieee.org",
  "acm.org",
  "pubmed.ncbi.nlm.nih.gov",
  "en.wikipedia.org",
  "wikipedia.org",
  "britannica.com",
]);

const REPUTABLE_NEWS_DOMAINS = new Set([
  "bbc.co.uk",
  "bbc.com",
  "reuters.com",
  "apnews.com",
  "thehindu.com",
  "indianexpress.com",
  "newindianexpress.com",
  "indiatoday.in",
  "timesofindia.indiatimes.com",
  "ndtv.com",
  "theprint.in",
  "newsonair.gov.in",
  "dw.com",
  "aljazeera.com",
  "nytimes.com",
  "theguardian.com",
  "washingtonpost.com",
  "cnbc.com",
  "bloomberg.com",
  "techcrunch.com",
  "theverge.com",
  "arstechnica.com",
  "news.google.com",
  "forbes.com",
  "pbs.org",
]);

const SOURCE_PRIORITY = {
  official_government: 5,
  official_docs: 4,
  official_company: 4,
  research_reference: 3,
  news: 3,
  live_data_api: 4,
  web: 1,
};

function classifyDomain(domain, hintType = "") {
  if (hintType === "live_data_api") {
    return { sourceType: "live_data_api", reliability: "high" };
  }
  if (
    domain.endsWith(".gov") ||
    domain.endsWith(".gov.in") ||
    domain.endsWith(".nic.in") ||
    domain.endsWith(".gov.uk") ||
    domain.endsWith(".europa.eu") ||
    domain === "un.org" ||
    domain === "who.int"
  ) {
    return { sourceType: "official_government", reliability: "high" };
  }
  if (OFFICIAL_DOCS_DOMAINS.has(domain)) {
    return { sourceType: "official_docs", reliability: "high" };
  }
  if (OFFICIAL_COMPANY_DOMAINS.has(domain)) {
    return { sourceType: "official_company", reliability: "high" };
  }
  if (RESEARCH_DOMAINS.has(domain)) {
    return { sourceType: "research_reference", reliability: "high" };
  }
  if (REPUTABLE_NEWS_DOMAINS.has(domain)) {
    return { sourceType: "news", reliability: "medium-high" };
  }
  return { sourceType: hintType || "web", reliability: "standard" };
}

/**
 * Validate, normalize, and enrich a raw scraped source record.
 * Returns null if the URL is invalid or unsafe.
 */
export function normalizeSource(raw) {
  if (!raw || typeof raw !== "object" || !isSafePublicUrl(raw.url)) {
    return null;
  }

  const domain = raw.domain || extractDomain(raw.url);
  const { sourceType, reliability } = classifyDomain(domain, raw.sourceType);
  const publishedAt = parseSafeDate(raw.publishedAt);
  const updatedAt = parseSafeDate(raw.updatedAt);
  const retrievedAt = new Date().toISOString();

  return {
    title: neutralizeUntrustedText(raw.title || domain || raw.url).slice(0, 160),
    url: String(raw.url).trim(),
    domain,
    publishedAt, // null if unknown — NEVER replaced with retrievedAt!
    updatedAt,   // null if unknown
    retrievedAt,
    content: neutralizeUntrustedText(raw.content || "").slice(0, 2200),
    sourceType,
    reliability,
  };
}

/**
 * Deduplicate sources by canonical URL and sort by authority + recency.
 */
export function validateAndRankSources(rawSources = [], maxCount = 10) {
  const byUrl = new Map();

  for (const raw of rawSources) {
    const normalized = normalizeSource(raw);
    if (!normalized) continue;

    const canonKey = normalized.url.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
    const prev = byUrl.get(canonKey);
    if (!prev || normalized.content.length > prev.content.length) {
      byUrl.set(canonKey, normalized);
    }
  }

  const sorted = Array.from(byUrl.values()).sort((a, b) => {
    const pa = SOURCE_PRIORITY[a.sourceType] || 1;
    const pb = SOURCE_PRIORITY[b.sourceType] || 1;
    if (pb !== pa) return pb - pa;

    const ta = Date.parse(a.updatedAt || a.publishedAt || "") || 0;
    const tb = Date.parse(b.updatedAt || b.publishedAt || "") || 0;
    return tb - ta;
  });

  return sorted.slice(0, maxCount);
}
