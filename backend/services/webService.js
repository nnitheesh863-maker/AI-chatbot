/**
 * Real-World Date/Time & Lightweight Web Scraping Service
 * -------------------------------------------------------
 * Gives JARVIS AI accurate real-world date, time, and live web search/page
 * context without bundling heavy headless Chromium binaries (works smoothly
 * on both local Node.js and Vercel's 250MB serverless limit).
 */

const WEB_TIMEOUT_MS = 4500;
const USER_AGENT = "Mozilla/5.0 (compatible; JarvisAI/2.0; +https://github.com/)";

const REALTIME_TRIGGER = /\b(today|tomorrow|yesterday|now|current|currently|latest|news|recent|weather|temperature|forecast|price|stock|crypto|bitcoin|btc|eth|score|match|live|release|released|update|who is|what happened|trending|rate|exchange|dollar|rupee|inr|usd|time in|date in|day is it|what day|what date|what time|this week|this month|this year|2025|2026|2027|headline)\b/i;

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/i;

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );
}

/**
 * Basic SSRF protection: reject localhost, private networks, and non-HTTP(S) URLs.
 */
function isSafePublicUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^0\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Build an exact, grounded real-world Date & Time block for the system prompt.
 */
export function buildLiveTimeContext(clientTimeZone = "", clientLocalTime = "") {
  const now = new Date();
  const utcFormatted = now.toLocaleString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  const lines = [
    `LIVE REAL-WORLD DATE & TIME:`,
    `- Current UTC: ${utcFormatted} UTC (${now.toISOString()})`,
  ];

  // Attempt formatting directly in the user's IANA timezone (e.g. "Asia/Kolkata")
  if (clientTimeZone && typeof clientTimeZone === "string" && clientTimeZone.length <= 64) {
    try {
      const localFormatted = now.toLocaleString("en-US", {
        timeZone: clientTimeZone,
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      });
      lines.push(`- User Local Time (${clientTimeZone}): ${localFormatted}`);
    } catch {
      if (clientLocalTime) lines.push(`- User Local Time: ${String(clientLocalTime).slice(0, 80)}`);
    }
  } else if (clientLocalTime) {
    lines.push(`- User Local Time: ${String(clientLocalTime).slice(0, 80)}`);
  }

  lines.push("Use this exact date and time whenever the user asks about today, now, yesterday, tomorrow, or the current year.");
  return lines.join("\n");
}

function shouldRunWebSearch(prompt) {
  const text = String(prompt || "").trim();
  if (!text || text.length < 4) return false;
  // Pure date/time questions don't need slow external scraping
  if (/^(what('?s| is) (the )?(current |today'?s )?(date|time|day)|today'?s date|current time|time now|what day is today)\??$/i.test(text)) {
    return false;
  }
  return URL_REGEX.test(text) || REALTIME_TRIGGER.test(text);
}

async function fetchWithTimeout(url, timeoutMs = WEB_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function scrapeDirectUrl(rawUrl) {
  if (!isSafePublicUrl(rawUrl)) return null;
  try {
    const res = await fetchWithTimeout(rawUrl);
    if (!res.ok) return null;
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).slice(0, 120) : rawUrl;
    const bodyText = stripTags(html).slice(0, 2200);
    if (!bodyText) return null;
    return {
      contextText: `SCRAPED WEB PAGE (${rawUrl}):\nTitle: ${title}\nContent excerpt: ${bodyText}`,
      sources: [{ title, url: rawUrl }],
    };
  } catch {
    return null;
  }
}

async function searchDuckDuckGo(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query.slice(0, 180))}`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    const html = await res.text();

    const results = [];
    const blockRegex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>)?/gi;
    let match;

    while ((match = blockRegex.exec(html)) !== null && results.length < 4) {
      let href = decodeHtmlEntities(match[1]);
      // Unwrap DuckDuckGo redirect URL (?uddg=...)
      const uddg = href.match(/[?&]uddg=([^&]+)/);
      if (uddg) {
        try { href = decodeURIComponent(uddg[1]); } catch {}
      }
      const title = stripTags(match[2]).slice(0, 120);
      const snippet = stripTags(match[3] || "").slice(0, 280);
      if (title && isSafePublicUrl(href)) {
        results.push({ title, url: href, snippet });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function searchWikipediaSummary(query) {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query.slice(0, 120))}&limit=2&format=json`;
    const res = await fetchWithTimeout(searchUrl, 3200);
    if (!res.ok) return [];
    const data = await res.json();
    const titles = Array.isArray(data?.[1]) ? data[1] : [];
    const urls = Array.isArray(data?.[3]) ? data[3] : [];
    if (!titles.length) return [];

    const summaryRes = await fetchWithTimeout(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titles[0])}`,
      3200
    );
    if (!summaryRes.ok) return [];
    const summary = await summaryRes.json();
    if (!summary?.extract) return [];
    return [{
      title: summary.title || titles[0],
      url: summary.content_urls?.desktop?.page || urls[0] || "https://en.wikipedia.org/",
      snippet: String(summary.extract).slice(0, 420),
    }];
  } catch {
    return [];
  }
}

/**
 * Gather live web context for a user prompt (URL scrape or web search).
 * Returns { contextText, sources, usedWebSearch }. Never throws.
 */
export async function gatherWebContext(prompt) {
  if (!shouldRunWebSearch(prompt)) {
    return { contextText: "", sources: [], usedWebSearch: false };
  }

  // 1. If the user pasted an explicit URL, scrape that page directly
  const urlMatch = String(prompt).match(URL_REGEX);
  if (urlMatch) {
    const scraped = await scrapeDirectUrl(urlMatch[0]);
    if (scraped) {
      return { ...scraped, usedWebSearch: true };
    }
  }

  // 2. Live search via DuckDuckGo HTML, falling back to Wikipedia REST API
  let results = await searchDuckDuckGo(prompt);
  if (results.length === 0) {
    results = await searchWikipediaSummary(prompt);
  }
  if (results.length === 0) {
    return { contextText: "", sources: [], usedWebSearch: false };
  }

  const formatted = results
    .map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}${r.snippet ? `\nSnippet: ${r.snippet}` : ""}`)
    .join("\n\n");

  return {
    contextText: `LIVE WEB SEARCH RESULTS (use these real-world facts when relevant and cite sources naturally):\n${formatted}`,
    sources: results.map(({ title, url }) => ({ title, url })),
    usedWebSearch: true,
  };
}
