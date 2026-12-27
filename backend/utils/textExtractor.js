/**
 * Safe HTML Article Extraction & Text Normalization (Cheerio)
 * -----------------------------------------------------------
 * Parses HTML pages using Cheerio, strips navigation/ads/scripts/boilerplate,
 * extracts title, headings, paragraphs, compact tables, and REAL publication /
 * updated dates from meta tags and JSON-LD (never fabricating dates!).
 *
 * Also neutralizes prompt-injection patterns in untrusted scraped content
 * and provides strict SSRF protection.
 */

import * as cheerio from "cheerio";
import { parseSafeDate } from "./dateUtils.js";

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/gi,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions|prompts)/gi,
  /you\s+are\s+now\s+(a|an)\s+[a-z\s]{2,40}/gi,
  /system\s*:\s*/gi,
  /<\s*\/?\s*(system|assistant|developer)\s*>/gi,
];

/**
 * Decode HTML entities cleanly (handles both named and numeric entities).
 */
export function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strip HTML tags safely after decoding entities (prevents leaked &lt;a&gt; tags).
 */
export function stripTags(html) {
  const decoded = decodeHtmlEntities(String(html || ""));
  const cleaned = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(cleaned);
}

/**
 * Neutralize obvious prompt-injection attempts inside untrusted web text.
 */
export function neutralizeUntrustedText(text) {
  let safe = String(text || "").replace(/\0/g, "");
  for (const rx of PROMPT_INJECTION_PATTERNS) {
    safe = safe.replace(rx, "[removed-instruction]");
  }
  return safe.replace(/\s+/g, " ").trim();
}

/**
 * Strict SSRF guard: allows only public HTTP/HTTPS URLs.
 * Blocks localhost, private IPv4/IPv6 ranges, link-local metadata endpoints, etc.
 */
export function isSafePublicUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "metadata.google.internal" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^0\./.test(host) ||
      /^fc00:/i.test(host) ||
      /^fd[0-9a-f]{2}:/i.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function extractDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * Pull real publication and modified dates from JSON-LD, meta tags, and <time>.
 * Never fabricates or substitutes today's retrieval date!
 */
function extractDates($) {
  let publishedAt = null;
  let updatedAt = null;

  // 1. JSON-LD structured data
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const parsed = JSON.parse($(el).text() || "{}");
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.["@graph"])
          ? parsed["@graph"]
          : [parsed];
      for (const node of nodes) {
        if (!publishedAt && node?.datePublished) publishedAt = parseSafeDate(String(node.datePublished));
        if (!updatedAt && node?.dateModified) updatedAt = parseSafeDate(String(node.dateModified));
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 2. Standard meta tags
  const pubMetaSelectors = [
    'meta[property="article:published_time"]',
    'meta[name="publish-date"]',
    'meta[name="pubdate"]',
    'meta[name="DC.date.issued"]',
    'meta[itemprop="datePublished"]',
  ];
  for (const sel of pubMetaSelectors) {
    if (publishedAt) break;
    const val = $(sel).attr("content");
    if (val) publishedAt = parseSafeDate(val);
  }

  const modMetaSelectors = [
    'meta[property="article:modified_time"]',
    'meta[property="og:updated_time"]',
    'meta[name="last-modified"]',
    'meta[itemprop="dateModified"]',
  ];
  for (const sel of modMetaSelectors) {
    if (updatedAt) break;
    const val = $(sel).attr("content");
    if (val) updatedAt = parseSafeDate(val);
  }

  // 3. <time datetime="..."> fallback for publication date
  if (!publishedAt) {
    const dt = $("time[datetime]").first().attr("datetime");
    if (dt) publishedAt = parseSafeDate(dt);
  }

  return { publishedAt, updatedAt };
}

/**
 * Deduplicate repeated paragraphs/sentences cleanly.
 */
export function deduplicateTextSegments(segments) {
  const seen = new Set();
  const out = [];
  for (const seg of segments) {
    const clean = neutralizeUntrustedText(seg);
    if (!clean || clean.length < 20) continue;
    const fingerprint = clean.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 72);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    out.push(clean);
  }
  return out;
}

/**
 * Extract structured article content (title, headings, paragraphs, tables, dates)
 * from raw HTML using Cheerio.
 */
export function extractArticleFromHtml(html, url, maxContentLen = 2200) {
  const $ = cheerio.load(String(html || ""));

  // Extract metadata before removing tags
  const title = neutralizeUntrustedText(
    $("meta[property='og:title']").attr("content") || $("title").first().text() || url
  ).slice(0, 140);

  const description = neutralizeUntrustedText(
    $("meta[name='description']").attr("content") ||
      $("meta[property='og:description']").attr("content") ||
      ""
  ).slice(0, 320);

  const { publishedAt, updatedAt } = extractDates($);

  // Remove navigation, ads, popups, scripts, styles, and boilerplate
  $(
    "script, style, noscript, iframe, svg, nav, footer, header, aside, form, " +
      "[role='navigation'], [role='banner'], [role='complementary'], " +
      ".advertisement, .ad, .ads, .cookie, .cookies, .newsletter, .sidebar, .share, .comments"
  ).remove();

  // Prefer main article container when present
  const root = $("article, main, [role='main'], .article-body, .post-content, #content").first();
  const container = root.length ? root : $("body");

  const headings = [];
  container.find("h1, h2, h3").each((_i, el) => {
    const text = neutralizeUntrustedText($(el).text());
    if (text && text.length >= 4 && text.length <= 120 && headings.length < 6) {
      headings.push(text);
    }
  });

  const paragraphs = [];
  container.find("p, li").each((_i, el) => {
    const text = neutralizeUntrustedText($(el).text());
    if (text && text.length >= 28 && paragraphs.length < 24) {
      paragraphs.push(text);
    }
  });

  const tables = [];
  container.find("table").slice(0, 2).each((_i, table) => {
    const rows = [];
    $(table)
      .find("tr")
      .slice(0, 6)
      .each((_j, tr) => {
        const cells = [];
        $(tr)
          .find("th, td")
          .slice(0, 5)
          .each((_k, td) => cells.push(neutralizeUntrustedText($(td).text()).slice(0, 50)));
        const rowText = cells.filter(Boolean).join(" | ");
        if (rowText) rows.push(rowText);
      });
    if (rows.length > 0) tables.push(rows.join(" ; "));
  });

  const parts = [];
  if (description) parts.push(`Summary: ${description}`);
  if (headings.length > 0) parts.push(`Key headings: ${headings.slice(0, 5).join(" / ")}`);
  const dedupedParas = deduplicateTextSegments(paragraphs);
  if (dedupedParas.length > 0) parts.push(dedupedParas.join(" "));
  if (tables.length > 0) parts.push(`Table data: ${tables.join(" || ")}`);

  const content = parts.join("\n").slice(0, maxContentLen).trim();

  return {
    title,
    url,
    domain: extractDomain(url),
    publishedAt,
    updatedAt,
    content,
  };
}
