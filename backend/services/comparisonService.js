/**
 * Historical (<= 2021) vs Current Real-World Comparison Engine
 * -------------------------------------------------------------
 * Separates verified dated sources into Historical vs Current buckets
 * and builds an honest, non-fabricated comparison summary block for the LLM
 * and frontend UI.
 *
 * Rules:
 *   - Only runs when the query actually asks for a comparison (never forced).
 *   - Never assumes a 2021 source reflects current reality.
 *   - Never fabricates missing historical or current evidence — reports status explicitly.
 */

import { getYearFromIso, formatShortDate } from "../utils/dateUtils.js";

function effectiveDate(source) {
  return source.updatedAt || source.publishedAt || null;
}

function formatSourceLine(s, idx) {
  const dateLabel = s.publishedAt
    ? `Published: ${formatShortDate(s.publishedAt)}`
    : s.updatedAt
      ? `Updated: ${formatShortDate(s.updatedAt)}`
      : "Publication date: unlisted";
  return `[${idx + 1}] ${s.title} (${s.domain}, ${s.sourceType}, ${dateLabel})\nURL: ${s.url}\nEvidence: ${s.content || "(title/metadata only)"}`;
}

/**
 * Partition verified sources into historical (<= 2021 or explicitly tagged)
 * and current (>= 2024 or official live feeds).
 */
export function buildHistoricalComparison(classification, verifiedSources = []) {
  if (!classification?.needsHistorical || classification.category !== "HISTORICAL_VS_CURRENT") {
    return {
      applicable: false,
      status: "not_applicable",
      historicalSources: [],
      currentSources: [],
      comparisonNote: "",
      promptBlock: "",
    };
  }

  const historicalSources = [];
  const currentSources = [];
  const currentYear = classification.currentYear || new Date().getUTCFullYear();

  for (const s of verifiedSources) {
    const dt = effectiveDate(s);
    const yr = getYearFromIso(dt);
    const textHint = `${s.title} ${s.url} ${s.content}`;
    const mentionsHistoricalYear = /\b(19\d{2}|200\d|201\d|2020|2021)\b/.test(textHint) || /legacy\./i.test(s.domain || "");

    if (yr !== null && yr <= 2021) {
      historicalSources.push(s);
    } else if (yr !== null && yr >= currentYear - 2) {
      currentSources.push(s);
    } else if (yr === null && s._era === "historical" && mentionsHistoricalYear) {
      historicalSources.push(s);
    } else if (
      s._era === "current" ||
      s.sourceType === "live_data_api" ||
      s.sourceType === "official_docs" ||
      /\b(2025|2026|2027|latest|current)\b/i.test(textHint)
    ) {
      currentSources.push(s);
    }
  }

  let status = "incomplete";
  let comparisonNote = "";

  if (historicalSources.length > 0 && currentSources.length > 0) {
    status = "complete";
    comparisonNote = `Compared ${historicalSources.length} historical source(s) (≤ 2021) against ${currentSources.length} current source(s).`;
  } else if (historicalSources.length === 0 && currentSources.length > 0) {
    status = "partial_no_historical";
    comparisonNote =
      "Current live sources were retrieved, but no dated ≤ 2021 archival source was directly accessible. Historical context must not be fabricated as retrieved evidence.";
  } else if (historicalSources.length > 0 && currentSources.length === 0) {
    status = "partial_no_current";
    comparisonNote =
      "Historical sources were retrieved, but current live sources could not be verified. Comparison is incomplete.";
  } else {
    status = "incomplete";
    comparisonNote =
      "Neither dated historical nor current live sources could be retrieved; comparison is incomplete.";
  }

  const promptParts = [
    "HISTORICAL VS CURRENT COMPARISON EVIDENCE:",
    `Comparison status: ${status} — ${comparisonNote}`,
  ];

  if (historicalSources.length > 0) {
    promptParts.push(
      "HISTORICAL SOURCES (2021 or earlier):",
      ...historicalSources.slice(0, 4).map(formatSourceLine)
    );
  } else {
    promptParts.push("HISTORICAL SOURCES (2021 or earlier): None retrieved (do NOT fabricate archived quotes or dates).");
  }

  if (currentSources.length > 0) {
    promptParts.push(
      `CURRENT SOURCES (${currentYear} / live):`,
      ...currentSources.slice(0, 5).map(formatSourceLine)
    );
  } else {
    promptParts.push("CURRENT SOURCES: None retrieved (do NOT claim live verification succeeded).");
  }

  promptParts.push(
    "FORMAT REQUIREMENT: Structure your answer cleanly using short sections only when supported by evidence: **ANSWER**, **HISTORICAL INFORMATION (2021)**, **CURRENT REAL-WORLD INFORMATION**, and **WHAT CHANGED?**. Explicitly note what changed, what stayed the same, and any missing/contradictory evidence."
  );

  return {
    applicable: true,
    status,
    historicalSources: historicalSources.slice(0, 4).map(stripInternalEra),
    currentSources: currentSources.slice(0, 5).map(stripInternalEra),
    comparisonNote,
    promptBlock: promptParts.join("\n\n"),
  };
}

function stripInternalEra(source) {
  const { _era, ...clean } = source;
  return clean;
}
