/**
 * Intelligent Query Classification Engine
 * ---------------------------------------
 * Routes every incoming user question to the exact retrieval strategy needed:
 *   - GENERAL_KNOWLEDGE      : normal OpenRouter response (no scraping!)
 *   - HISTORICAL_INFORMATION : historical dated evidence / archive lookup
 *   - CURRENT_INFORMATION    : live current website / infobox / news check
 *   - HISTORICAL_VS_CURRENT  : retrieve BOTH historical (<=2021) & current sources and compare
 *   - LATEST_NEWS            : breaking multi-source RSS news briefing
 *   - TECHNOLOGY_UPDATES     : official docs/release feeds + current web check
 *   - CURRENT_PRICES         : live crypto / currency / price feeds
 *   - GOVERNMENT_UPDATES     : official gov portals + infobox + regional news
 *   - REAL_WORLD_FACTS       : cross-verified current facts / officeholders / live weather / URL
 */

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
const YEAR_REGEX = /\b(19\d{2}|20\d{2})\b/g;

const PURE_DATETIME_REGEX =
  /^(what('?s| is) (the )?(current |today'?s )?(date|time|day|weekday|month|year)( in [a-z\s]+)?|current (day|date|time|weekday|month|year)|today'?s (day|date|weekday)|today day|today date|today|yesterday|tomorrow|day after tomorrow|what day is (it|today|tomorrow|yesterday)|what year is it|what month is it|time now|time in [a-z\s]+|date now|date today|day today)\??$/i;

const COMPARISON_CUE = /\b(compare|comparison|versus|vs\.?|changed?|changes?|difference between|differences between|evolution of|how has .* changed|from \d{4} to \d{4}|between \d{4} and \d{4}|then (?:and|vs\.?) now|before and after|2021\s*(?:and|vs\.?|to)\s*202\d)\b/i;

const NEWS_CUE = /\b(news|headlines|breaking|trending|what happened|what'?s happening|whats happening|going on|current events?|current affairs|world right now|live updates?|today'?s updates?|updates? today|what is current|what'?s current|top stories|major events?|developments?)\b/i;

const PRICE_CUE = /\b(price|prices|cost|worth|value of|stock|stocks|share|shares|ticker|quote|market cap|nasdaq|s&p\s*500|spx|spy|qqq|gold|silver|crude oil|oil price|xau|xag|wti|aapl|nvda|msft|googl|amzn|tsla|nflx|amd|intc|orcl|ibm|tcs|infy|apple stock|nvidia stock|tesla stock|microsoft stock|amazon stock|google stock|bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|xrp|bnb|ada|crypto|cryptocurrency|exchange rate|forex|fx|currency|convert|usd\/inr|eur\/usd|gbp\/inr|usd to inr|inr to usd|dollar to rupee)\b/i;

const WEATHER_CUE = /\b(weather|temperature|forecast|humidity|rain)\b/i;

const GOV_CUE = /\b(chief minister|cm of|prime minister|pm of|president of|governor of|minister of|government|cabinet|parliament|election|bill|act|policy|scheme|law|supreme court|ministry|senate|congress|white house|pmindia|tn\.gov)\b/i;

const TECH_CUE = /\b(latest version|new version|release|released|changelog|what'?s new in|version of|update|updates|framework|library|node\.?js|react|next\.?js|vue|angular|python|java|javascript|typescript|rust|go|golang|docker|kubernetes|ai developments?|llm|gpt|gemini|claude|deepseek|qwen|openai|anthropic|nvidia|meta ai|mistral|hugging ?face)\b/i;

const HISTORICAL_CUE = /\b(history of|origin of|invented|created in|back in|in 19\d{2}|in 200\d|in 201\d|in 2020|in 2021|historical|formerly|used to be|archive)\b/i;

const CURRENT_CUE = /\b(current|currently|now|right now|today|this week|this month|this year|latest|recent|recently|newest|modern|up[- ]to[- ]date|who is|who'?s|incumbent|present|still|alive|active|2025|2026|2027)\b/i;

const SIMPLE_EXPLAIN_CUE = /^(explain|define|what is|what are|how does|how do|write|create|build|show me how|teach me|give me an? example of|code|debug|fix|translate|summarize)\b/i;

export const QUERY_CATEGORIES = {
  GENERAL_KNOWLEDGE: "GENERAL_KNOWLEDGE",
  HISTORICAL_INFORMATION: "HISTORICAL_INFORMATION",
  CURRENT_INFORMATION: "CURRENT_INFORMATION",
  HISTORICAL_VS_CURRENT: "HISTORICAL_VS_CURRENT",
  LATEST_NEWS: "LATEST_NEWS",
  TECHNOLOGY_UPDATES: "TECHNOLOGY_UPDATES",
  CURRENT_PRICES: "CURRENT_PRICES",
  GOVERNMENT_UPDATES: "GOVERNMENT_UPDATES",
  REAL_WORLD_FACTS: "REAL_WORLD_FACTS",
};

/**
 * Classify a user question into one of the 9 intelligence categories and return
 * exact retrieval flags (never triggering unnecessary scraping for basic Q&A).
 */
export function classifyQuery(prompt) {
  const text = String(prompt || "").trim();
  const explicitUrls = [...new Set(text.match(URL_REGEX) || [])];
  const years = [...new Set((text.match(YEAR_REGEX) || []).map(Number))].sort((a, b) => a - b);
  const currentYear = new Date().getUTCFullYear();

  const hasHistoricalYear = years.some((y) => y <= 2021);
  const hasRecentYear = years.some((y) => y >= 2024);
  const isPureDateTime = PURE_DATETIME_REGEX.test(text);

  const hasComparison = COMPARISON_CUE.test(text);
  const hasNews = NEWS_CUE.test(text);
  const hasPrice = PRICE_CUE.test(text);
  const hasWeather = WEATHER_CUE.test(text);
  const hasGov = GOV_CUE.test(text);
  const hasTech = TECH_CUE.test(text);
  const hasHistorical = HISTORICAL_CUE.test(text) || hasHistoricalYear;
  const hasCurrent = CURRENT_CUE.test(text) || hasRecentYear;

  const base = {
    query: text,
    explicitUrls,
    targetYears: years,
    currentYear,
    needsScraping: false,
    needsHistorical: false,
    needsCurrent: false,
    needsNews: false,
    needsWeather: false,
    needsCrypto: false,
    needsFx: false,
    needsMarket: false,
    isPureDateTime,
  };

  // Pure clock/date questions are answered directly from the authoritative server clock
  if (isPureDateTime && explicitUrls.length === 0) {
    return {
      ...base,
      category: QUERY_CATEGORIES.CURRENT_INFORMATION,
      needsScraping: false,
      needsCurrent: false,
    };
  }

  // Explicit URL pasted -> always scrape it
  if (explicitUrls.length > 0) {
    return {
      ...base,
      category: hasComparison && hasHistorical ? QUERY_CATEGORIES.HISTORICAL_VS_CURRENT : QUERY_CATEGORIES.CURRENT_INFORMATION,
      needsScraping: true,
      needsHistorical: hasHistorical,
      needsCurrent: true,
    };
  }

  // Historical vs Current comparison (e.g., "Compare React in 2021 and 2026", "Compare AI in 2021 and 2026", "Compare AAPL in 2021 and 2026")
  if (hasComparison && (hasHistorical || (hasHistoricalYear && hasRecentYear) || /\b2021\b/.test(text))) {
    return {
      ...base,
      category: QUERY_CATEGORIES.HISTORICAL_VS_CURRENT,
      needsScraping: true,
      needsHistorical: true,
      needsCurrent: true,
      needsMarket: hasPrice,
      needsCrypto: /\b(bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|xrp|bnb|ada|crypto|cryptocurrency)\b/i.test(text),
      needsFx: /\b(exchange|rate|forex|fx|convert|currency|usd|inr|eur|gbp|jpy|rupee|dollar|euro|pound)\b/i.test(text),
      needsNews: hasNews || hasPrice || /\b(ai|tech|developments?)\b/i.test(text),
    };
  }

  // Live Prices / Stocks / Commodities / Crypto / Currency
  if (hasPrice) {
    return {
      ...base,
      category: QUERY_CATEGORIES.CURRENT_PRICES,
      needsScraping: true,
      needsCurrent: true,
      needsMarket: true,
      needsCrypto: /\b(bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|xrp|bnb|ada|crypto|cryptocurrency)\b/i.test(text),
      needsFx: /\b(exchange|rate|forex|fx|convert|currency|usd|inr|eur|gbp|jpy|rupee|dollar|euro|pound)\b/i.test(text),
      needsNews: true, // Pair real-time Twelve Data quotes with live web-scraped market news
    };
  }

  // Official Government / Political officeholder updates
  if (hasGov && (hasCurrent || /\b(who is|who's|current|incumbent|cm|pm|chief minister|prime minister|president|governor)\b/i.test(text))) {
    return {
      ...base,
      category: QUERY_CATEGORIES.GOVERNMENT_UPDATES,
      needsScraping: true,
      needsCurrent: true,
      needsNews: true,
    };
  }

  // Live breaking news
  if (hasNews) {
    return {
      ...base,
      category: QUERY_CATEGORIES.LATEST_NEWS,
      needsScraping: true,
      needsCurrent: true,
      needsNews: true,
    };
  }

  // Technology updates / latest versions / AI developments
  if (hasTech && hasCurrent) {
    return {
      ...base,
      category: QUERY_CATEGORIES.TECHNOLOGY_UPDATES,
      needsScraping: true,
      needsCurrent: true,
      needsNews: /\b(developments?|ai|openai|anthropic|google|microsoft|nvidia|meta)\b/i.test(text),
    };
  }

  // Weather or live real-world facts
  if (hasWeather) {
    return {
      ...base,
      category: QUERY_CATEGORIES.REAL_WORLD_FACTS,
      needsScraping: true,
      needsCurrent: true,
      needsWeather: true,
    };
  }

  // Pure historical explanation (e.g. "Explain the history of JavaScript")
  if (hasHistorical && !hasCurrent) {
    return {
      ...base,
      category: QUERY_CATEGORIES.HISTORICAL_INFORMATION,
      needsScraping: false, // Well-known historical facts don't need slow scraping unless comparing to current
      needsHistorical: true,
      needsCurrent: false,
    };
  }

  // General current real-world questions
  if (hasCurrent) {
    return {
      ...base,
      category: /\b(who is|who's|ceo|leader|owner|coach|captain|winner|champion)\b/i.test(text)
        ? QUERY_CATEGORIES.REAL_WORLD_FACTS
        : QUERY_CATEGORIES.CURRENT_INFORMATION,
      needsScraping: true,
      needsCurrent: true,
      needsNews: /\b(who is|who's|ceo|leader|owner|coach|captain)\b/i.test(text),
    };
  }

  // Everything else (e.g., "Explain Java.", "Explain HTML.", coding help) -> no scraping!
  if (SIMPLE_EXPLAIN_CUE.test(text) || text.length < 180) {
    return {
      ...base,
      category: QUERY_CATEGORIES.GENERAL_KNOWLEDGE,
      needsScraping: false,
    };
  }

  return {
    ...base,
    category: QUERY_CATEGORIES.GENERAL_KNOWLEDGE,
    needsScraping: false,
  };
}
