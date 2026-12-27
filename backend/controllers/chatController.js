import { generateChatResponse } from "../services/aiService.js";
import { validateChatRequest } from "../utils/validators.js";
import { HF_MODEL, HF_PROVIDER, isTokenConfigured, isOpenRouterConfigured, isGroqConfigured, isMistralConfigured } from "../config/huggingface.js";
import { getUser, recordAiInteraction } from "../services/storeService.js";
import { getLiveTimeSnapshot } from "../utils/dateUtils.js";
import { classifyQuery } from "../services/queryClassifier.js";
import { scrapeForClassification } from "../services/webScraperService.js";
import { buildHistoricalComparison } from "../services/comparisonService.js";
import { fetchMarketQuote, isTwelveDataConfigured } from "../services/twelveDataService.js";
import { getMongoStatus } from "../config/mongodb.js";

/**
 * POST /api/chat
 * Accepts validated conversation history, injects live date/time, web context,
 * and optional user profile interests, logs the turn for the Admin Console,
 * and returns a clean JSON response.
 */
export async function handleChat(req, res, next) {
  try {
    const validation = validateChatRequest(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: {
          message: validation.message,
        },
      });
    }

    // Read safe optional metadata sent by the frontend
    const rawUserName = typeof req.body?.userName === "string" ? req.body.userName.trim().slice(0, 30) : "";
    const storedProfile = rawUserName ? await getUser(rawUserName) : null;
    const clientProfile = req.body?.userProfile && typeof req.body.userProfile === "object"
      ? req.body.userProfile
      : null;

    const mergedProfile = {
      name: storedProfile?.name || clientProfile?.name || rawUserName || "",
      location: clientProfile?.location || storedProfile?.location || "",
      bio: clientProfile?.bio || storedProfile?.bio || "",
      interests: Array.isArray(clientProfile?.interests)
        ? clientProfile.interests.slice(0, 12)
        : storedProfile?.interests || [],
    };

    const reply = await generateChatResponse(validation.messages, {
      ...validation.options,
      userTimezone: typeof req.body?.userTimezone === "string" ? req.body.userTimezone.slice(0, 64) : "",
      userLocalTime: typeof req.body?.userLocalTime === "string" ? req.body.userLocalTime.slice(0, 80) : "",
      userProfile: mergedProfile,
    });

    // Track every AI interaction permanently in MongoDB (for Admin Console)
    const lastUserEntry = validation.messages[validation.messages.length - 1] || {};
    const hasImage = validation.messages.some((m) => Boolean(m.image));
    await recordAiInteraction({
      userName: mergedProfile.name || "Guest",
      conversationId: typeof req.body?.conversationId === "string" ? req.body.conversationId : "default",
      userMessage: lastUserEntry.image ? `[IMAGE] ${lastUserEntry.content || ""}` : (lastUserEntry.content || ""),
      assistantMessage: reply.content,
      model: reply.model,
      usedWebSearch: reply.usedWebSearch,
      hasImage,
      sources: reply.sources,
    });

    return res.status(200).json({
      success: true,
      data: {
        role: reply.role,
        content: reply.content,
        model: reply.model,
        ...(reply.provider ? { provider: reply.provider } : {}),
        ...(reply.usedFallback ? { usedFallback: true } : {}),
        ...(reply.usedWebSearch ? { usedWebSearch: true, sources: reply.sources } : {}),
        ...(reply.intelligence ? { intelligence: reply.intelligence } : {}),
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/live/time
 * Returns exact real-world current date & time for UTC, user's timezone, or requested city.
 */
export function handleLiveTime(req, res) {
  const tz = typeof req.query?.tz === "string" ? req.query.tz.slice(0, 64) : "";
  const q = typeof req.query?.q === "string" ? req.query.q.slice(0, 120) : "";
  return res.status(200).json({
    success: true,
    data: getLiveTimeSnapshot(tz, q),
  });
}

/**
 * GET /api/live/scrape?q=<query>&location=<city>
 * Exposes the live scraper directly (weather, news RSS, crypto, exchange rates, web search, URL).
 */
export async function handleLiveScrape(req, res, next) {
  try {
    const query = typeof req.query?.q === "string" ? req.query.q.trim().slice(0, 220) : "";
    if (!query) {
      return res.status(400).json({
        success: false,
        error: { message: "Query parameter 'q' is required." },
      });
    }
    const location = typeof req.query?.location === "string" ? req.query.location.slice(0, 60) : "";
    const tz = typeof req.query?.tz === "string" ? req.query.tz.slice(0, 64) : "";
    const classification = classifyQuery(query);
    const [time, scrapeResult] = await Promise.all([
      Promise.resolve(getLiveTimeSnapshot(tz, query)),
      scrapeForClassification(classification, { userLocation: location, userTimezone: tz }),
    ]);
    const comparison = buildHistoricalComparison(classification, scrapeResult.sources);
    const cleanSources = scrapeResult.sources.map(({ _era, ...rest }) => rest);

    return res.status(200).json({
      success: true,
      data: {
        query,
        time,
        classification: classification.category,
        retrievalStatus: scrapeResult.status,
        usedWebSearch: scrapeResult.status === "success",
        categories: scrapeResult.categories,
        sources: cleanSources,
        comparison: {
          applicable: comparison.applicable,
          status: comparison.status,
          comparisonNote: comparison.comparisonNote,
          historicalCount: comparison.historicalSources.length,
          currentCount: comparison.currentSources.length,
        },
        context: scrapeResult.contextText,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/live/market?symbol=AAPL
 * Returns real-time stock, crypto, commodity, or forex quote from Twelve Data API.
 */
export async function handleLiveMarket(req, res, next) {
  try {
    if (!isTwelveDataConfigured()) {
      return res.status(503).json({
        success: false,
        error: { message: "Twelve Data API key is not configured on the server." },
      });
    }
    const symbol = typeof req.query?.symbol === "string" ? req.query.symbol.trim().slice(0, 20) : "";
    if (!symbol) {
      return res.status(400).json({
        success: false,
        error: { message: "Query parameter 'symbol' is required (e.g., AAPL, BTC/USD, USD/INR, XAU/USD)." },
      });
    }
    const quote = await fetchMarketQuote(symbol);
    if (!quote) {
      return res.status(404).json({
        success: false,
        error: { message: `No live market data found for symbol '${symbol}'.` },
      });
    }
    return res.status(200).json({
      success: true,
      data: quote,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/health
 * Safe status endpoint revealing server health, model, and live MongoDB status
 * without ever exposing secrets or connection strings.
 */
export async function handleHealth(_req, res) {
  const database = await getMongoStatus();
  res.status(200).json({
    success: true,
    data: {
      status: "online",
      model: HF_MODEL,
      provider: HF_PROVIDER,
      configured: isTokenConfigured(),
      marketDataConfigured: isTwelveDataConfigured(),
      providers: {
        openrouter: isOpenRouterConfigured(),
        groq: isGroqConfigured(),
        mistral: isMistralConfigured(),
        twelvedata: isTwelveDataConfigured(),
      },
      database,
      timestamp: new Date().toISOString(),
    },
  });
}
