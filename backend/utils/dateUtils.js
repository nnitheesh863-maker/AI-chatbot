/**
 * Real-World Date, Time & Calendar Utilities
 * ------------------------------------------
 * Single authoritative source for current UTC time, user timezone formatting,
 * world city clocks, relative calendar anchors, and publication date parsing.
 */

export const CITY_TIMEZONES = {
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

export function formatInTimeZone(date, timeZone) {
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

export function formatDateOnlyInTimeZone(date, timeZone) {
  return date.toLocaleDateString("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatIsoDateInTimeZone(date, timeZone) {
  return date.toLocaleDateString("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function buildCalendarAnchors(now, timeZone) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  return {
    weekday: now.toLocaleDateString("en-US", { timeZone, weekday: "long" }),
    month: now.toLocaleDateString("en-US", { timeZone, month: "long" }),
    year: now.toLocaleDateString("en-US", { timeZone, year: "numeric" }),
    isoDate: formatIsoDateInTimeZone(now, timeZone),
    today: formatDateOnlyInTimeZone(now, timeZone),
    yesterday: formatDateOnlyInTimeZone(new Date(now.getTime() - DAY_MS), timeZone),
    tomorrow: formatDateOnlyInTimeZone(new Date(now.getTime() + DAY_MS), timeZone),
    dayAfterTomorrow: formatDateOnlyInTimeZone(new Date(now.getTime() + 2 * DAY_MS), timeZone),
  };
}

export function detectRequestedWorldZones(prompt) {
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
 * Return structured live real-world clock & calendar snapshot.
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
 * Build the authoritative live calendar & clock block for the AI system prompt.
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

/**
 * Safely parse a raw date string extracted from HTML metadata / RSS into ISO format.
 * Returns null if missing, unparseable, or wildly out of range (never invents today's date!).
 */
export function parseSafeDate(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim();
  if (cleaned.length < 4 || cleaned.length > 80) return null;
  const ts = Date.parse(cleaned);
  if (!Number.isFinite(ts)) return null;
  const year = new Date(ts).getUTCFullYear();
  if (year < 1990 || year > new Date().getUTCFullYear() + 1) return null;
  return new Date(ts).toISOString();
}

/**
 * Extract the 4-digit year from an ISO date string, or null.
 */
export function getYearFromIso(iso) {
  if (!iso || typeof iso !== "string") return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).getUTCFullYear();
}

/**
 * Format relative age ("15m ago", "3h ago", "2d ago") from a date string.
 */
export function formatRelativeAge(dateStr) {
  const ts = Date.parse(dateStr || "");
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 0) return "";
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 60) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 24) return `${diffMo}mo ago`;
  return `${Math.floor(diffDay / 365)}y ago`;
}

/**
 * Format an ISO date concisely for UI citations ("Dec 27, 2026").
 */
export function formatShortDate(iso) {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
