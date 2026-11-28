/**
 * Retirement deadline helpers shared by the server and the release inspector.
 * A deadline is a wall-clock date and time in an explicit IANA timezone.
 */
export type RetirementDeadlineInput = { date: string; time: string; timeZone: string };

/**
 * The IANA name for a recognised timezone, as entered, or null when it is not
 * recognised. Some ICU builds resolve current IANA names to legacy aliases
 * (Asia/Kolkata to Asia/Calcutta), so the resolved name is used only when it
 * differs from the input by letter case.
 */
export function canonicalTimeZone(timeZone: string): string | null {
  if (!timeZone || timeZone.length > 100) return null;
  let resolved: string;
  try { resolved = new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone; }
  catch { return null; }
  return resolved.toLowerCase() === timeZone.toLowerCase() ? resolved : timeZone;
}

function wallClockParts(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instant));
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute"), second: value("second") };
}

function offsetAt(instant: number, timeZone: string) {
  const wall = wallClockParts(instant, timeZone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant a wall-clock date and time occurs in `timeZone`. Returns null for
 * malformed input or a time skipped by a daylight-saving transition. A repeated
 * (ambiguous) time resolves to its first occurrence.
 */
export function zonedDeadlineToInstant({ date, time, timeZone }: RetirementDeadlineInput): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  const zone = canonicalTimeZone(timeZone);
  if (!dateMatch || !timeMatch || !zone) return null;
  const [year, month, day, hour, minute] = [...dateMatch.slice(1), ...timeMatch.slice(1)].map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  if (Number.isNaN(wall) || new Date(wall).getUTCMonth() !== month - 1 || new Date(wall).getUTCDate() !== day || hour > 23 || minute > 59) return null;
  const candidates = [...new Set([offsetAt(wall, zone), offsetAt(wall - 86400000, zone), offsetAt(wall + 86400000, zone)])]
    .map(offset => wall - offset)
    .filter(instant => {
      const parts = wallClockParts(instant, zone);
      return parts.year === year && parts.month === month && parts.day === day && parts.hour === hour && parts.minute === minute;
    })
    .sort((a, b) => a - b);
  return candidates.length ? new Date(candidates[0]) : null;
}

/** An exact deadline such as "Tue, Nov 10, 2026, 5:00 PM EST (America/New_York)". */
export function formatInstant(value: string | Date, timeZone?: string) {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(new Date(value));
  return timeZone ? `${formatted} (${timeZone})` : formatted;
}

/** The browser or server's own timezone. */
export function localTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** IANA timezones offered by the deadline picker, always including `selected`. */
export function timeZoneOptions(selected: string) {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([selected, "UTC", ...zones])].sort((a, b) => a.localeCompare(b));
}
