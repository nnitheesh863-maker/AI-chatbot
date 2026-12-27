/**
 * Twelve Data Real-Time Market Data Service
 * -----------------------------------------
 * Fetches live real-time prices, quotes, forex exchange rates, commodities,
 * and historical 2021 vs current time-series bars from Twelve Data API.
 *
 * Security:
 *   - Reads TWELVEDATA_API_KEY strictly from backend environment variables.
 *   - Never exposes or logs the API key in responses or error messages.
 *   - Bounded TTL caching protects free-tier request limits (~8 req/min).
 */

import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSafeDate } from "../utils/dateUtils.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const BASE_URL = "https://api.twelvedata.com";
const REQUEST_TIMEOUT_MS = 5000;
const QUOTE_CACHE_TTL_MS = 60 * 1000;
const HISTORY_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

const cache = new Map();

function getApiKey() {
  return (process.env.TWELVEDATA_API_KEY || "").trim();
}

export function isTwelveDataConfigured() {
  const key = getApiKey();
  return Boolean(key && key !== "your_twelvedata_api_key_here");
}

function redactKey(text) {
  return String(text || "")
    .replace(/apikey=[^&\s"']+/gi, "apikey=[REDACTED]")
    .replace(/\b[0-9a-f]{32}\b/gi, "[REDACTED]");
}

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

// Well-known stocks, crypto, commodities, and indices for instant matching
const STOCK_ALIASES = [
  { symbol: "AAPL", label: "Apple (AAPL)", pattern: /\b(apple|aapl)\b/i },
  { symbol: "NVDA", label: "NVIDIA (NVDA)", pattern: /\b(nvidia|nvda)\b/i },
  { symbol: "MSFT", label: "Microsoft (MSFT)", pattern: /\b(microsoft|msft)\b/i },
  { symbol: "GOOGL", label: "Alphabet / Google (GOOGL)", pattern: /\b(google|alphabet|googl|goog)\b/i },
  { symbol: "AMZN", label: "Amazon (AMZN)", pattern: /\b(amazon|amzn)\b/i },
  { symbol: "META", label: "Meta Platforms (META)", pattern: /\b(meta stock|facebook stock|\$meta|\bmeta\b)/i },
  { symbol: "TSLA", label: "Tesla (TSLA)", pattern: /\b(tesla|tsla)\b/i },
  { symbol: "NFLX", label: "Netflix (NFLX)", pattern: /\b(netflix|nflx)\b/i },
  { symbol: "AMD", label: "AMD (AMD)", pattern: /\b(amd)\b/i },
  { symbol: "INTC", label: "Intel (INTC)", pattern: /\b(intel|intc)\b/i },
  { symbol: "ORCL", label: "Oracle (ORCL)", pattern: /\b(oracle|orcl)\b/i },
  { symbol: "IBM", label: "IBM (IBM)", pattern: /\b(ibm)\b/i },
  { symbol: "TCS", label: "TCS", pattern: /\b(tcs)\b/i },
  { symbol: "INFY", label: "Infosys (INFY)", pattern: /\b(infosys|infy)\b/i },
  { symbol: "SPY", label: "S&P 500 ETF (SPY)", pattern: /\b(s&p\s*500|spx|spy)\b/i },
  { symbol: "QQQ", label: "NASDAQ 100 ETF (QQQ)", pattern: /\b(nasdaq|ndx|qqq)\b/i },
];

const CRYPTO_PAIRS = [
  { symbol: "BTC/USD", label: "Bitcoin (BTC/USD)", pattern: /\b(bitcoin|btc)\b/i },
  { symbol: "ETH/USD", label: "Ethereum (ETH/USD)", pattern: /\b(ethereum|eth)\b/i },
  { symbol: "SOL/USD", label: "Solana (SOL/USD)", pattern: /\b(solana|sol)\b/i },
  { symbol: "DOGE/USD", label: "Dogecoin (DOGE/USD)", pattern: /\b(dogecoin|doge)\b/i },
  { symbol: "XRP/USD", label: "XRP (XRP/USD)", pattern: /\b(ripple|xrp)\b/i },
  { symbol: "BNB/USD", label: "BNB (BNB/USD)", pattern: /\b(binance|bnb)\b/i },
  { symbol: "ADA/USD", label: "Cardano (ADA/USD)", pattern: /\b(cardano|ada)\b/i },
];

const COMMODITY_PAIRS = [
  { symbol: "XAU/USD", label: "Gold Spot (XAU/USD)", pattern: /\b(gold|xau)\b/i },
  { symbol: "XAG/USD", label: "Silver Spot (XAG/USD)", pattern: /\b(silver|xag)\b/i },
  { symbol: "WTI/USD", label: "Crude Oil WTI (WTI/USD)", pattern: /\b(crude oil|oil price|wti)\b/i },
];

const CURRENCY_CODES = [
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

const TICKER_STOPWORDS = new Set([
  "WHAT", "WHEN", "WHERE", "WHO", "WHY", "HOW", "THE", "AND", "FOR", "NOW",
  "USD", "INR", "EUR", "GBP", "JPY", "AED", "AUD", "CAD", "SGD", "LIVE",
  "NEWS", "API", "AI", "ML", "CEO", "PM", "CM", "LTS", "ETF", "HTML", "CSS",
  "HTTP", "URL", "JSON", "PDF", "SVG", "BTC", "ETH", "SOL", "XRP", "BNB",
  "ADA", "DOGE", "XAU", "XAG", "WTI", "VS", "OF", "IN", "TO", "IS", "ARE",
  "TODAY", "PRICE", "STOCK", "RATE", "SHOW", "GIVE", "TELL", "COMPARE",
]);

async function callTwelveData(endpoint, params = {}, ttlMs = QUOTE_CACHE_TTL_MS) {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const qs = new URLSearchParams({ ...params, apikey: apiKey });
  const cacheKey = `td:${endpoint}?${new URLSearchParams(params).toString()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${BASE_URL}${endpoint}?${qs.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok || data?.status === "error" || (data?.code && Number(data.code) >= 400)) {
      console.error("[JARVIS TwelveData Error]", redactKey(`${endpoint} ${data?.code || res.status}: ${data?.message || "request failed"}`));
      return null;
    }
    setCached(cacheKey, data, ttlMs);
    return data;
  } catch (err) {
    console.error("[JARVIS TwelveData Network]", redactKey(`${endpoint}: ${err?.name || "error"}`));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function fmtNum(val, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function parseTwelveDataDate(data) {
  if (data?.timestamp && Number.isFinite(Number(data.timestamp))) {
    const d = new Date(Number(data.timestamp) * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (data?.datetime) {
    return parseSafeDate(data.datetime);
  }
  return null;
}

/**
 * Fetch a single real-time quote (falls back to /price if /quote lacks fields).
 */
export async function fetchMarketQuote(rawSymbol) {
  const symbol = String(rawSymbol || "").trim().toUpperCase().slice(0, 20);
  if (!symbol || !/^[A-Z0-9./:-]+$/.test(symbol)) return null;

  const data = await callTwelveData("/quote", { symbol }, QUOTE_CACHE_TTL_MS);
  if (data && (data.close || data.price)) {
    const price = data.close || data.price;
    const pct = Number(data.percent_change);
    return {
      symbol: data.symbol || symbol,
      name: data.name || symbol,
      exchange: data.exchange || "",
      currency: data.currency || "",
      price: Number(price),
      open: data.open ? Number(data.open) : null,
      high: data.high ? Number(data.high) : null,
      low: data.low ? Number(data.low) : null,
      previousClose: data.previous_close ? Number(data.previous_close) : null,
      percentChange: Number.isFinite(pct) ? pct : null,
      volume: data.volume ? Number(data.volume) : null,
      fiftyTwoWeekHigh: data.fifty_two_week?.high ? Number(data.fifty_two_week.high) : null,
      fiftyTwoWeekLow: data.fifty_two_week?.low ? Number(data.fifty_two_week.low) : null,
      isMarketOpen: typeof data.is_market_open === "boolean" ? data.is_market_open : null,
      asOf: parseTwelveDataDate(data),
    };
  }

  const priceOnly = await callTwelveData("/price", { symbol }, QUOTE_CACHE_TTL_MS);
  if (priceOnly?.price) {
    return {
      symbol,
      name: symbol,
      exchange: "",
      currency: "",
      price: Number(priceOnly.price),
      asOf: new Date().toISOString(),
    };
  }
  return null;
}

async function fetchFxPair(symbol) {
  const data = await callTwelveData("/exchange_rate", { symbol }, QUOTE_CACHE_TTL_MS);
  if (!data?.rate) return null;
  return {
    symbol: data.symbol || symbol,
    rate: Number(data.rate),
    asOf: parseTwelveDataDate(data),
  };
}

async function fetchHistorical2021Source(symbol, label) {
  const data = await callTwelveData(
    "/time_series",
    {
      symbol,
      interval: "1month",
      start_date: "2021-01-01",
      end_date: "2021-12-31",
      outputsize: "12",
    },
    HISTORY_CACHE_TTL_MS
  );
  if (!Array.isArray(data?.values) || data.values.length === 0) return null;
  const values = data.values;
  const earliest = values[values.length - 1];
  const latest = values[0];
  const closes = values.map((v) => Number(v.close)).filter(Number.isFinite);
  const low2021 = closes.length ? Math.min(...closes) : null;
  const high2021 = closes.length ? Math.max(...closes) : null;

  return {
    title: `Twelve Data 2021 History: ${label || symbol}`,
    url: `https://twelvedata.com/markets?symbol=${encodeURIComponent(symbol)}&range=2021`,
    domain: "api.twelvedata.com",
    publishedAt: parseSafeDate(latest.datetime),
    updatedAt: parseSafeDate(latest.datetime),
    sourceType: "live_data_api",
    content: [
      `Symbol: ${symbol}`,
      `2021 Monthly Close (${earliest.datetime}): ${fmtNum(earliest.close)}`,
      `Dec 2021 Close (${latest.datetime}): ${fmtNum(latest.close)}`,
      low2021 !== null && high2021 !== null ? `2021 Monthly Range: ${fmtNum(low2021)} – ${fmtNum(high2021)}` : "",
      `Bars: ${values.length} monthly closes`,
    ].filter(Boolean).join(" | "),
    _era: "historical",
  };
}

/**
 * Identify relevant stocks, crypto, commodities, and forex pairs in a prompt.
 */
export function detectMarketTargets(prompt) {
  const text = String(prompt || "");
  const quotes = [];
  const fxPairs = [];

  for (const item of COMMODITY_PAIRS) {
    if (item.pattern.test(text)) quotes.push(item);
  }
  for (const item of CRYPTO_PAIRS) {
    if (item.pattern.test(text)) quotes.push(item);
  }
  for (const item of STOCK_ALIASES) {
    if (item.pattern.test(text)) quotes.push(item);
  }

  // Explicit $TICKER (e.g. "$PLTR", "$SHOP") or uppercase ticker with stock cue
  const dollarTickers = [...text.matchAll(/\$([A-Z]{1,5})\b/g)].map((m) => m[1]);
  for (const sym of dollarTickers) {
    if (!quotes.some((q) => q.symbol === sym)) {
      quotes.push({ symbol: sym, label: sym });
    }
  }
  if (quotes.length === 0 && /\b(stock|share|shares|ticker|equity|price|market cap|quote)\b/i.test(text)) {
    const upperMatches = [...text.matchAll(/\b([A-Z]{2,5})\b/g)].map((m) => m[1]);
    for (const sym of upperMatches) {
      if (!TICKER_STOPWORDS.has(sym) && !quotes.some((q) => q.symbol === sym)) {
        quotes.push({ symbol: sym, label: sym });
        if (quotes.length >= 2) break;
      }
    }
  }

  // Detect explicit currency pairs like "USD/INR", "EUR to INR", "dollar to rupee"
  const explicitPairs = [...text.matchAll(/\b([A-Z]{3})\s*[\/\-]\s*([A-Z]{3})\b/gi)];
  for (const m of explicitPairs) {
    const pair = `${m[1].toUpperCase()}/${m[2].toUpperCase()}`;
    if (!fxPairs.includes(pair)) fxPairs.push(pair);
  }
  if (fxPairs.length === 0) {
    const mentioned = [...new Set(CURRENCY_CODES.filter((c) => c.pattern.test(text)).map((c) => c.code))];
    if (mentioned.length >= 2) {
      fxPairs.push(`${mentioned[0]}/${mentioned[1]}`);
    } else if (/\b(exchange rate|forex|fx|currency rate|dollar rate|rupee rate)\b/i.test(text)) {
      fxPairs.push("USD/INR");
    }
  }

  return {
    quotes: quotes.slice(0, 3),
    fxPairs: fxPairs.slice(0, 2),
  };
}

/**
 * Main entry point used by webScraperService to retrieve real-time market sources
 * (and optional 2021 historical bars for HISTORICAL_VS_CURRENT comparisons).
 */
export async function fetchTwelveDataSources(prompt, { includeHistorical = false } = {}) {
  if (!isTwelveDataConfigured()) return [];

  const { quotes, fxPairs } = detectMarketTargets(prompt);
  if (quotes.length === 0 && fxPairs.length === 0) return [];

  const tasks = [];

  for (const target of quotes) {
    tasks.push(
      (async () => {
        const q = await fetchMarketQuote(target.symbol);
        if (!q) return [];

        const chgStr = q.percentChange !== null
          ? ` (${q.percentChange >= 0 ? "+" : ""}${q.percentChange.toFixed(2)}%)`
          : "";
        const priceDecimals = q.price < 1 ? 4 : 2;
        const unit = q.currency ? ` ${q.currency}` : "";
        const details = [
          `Price: ${fmtNum(q.price, priceDecimals)}${unit}${chgStr}`,
          q.previousClose ? `Prev Close: ${fmtNum(q.previousClose, priceDecimals)}` : "",
          q.open ? `Open: ${fmtNum(q.open, priceDecimals)}` : "",
          q.high && q.low ? `Day Range: ${fmtNum(q.low, priceDecimals)} – ${fmtNum(q.high, priceDecimals)}` : "",
          q.fiftyTwoWeekLow && q.fiftyTwoWeekHigh ? `52W Range: ${fmtNum(q.fiftyTwoWeekLow, priceDecimals)} – ${fmtNum(q.fiftyTwoWeekHigh, priceDecimals)}` : "",
          q.exchange ? `Exchange: ${q.exchange}` : "",
          q.isMarketOpen === true ? "Market: OPEN" : q.isMarketOpen === false ? "Market: CLOSED (latest close)" : "",
        ].filter(Boolean).join(" | ");

        const out = [{
          title: `Twelve Data Live Quote: ${q.name} (${q.symbol})`,
          url: `https://twelvedata.com/markets?symbol=${encodeURIComponent(q.symbol)}`,
          domain: "api.twelvedata.com",
          publishedAt: q.asOf,
          updatedAt: q.asOf,
          sourceType: "live_data_api",
          content: details,
          _era: "current",
        }];

        if (includeHistorical) {
          const hist = await fetchHistorical2021Source(target.symbol, q.name);
          if (hist) out.push(hist);
        }
        return out;
      })()
    );
  }

  for (const pair of fxPairs) {
    tasks.push(
      (async () => {
        const fx = await fetchFxPair(pair);
        if (!fx) return [];
        const out = [{
          title: `Twelve Data Live FX Rate: ${fx.symbol}`,
          url: `https://twelvedata.com/currencies?pair=${encodeURIComponent(fx.symbol)}`,
          domain: "api.twelvedata.com",
          publishedAt: fx.asOf,
          updatedAt: fx.asOf,
          sourceType: "live_data_api",
          content: `1 ${fx.symbol.split("/")[0]} = ${fmtNum(fx.rate, 4)} ${fx.symbol.split("/")[1]} (live exchange rate)`,
          _era: "current",
        }];
        if (includeHistorical) {
          const hist = await fetchHistorical2021Source(pair, pair);
          if (hist) out.push(hist);
        }
        return out;
      })()
    );
  }

  const settled = await Promise.allSettled(tasks);
  return settled
    .filter((s) => s.status === "fulfilled" && Array.isArray(s.value))
    .flatMap((s) => s.value);
}
