/**
 * Real-Time Data & Lightweight Web Scraping Service
 * -------------------------------------------------
 * Provides JARVIS AI with accurate, real-world, live context:
 *   1. Exact Date & Time (UTC, user's local timezone, and requested world cities)
 *   2. Live Weather via Open-Meteo (temperature, humidity, wind, condition)
 *   3. Live Crypto Prices via CoinGecko (BTC, ETH, SOL, DOGE, etc.)
 *   4. Live Currency Exchange Rates via open.er-api.com (USD, INR, EUR, GBP, etc.)
 *   5. Live News Headlines via Google News RSS XML
 *   6. Web Search via DuckDuckGo HTML (+ Lite fallback) & Wikipedia REST API
 *   7. Direct URL Page Scraper with SSRF protection
 *
 * Uses zero headless-browser binaries so it stays fast locally and well inside
 * Vercel's 250 MB serverless bundle limit.
 */

const DEFAULT_TIMEOUT_MS = 4500;
const CACHE_TTL_MS = 60 * 1000; // 60s short cache for snappy repeat queries
const MAX_CACHE_ENTRIES = 80;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/i;
const REALTIME_TRIGGER = /\b(today|tomorrow|yesterday|now|current|currently|latest|news|recent|weather|temperature|forecast|rain|humidity|price|stock|crypto|bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|score|match|live|release|released|update|who is|what happened|trending|rate|exchange|convert|dollar|rupee|euro|pound|yen|inr|usd|eur|gbp|jpy|time in|date in|day is it|what day|what date|what time|this week|this month|this year|2025|2026|2027|headline|breaking)\b/i;

// Common world cities / countries mapped to IANA timezones for instant exact answers
const CITY_TIMEZONES = {
  india: "Asia/Kolkata",
  chennai: "Asia/Kolkata",
  mumbai: "Asia/Kolkata",
  delhi: "Asia/Kolkata",
  "new delhi": "Asia/Kolkata",
  bengaluru: "Asia/Kolkata",
  bangalore: "Asia/Kolkata",
  hyderabad: "Asia/Kolkata",
  kolkata: "Asia/Kolkata",
  ist: "Asia/Kolkata",
  tokyo: "Asia/Tokyo",
  japan: "Asia/Tokyo",
  seoul: "Asia/Seoul",
  korea: "Asia/Seoul",
  singapore: "Asia/Singapore",
  dubai: "Asia/Dubai",
  uae: "Asia/Dubai",
  london: "Europe/London",
  uk: "Europe/London",
  paris: "Europe/Paris",
  france: "Europe/Paris",
  berlin: "Europe/Berlin",
  germany: "Europe/Berlin",
  "new york": "America/New_York",
  nyc: "America/New_York",
  est: "America/New_York",
  "los angeles": "America/Los_Angeles",
  california: "America/Los_Angeles",
  pst: "America/Los_Angeles",
  chicago: "America/Chicago",
  usa: "America/New_York",
  toronto: "America/Toronto",
  canada: "America/Toronto",
  sydney: "Australia/Sydney",
  australia: "Australia/Sydney",
  china: "Asia/Shanghai",
  beijing: "Asia/Shanghai",
  shanghai: "Asia/Shanghai",
  "hong kong": "Asia/Hong_Kong",
  bangkok: "Asia/Bangkok",
  thailand: "Asia/Bangkok",
  moscow: "Europe/Moscow",
  russia: "Europe/Moscow",
  brazil: "America/Sao_Paulo",
  utc: "UTC",
  gmt: "UTC",
};

const WEATHER_CODES = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

const CRYPTO_ALIASES = [
  { id: "bitcoin", symbol: "BTC", pattern: /\b(bitcoin|btc)\b/i },
  { id: "ethereum", symbol: "ETH", pattern: /\b(ethereum|eth)\b/i },
  { id: "solana", symbol: "SOL", pattern: /\b(solana|sol)\b/i },
  { id: "dogecoin", symbol: "DOGE", pattern: /\b(dogecoin|doge)\b/i },
  { id: "ripple", symbol: "XRP", pattern: /\b(ripple|xrp)\b/i },
  { id: "cardano", symbol: "ADA", pattern: /\b(cardano|ada)\b/i },
  { id: "binancecoin", symbol: "BNB", pattern: /\b(binance|bnb)\b/i },
];

const CURRENCY_ALIASES = [
  { code: "USD", pattern: /\b(usd|dollar|dollars|\$)\b/i },
  { code: "INR", pattern: /\b(inr|rupee|rupees|₹)\b/i },
  { code: "EUR", pattern: /\b(eur|euro|euros|€)\b/i },
  { code: "GBP", pattern: /\b(gbp|pound|pounds|£)\b/i },
  { code: "JPY", pattern: /\b(jpy|yen|¥)\b/i },
  { code: "AED", pattern: /\b(aed|dirham)\b/i },
  { code: "AUD", pattern: /\b(aud)\b/i },
  { code: "CAD", pattern: /\b(cad)\b/i },
  { code: "SGD", pattern: /\b(sgd)\b/i },
];

// Simple bounded TTL cache
const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs = CACHE_TTL_MS) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

// ============================================================================
// Core HTML & Security Helpers
// ============================================================================

function decodeHtmlEntities(str) {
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

function stripTags(html) {
  const decoded = decodeHtmlEntities(String(html || ""));
  const cleaned = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(cleaned);
}

/**
 * SSRF protection: allow only public HTTP/HTTPS hosts (block localhost & private IPs).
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
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^0\./.test(host) ||
      /^fc00:/i.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        ...headers,
      },
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 1. Live Real-World Date & Time Resolver
// ============================================================================

function formatInTimeZone(date, timeZone) {
  return date.toLocaleString("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function formatDateOnlyInTimeZone(date, timeZone) {
  return date.toLocaleDateString("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatIsoDateInTimeZone(date, timeZone) {
  // en-CA yields YYYY-MM-DD cleanly across Node versions
  return date.toLocaleDateString("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function buildCalendarAnchors(now, timeZone) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const weekday = now.toLocaleDateString("en-US", { timeZone, weekday: "long" });
  const month = now.toLocaleDateString("en-US", { timeZone, month: "long" });
  const year = now.toLocaleDateString("en-US", { timeZone, year: "numeric" });
  const yesterday = new Date(now.getTime() - DAY_MS);
  const tomorrow = new Date(now.getTime() + DAY_MS);
  const dayAfterTomorrow = new Date(now.getTime() + 2 * DAY_MS);

  return {
    weekday,
    month,
    year,
    isoDate: formatIsoDateInTimeZone(now, timeZone),
    today: formatDateOnlyInTimeZone(now, timeZone),
    yesterday: formatDateOnlyInTimeZone(yesterday, timeZone),
    tomorrow: formatDateOnlyInTimeZone(tomorrow, timeZone),
    dayAfterTomorrow: formatDateOnlyInTimeZone(dayAfterTomorrow, timeZone),
  };
}

function detectRequestedWorldZones(prompt) {
  const lower = String(prompt || "").toLowerCase();
  if (!/\b(time|date|day|clock|today|tomorrow|yesterday)\b/.test(lower)) return [];

  const found = [];
  const seenZones = new Set();
  for (const [label, tz] of Object.entries(CITY_TIMEZONES)) {
    const pattern = new RegExp(`\\b${label.replace(/\s+/g, "\\s+")}\\b`, "i");
    if (pattern.test(lower) && !seenZones.has(tz)) {
      seenZones.add(tz);
      found.push({ label: label.toUpperCase(), timeZone: tz });
      if (found.length >= 3) break;
    }
  }
  return found;
}

/**
 * Returns structured current time data (useful for both AI prompts and GET /api/live/time).
 */
export function getLiveTimeSnapshot(clientTimeZone = "", prompt = "") {
  const now = new Date();
  const utc = formatInTimeZone(now, "UTC");
  let local = null;
  let resolvedZone = "UTC";

  if (clientTimeZone && typeof clientTimeZone === "string" && clientTimeZone.length <= 64) {
    try {
      local = formatInTimeZone(now, clientTimeZone);
      resolvedZone = clientTimeZone;
    } catch {
      local = null;
    }
  }

  const worldZones = detectRequestedWorldZones(prompt).map((z) => ({
    label: z.label,
    timeZone: z.timeZone,
    formatted: formatInTimeZone(now, z.timeZone),
  }));

  const calendar = buildCalendarAnchors(now, resolvedZone);

  return {
    iso: now.toISOString(),
    unix: Math.floor(now.getTime() / 1000),
    utc: `${utc} UTC`,
    localTimeZone: resolvedZone,
    local: local || `${utc} UTC`,
    calendar,
    worldZones,
  };
}

/**
 * Build an exact, grounded real-world Date, Day & Time calendar block for the AI system prompt.
 * Precomputing relative days prevents the LLM from guessing dates or falling back to an old cutoff.
 */
export function buildLiveTimeContext(clientTimeZone = "", clientLocalTime = "", prompt = "") {
  const snap = getLiveTimeSnapshot(clientTimeZone, prompt);
  const { calendar } = snap;

  const lines = [
    "LIVE REAL-WORLD CALENDAR & CLOCK (100% AUTHORITATIVE — OVERRIDES YOUR TRAINING CUTOFF):",
    `- Current Day of Week: ${calendar.weekday}`,
    `- Today's Full Date: ${calendar.today} (${calendar.isoDate})`,
    `- Current Month / Year: ${calendar.month} ${calendar.year}`,
    `- Current Exact Time (${snap.localTimeZone}): ${snap.local}`,
    `- Current UTC: ${snap.utc} (${snap.iso})`,
    `- Yesterday Was: ${calendar.yesterday}`,
    `- Tomorrow Will Be: ${calendar.tomorrow}`,
    `- Day After Tomorrow: ${calendar.dayAfterTomorrow}`,
  ];

  if (snap.localTimeZone === "UTC" && clientLocalTime) {
    lines.push(`- Browser Local Time Hint: ${String(clientLocalTime).slice(0, 80)}`);
  }

  for (const wz of snap.worldZones) {
    lines.push(`- Requested Location (${wz.label} / ${wz.timeZone}): ${wz.formatted}`);
  }

  lines.push(
    "STRICT DATE/DAY RULES:",
    `- If asked "current day", "what day is it", or "today's day", answer directly: "Today is ${calendar.today}."`,
    "- Never claim you lack access to real-time date/time and never mention an outdated training cutoff year.",
    "- Use the exact yesterday/tomorrow/day-after-tomorrow values above without recalculating them incorrectly."
  );

  return lines.join("\n");
}

// ============================================================================
// 2. Live Weather Scraper (Open-Meteo — Free, No API Key)
// ============================================================================

function extractWeatherCity(prompt, fallbackLocation = "") {
  const text = String(prompt || "").trim();
  const match = text.match(/\b(?:weather|temperature|forecast|climate|rain)\s+(?:in|at|for|of)\s+([a-zA-Z\s,.-]{2,40})/i);
  if (match) {
    const cleaned = match[1]
      .replace(/\b(today|tomorrow|now|right now|currently|please|this week)\b.*$/i, "")
      .replace(/[?.!,]+$/, "")
      .trim();
    if (cleaned.length >= 2) return cleaned;
  }
  const cleanFallback = String(fallbackLocation || "").split(",")[0].trim();
  return cleanFallback.length >= 2 ? cleanFallback : "";
}

async function fetchLiveWeather(city) {
  if (!city) return null;
  const cacheKey = `weather:${city.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const geoRes = await fetchWithTimeout(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      3800
    );
    if (!geoRes.ok) return null;
    const geo = await geoRes.json();
    const place = geo?.results?.[0];
    if (!place) return null;

    const wxRes = await fetchWithTimeout(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`,
      3800
    );
    if (!wxRes.ok) return null;
    const wx = await wxRes.json();
    const c = wx?.current;
    if (!c) return null;

    const condition = WEATHER_CODES[c.weather_code] || "Current conditions";
    const placeName = [place.name, place.country].filter(Boolean).join(", ");
    const high = wx?.daily?.temperature_2m_max?.[0];
    const low = wx?.daily?.temperature_2m_min?.[0];

    const summary = [
      `LIVE WEATHER (${placeName}):`,
      `- Condition: ${condition}`,
      `- Temperature: ${c.temperature_2m}°C (feels like ${c.apparent_temperature}°C)`,
      `- Humidity: ${c.relative_humidity_2m}% | Wind: ${c.wind_speed_10m} km/h`,
      ...(high !== undefined && low !== undefined ? [`- Today's Range: ${low}°C – ${high}°C`] : []),
      `- Observed at: ${c.time} (${wx.timezone || "local"})`,
    ].join("\n");

    const result = {
      contextText: summary,
      sources: [{ title: `Open-Meteo Weather: ${placeName}`, url: `https://open-meteo.com/` }],
    };
    setCached(cacheKey, result, 120 * 1000);
    return result;
  } catch {
    return null;
  }
}

// ============================================================================
// 3. Live Crypto Prices (CoinGecko — Free, No API Key)
// ============================================================================

async function fetchLiveCrypto(prompt) {
  const matched = CRYPTO_ALIASES.filter((c) => c.pattern.test(prompt));
  if (matched.length === 0) return null;

  const ids = matched.map((c) => c.id).join(",");
  const cacheKey = `crypto:${ids}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetchWithTimeout(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd,inr&include_24hr_change=true`,
      3800
    );
    if (!res.ok) return null;
    const data = await res.json();

    const lines = ["LIVE CRYPTOCURRENCY PRICES (CoinGecko):"];
    let foundAny = false;
    for (const coin of matched) {
      const entry = data?.[coin.id];
      if (!entry) continue;
      foundAny = true;
      const change = typeof entry.usd_24h_change === "number"
        ? ` (${entry.usd_24h_change >= 0 ? "+" : ""}${entry.usd_24h_change.toFixed(2)}% 24h)`
        : "";
      const usd = entry.usd !== undefined ? `$${Number(entry.usd).toLocaleString("en-US")}` : "N/A";
      const inr = entry.inr !== undefined ? `₹${Number(entry.inr).toLocaleString("en-IN")}` : "N/A";
      lines.push(`- ${coin.id.toUpperCase()} (${coin.symbol}): ${usd} | ${inr}${change}`);
    }
    if (!foundAny) return null;

    const result = {
      contextText: lines.join("\n"),
      sources: [{ title: "CoinGecko Live Prices", url: "https://www.coingecko.com/" }],
    };
    setCached(cacheKey, result, 60 * 1000);
    return result;
  } catch {
    return null;
  }
}

// ============================================================================
// 4. Live Currency Exchange Rates (open.er-api.com — Free, No API Key)
// ============================================================================

async function fetchExchangeRates(prompt) {
  const lower = String(prompt || "").toLowerCase();
  if (!/\b(exchange|rate|convert|worth|currency|usd|inr|eur|gbp|jpy|rupee|dollar|euro|pound)\b/.test(lower)) {
    return null;
  }

  const mentioned = CURRENCY_ALIASES.filter((c) => c.pattern.test(prompt)).map((c) => c.code);
  if (mentioned.length < 2 && !/\b(exchange|rate|convert|currency)\b/.test(lower)) {
    return null;
  }

  const cacheKey = "fx:USD";
  let ratesData = getCached(cacheKey);

  if (!ratesData) {
    try {
      const res = await fetchWithTimeout("https://open.er-api.com/v6/latest/USD", 3800);
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.result !== "success" || !json?.rates) return null;
      ratesData = { rates: json.rates, updated: json.time_last_update_utc || new Date().toUTCString() };
      setCached(cacheKey, ratesData, 10 * 60 * 1000);
    } catch {
      return null;
    }
  }

  const displayCodes = mentioned.length >= 2 ? mentioned : ["USD", "INR", "EUR", "GBP", "JPY"];
  const uniqueCodes = Array.from(new Set(displayCodes));
  const lines = [`LIVE CURRENCY EXCHANGE RATES (Base: 1 USD, updated ${ratesData.updated}):`];
  for (const code of uniqueCodes) {
    if (code !== "USD" && ratesData.rates[code] !== undefined) {
      lines.push(`- 1 USD = ${Number(ratesData.rates[code]).toFixed(4)} ${code}`);
    }
  }
  if (lines.length === 1) return null;

  return {
    contextText: lines.join("\n"),
    sources: [{ title: "ExchangeRate-API Live Rates", url: "https://open.er-api.com/" }],
  };
}

// ============================================================================
// 5. Live Multi-Source News Scraper (Google News RSS + BBC World RSS)
// ============================================================================

const NEWS_TRIGGER = /\b(news|headlines|breaking|trending|what happened|what'?s happening|whats happening|going on|current events|current affairs|world right now|live updates?|today'?s updates?|updates? today|what is current|what'?s current|top stories|latest events?|major events?)\b/i;

function formatRelativeAge(pubDateStr) {
  const ts = Date.parse(pubDateStr);
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function extractNewsTopic(prompt) {
  const cleaned = String(prompt || "")
    .replace(
      /\b(latest|breaking|current|currently|today'?s|today|now|right now|recent|top|live|big|major|give me|show me|tell me|can you|please|what are|what is|what'?s|whats|happening|going on|world|around the world|in the world|news|headlines|stories|affairs|events?|updates?|about|on|for|in|of|the|me|us|right|a|an|is|are|it|short|crisp|quick|brief|fast|clear|clearly|exact|exactly|real|summary|summarize|list|bullet|points|lines|sentences|few|some|any|more|everything|anything|give|tell|show|explain)\b/gi,
      " "
    )
    .replace(/\b\d+\b/g, " ")
    .replace(/[?.!,:"'()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 100) : "";
}

function parseRssItems(xml, defaultSource, limit = 6) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;

  while ((m = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = m[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
    const srcMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const title = decodeHtmlEntities(titleMatch?.[1] || "").slice(0, 160);
    const url = decodeHtmlEntities(linkMatch?.[1] || "");
    const pubDate = decodeHtmlEntities(pubMatch?.[1] || "");
    const rawDesc = defaultSource === "Google News" ? "" : stripTags(descMatch?.[1] || "").slice(0, 220);
    const description = rawDesc && !title.includes(rawDesc.slice(0, 35)) ? rawDesc : "";
    const sourceName = decodeHtmlEntities(srcMatch?.[1] || defaultSource);

    if (title && isSafePublicUrl(url)) {
      const ts = Date.parse(pubDate);
      items.push({
        title,
        url,
        pubDate,
        age: formatRelativeAge(pubDate),
        ts: Number.isFinite(ts) ? ts : 0,
        description,
        sourceName,
      });
    }
  }
  return items;
}

async function fetchLiveRssFeed(url, defaultSource, limit = 6) {
  try {
    const res = await fetchWithTimeout(url, 4200);
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml, defaultSource, limit);
  } catch {
    return [];
  }
}

async function fetchLiveNews(prompt, options = {}) {
  const topic = extractNewsTopic(prompt);
  const isIndiaContext =
    /\b(india|indian|chennai|mumbai|delhi|bengaluru|bangalore|hyderabad|kolkata|tamil nadu|cricket|ipl|bjp|rupee)\b/i.test(prompt) ||
    (!topic && String(options.userTimezone || "").includes("Kolkata"));

  const regionParams = isIndiaContext ? "hl=en-IN&gl=IN&ceid=IN:en" : "hl=en-US&gl=US&ceid=US:en";
  const cacheKey = `news:${isIndiaContext ? "in" : "gl"}:${topic.toLowerCase() || "top"}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const googleUrl = topic
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&${regionParams}`
    : `https://news.google.com/rss?${regionParams}`;

  const feedPromises = [fetchLiveRssFeed(googleUrl, "Google News", 6)];

  // For general/world news, also fetch BBC World RSS in parallel for crisp descriptions
  if (!topic) {
    feedPromises.push(fetchLiveRssFeed("https://feeds.bbci.co.uk/news/world/rss.xml", "BBC World", 5));
  }

  const settled = await Promise.all(feedPromises);
  const combined = [];
  const seenTitles = new Set();

  for (const list of settled) {
    for (const item of list) {
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 48);
      if (seenTitles.has(normTitle)) continue;
      seenTitles.add(normTitle);
      combined.push(item);
    }
  }

  if (combined.length === 0) return null;

  // Sort newest first so truly breaking/current news appears at the top
  combined.sort((a, b) => b.ts - a.ts);
  const topItems = combined.slice(0, 7);

  const label = topic
    ? `LIVE NEWS HEADLINES (${topic})`
    : isIndiaContext
      ? "LIVE TOP HEADLINES (India & World — Right Now)"
      : "LIVE WORLD NEWS HEADLINES (Right Now)";

  const lines = [
    `${label}:`,
    ...topItems.map((it, i) => {
      const agePart = it.age ? `, ${it.age}` : it.pubDate ? `, ${it.pubDate}` : "";
      const descPart = it.description ? `\n    Summary: ${it.description}` : "";
      return `[${i + 1}] ${it.title} — ${it.sourceName}${agePart}${descPart}\n    URL: ${it.url}`;
    }),
  ];

  const result = {
    contextText: lines.join("\n"),
    sources: topItems.slice(0, 5).map(({ title, url }) => ({ title, url })),
  };
  setCached(cacheKey, result, 90 * 1000);
  return result;
}

// ============================================================================
// 6. Direct URL Page Scraper & Web Search (DuckDuckGo + Wikipedia)
// ============================================================================

async function scrapeDirectUrl(rawUrl) {
  if (!isSafePublicUrl(rawUrl)) return null;
  try {
    const res = await fetchWithTimeout(rawUrl, 5000);
    if (!res.ok) return null;
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).slice(0, 120) : rawUrl;
    const description = metaDescMatch ? decodeHtmlEntities(metaDescMatch[1]).slice(0, 300) : "";
    const bodyText = stripTags(html).slice(0, 2200);
    if (!bodyText && !description) return null;

    return {
      contextText: [
        `SCRAPED WEB PAGE (${rawUrl}):`,
        `Title: ${title}`,
        ...(description ? [`Description: ${description}`] : []),
        `Content excerpt: ${bodyText}`,
      ].join("\n"),
      sources: [{ title, url: rawUrl }],
    };
  } catch {
    return null;
  }
}

const CURRENT_FACT_TRIGGER = /\b(current|currently|who is|who's|incumbent|now|present|chief minister|cm of|prime minister|pm of|president of|governor of|minister of|ceo of|leader of|mayor of|chairman of|captain of|coach of|king of|pope|winner of|champion|owner of|latest|today|2026|2027)\b/i;

const INFOBOX_FIELDS = [
  "incumbent",
  "incumbent_since",
  "incumbentsince",
  "officeholder",
  "office_holder",
  "leader_name",
  "leader_name1",
  "ceo",
  "president",
  "prime_minister",
  "chief_minister",
  "governor",
  "chairperson",
  "chairman",
  "head_coach",
  "coach",
  "captain",
  "manager",
  "owner",
  "key_people",
  "term_start",
  "party",
  "status",
];

function cleanWikiMarkup(raw) {
  return decodeHtmlEntities(
    String(raw || "")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, " ")
      .replace(/<ref[^>]*\/>/gi, " ")
      .replace(/<br\s*\/?>/gi, ", ")
      .replace(/\{\{[^{}]*\}\}/g, " ")
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
      .replace(/'''?/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  ).slice(0, 160);
}

/**
 * Fetch live Wikipedia lead infobox fields (incumbent, since, CEO, leader, etc.)
 * + concise REST summary for a single Wikipedia article title.
 */
async function fetchWikipediaFact(articleTitle) {
  const cleanTitle = decodeURIComponent(String(articleTitle || "").replace(/_/g, " ")).trim();
  if (!cleanTitle) return null;
  const cacheKey = `wikifact:${cleanTitle.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const encoded = encodeURIComponent(cleanTitle.replace(/\s+/g, "_"));
  const [summaryRes, revRes] = await Promise.allSettled([
    fetchWithTimeout(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`, 3400, {
      "User-Agent": "JarvisAI/2.0 (live fact verification)",
    }),
    fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&rvsection=0&titles=${encoded}&format=json&formatversion=2`,
      3600,
      { "User-Agent": "JarvisAI/2.0 (live fact verification)" }
    ),
  ]);

  let summary = "";
  let pageUrl = `https://en.wikipedia.org/wiki/${encoded}`;
  if (summaryRes.status === "fulfilled" && summaryRes.value?.ok) {
    try {
      const json = await summaryRes.value.json();
      if (json?.extract) summary = String(json.extract).slice(0, 380);
      if (json?.content_urls?.desktop?.page) pageUrl = json.content_urls.desktop.page;
    } catch {}
  }

  const infoboxFacts = [];
  if (revRes.status === "fulfilled" && revRes.value?.ok) {
    try {
      const json = await revRes.value.json();
      const wikitext = json?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || "";
      if (wikitext) {
        const seen = new Set();
        for (const field of INFOBOX_FIELDS) {
          const rx = new RegExp(`^\\|\\s*${field}\\s*=\\s*(.+)$`, "im");
          const m = wikitext.match(rx);
          if (!m) continue;
          const val = cleanWikiMarkup(m[1]);
          if (val && !seen.has(field)) {
            seen.add(field);
            infoboxFacts.push(`${field}: ${val}`);
          }
          if (infoboxFacts.length >= 6) break;
        }
      }
    } catch {}
  }

  if (!summary && infoboxFacts.length === 0) return null;

  const lines = [`WIKIPEDIA LIVE (${cleanTitle}):`];
  if (infoboxFacts.length > 0) {
    lines.push(`- Infobox (current): ${infoboxFacts.join(" | ")}`);
  }
  if (summary) {
    lines.push(`- Summary: ${summary}`);
  }
  const result = { title: `${cleanTitle} - Wikipedia`, url: pageUrl, text: lines.join("\n") };
  setCached(cacheKey, result, 180 * 1000);
  return result;
}

async function searchDuckDuckGo(query) {
  const endpoints = [
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query.slice(0, 180))}`,
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query.slice(0, 180))}`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, 4000);
      if (!res.ok) continue;
      const html = await res.text();

      const results = [];
      const linkRegex = /<a[^>]*class="(?:result__a|result-link)"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippets = [...html.matchAll(/class="(?:result__snippet|result-snippet)"[^>]*>([\s\S]*?)<\/(?:a|div|span|td)>/gi)]
        .map((m) => stripTags(m[1]).slice(0, 280));

      let match;
      let idx = 0;
      while ((match = linkRegex.exec(html)) !== null && results.length < 4) {
        let href = decodeHtmlEntities(match[1]);
        const uddg = href.match(/[?&]uddg=([^&]+)/);
        if (uddg) {
          try { href = decodeURIComponent(uddg[1]); } catch {}
        }
        const title = stripTags(match[2]).slice(0, 120);
        const snippet = snippets[idx] || "";
        idx++;
        if (title && isSafePublicUrl(href)) {
          results.push({ title, url: href, snippet });
        }
      }

      if (results.length > 0) return results;
    } catch {
      continue;
    }
  }
  return [];
}

async function searchWikipediaSummary(query) {
  try {
    const cleaned = query
      .replace(/\b(who is|who's|what is|tell me|current|currently|the|right now|today)\b/gi, " ")
      .replace(/[?.!]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent((cleaned || query).slice(0, 120))}&limit=2&format=json`;
    const res = await fetchWithTimeout(searchUrl, 3200, {
      "User-Agent": "JarvisAI/2.0 (live fact verification)",
    });
    if (!res.ok) return [];
    const data = await res.json();
    const titles = Array.isArray(data?.[1]) ? data[1] : [];
    if (!titles.length) return [];

    const facts = await Promise.all(titles.slice(0, 2).map((t) => fetchWikipediaFact(t)));
    return facts.filter(Boolean).map((f) => ({
      title: f.title,
      url: f.url,
      snippet: f.text,
    }));
  } catch {
    return [];
  }
}

/**
 * Run DuckDuckGo search + automatically pull live Wikipedia infobox/summary
 * for up to 2 Wikipedia articles in the results so officeholders & current facts
 * are verified directly from primary structured live data.
 */
async function fetchCrossVerifiedWebFacts(query) {
  let results = await searchDuckDuckGo(query);
  const wikiTitles = [];
  const seenWiki = new Set();

  for (const r of results) {
    const wm = r.url.match(/^https?:\/\/en\.wikipedia\.org\/wiki\/([^#?]+)/i);
    if (wm && !seenWiki.has(wm[1].toLowerCase())) {
      seenWiki.add(wm[1].toLowerCase());
      wikiTitles.push(wm[1]);
      if (wikiTitles.length >= 2) break;
    }
  }

  let wikiFacts = [];
  if (wikiTitles.length > 0) {
    wikiFacts = (await Promise.all(wikiTitles.map((t) => fetchWikipediaFact(t)))).filter(Boolean);
  } else if (results.length === 0) {
    const fallback = await searchWikipediaSummary(query);
    if (fallback.length === 0) return null;
    results = fallback;
  }

  const blocks = [];
  const sources = [];

  if (wikiFacts.length > 0) {
    blocks.push(...wikiFacts.map((f) => f.text));
    wikiFacts.forEach((f) => sources.push({ title: f.title, url: f.url }));
  }

  if (results.length > 0) {
    blocks.push(
      `LIVE WEB SEARCH RESULTS:\n${results
        .map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}${r.snippet ? `\nSnippet: ${r.snippet}` : ""}`)
        .join("\n\n")}`
    );
    results.forEach((r) => sources.push({ title: r.title, url: r.url }));
  }

  if (blocks.length === 0) return null;
  return {
    contextText: blocks.join("\n\n"),
    sources,
  };
}

function isPureDateTimeQuery(prompt) {
  return /^(what('?s| is) (the )?(current |today'?s )?(date|time|day|weekday|month|year)( in [a-z\s]+)?|current (day|date|time|weekday|month|year)|today'?s (day|date|weekday)|today day|today date|today|yesterday|tomorrow|day after tomorrow|what day is (it|today|tomorrow|yesterday)|what year is it|what month is it|time now|time in [a-z\s]+|date now|date today|day today)\??$/i.test(
    String(prompt || "").trim()
  );
}

// ============================================================================
// Orchestrator — Runs Matching Live Scrapers in Parallel
// ============================================================================

/**
 * Gather all relevant live real-world context for a user prompt.
 * Never throws; returns `{ contextText, sources, usedWebSearch, categories }`.
 */
export async function gatherWebContext(prompt, options = {}) {
  const text = String(prompt || "").trim();
  if (!text || text.length < 3 || isPureDateTimeQuery(text)) {
    return { contextText: "", sources: [], usedWebSearch: false, categories: [] };
  }

  const tasks = [];
  const categories = [];

  // 1. Explicit URL scraping
  const urlMatch = text.match(URL_REGEX);
  if (urlMatch) {
    categories.push("url_scrape");
    tasks.push(scrapeDirectUrl(urlMatch[0]));
  }

  // 2. Live Weather
  if (/\b(weather|temperature|forecast|humidity|rain)\b/i.test(text)) {
    const city = extractWeatherCity(text, options.userLocation);
    if (city) {
      categories.push("weather");
      tasks.push(fetchLiveWeather(city));
    }
  }

  // 3. Live Crypto Prices
  if (CRYPTO_ALIASES.some((c) => c.pattern.test(text))) {
    categories.push("crypto");
    tasks.push(fetchLiveCrypto(text));
  }

  // 4. Live Currency Exchange Rates
  if (/\b(exchange|rate|convert|currency)\b/i.test(text) || CURRENCY_ALIASES.filter((c) => c.pattern.test(text)).length >= 2) {
    categories.push("exchange_rates");
    tasks.push(fetchExchangeRates(text));
  }

  // 5. Live Multi-Source News (Google News RSS + BBC World RSS)
  // Also run in parallel for ANY "who is / current / officeholder" question so breaking changes are cross-checked!
  const isCurrentFactQuery = !urlMatch && CURRENT_FACT_TRIGGER.test(text);
  const shouldFetchNews = NEWS_TRIGGER.test(text) || isCurrentFactQuery;
  if (shouldFetchNews) {
    categories.push("news_rss");
    tasks.push(fetchLiveNews(text, options));
  }

  // 6. Cross-Verified Web Search + Live Wikipedia Infobox/Summary
  const needsGeneralSearch =
    !urlMatch &&
    (isCurrentFactQuery || (REALTIME_TRIGGER.test(text) && !categories.includes("weather") && !categories.includes("crypto") && !categories.includes("exchange_rates")));

  if (needsGeneralSearch) {
    categories.push("web_search");
    tasks.push(fetchCrossVerifiedWebFacts(text));
  }

  if (tasks.length === 0) {
    return { contextText: "", sources: [], usedWebSearch: false, categories: [] };
  }

  const settled = await Promise.allSettled(tasks);
  const contextBlocks = [];
  const sources = [];
  const seenUrls = new Set();

  for (const outcome of settled) {
    if (outcome.status !== "fulfilled" || !outcome.value) continue;
    if (outcome.value.contextText) contextBlocks.push(outcome.value.contextText);
    for (const src of outcome.value.sources || []) {
      if (src?.url && !seenUrls.has(src.url)) {
        seenUrls.add(src.url);
        sources.push(src);
      }
    }
  }

  const contextHeader = contextBlocks.length > 0
    ? "CROSS-VERIFIED LIVE REAL-WORLD DATA (COMPARE ALL SOURCES & TRUST THE MOST RECENT FACTS OVER YOUR TRAINING MEMORY):\n\n"
    : "";

  return {
    contextText: contextHeader + contextBlocks.join("\n\n"),
    sources: sources.slice(0, 6),
    usedWebSearch: contextBlocks.length > 0,
    categories,
  };
}
