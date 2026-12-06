/**
 * When a channel starts runs on its own. Pure functions: no Redis, no database. Days use 0 = Sunday … 6 =
 * Saturday (cron's convention); times are "HH:MM" wall-clock times in the channel's IANA time zone.
 */
export type ChannelSchedule = { enabled: boolean; days: number[]; times: string[]; timezone: string };

export const MAX_SCHEDULE_TIMES = 6;
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimezone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The UTC offset of `tz` at `instant`, in minutes (e.g. +330 for Asia/Kolkata). */
function offsetMinutes(instant: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(instant)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const asUtc = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/** The instant when the clock in `tz` reads the given date and time (month is 1–12). */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset across a daylight-saving change.
  let guess = wall - offsetMinutes(new Date(wall), tz) * 60_000;
  guess = wall - offsetMinutes(new Date(guess), tz) * 60_000;
  return new Date(guess);
}

/** One BullMQ job scheduler per start time. Keys are stable, so saving the same schedule again changes nothing. */
export function scheduleCrons(channelId: string, s: ChannelSchedule): { key: string; pattern: string; tz: string }[] {
  if (!s.enabled || s.days.length === 0) return [];
  const days = [...new Set(s.days)].sort((a, b) => a - b).join(",");
  return [...new Set(s.times)].sort().map((t) => {
    const [h, m] = t.split(":").map(Number);
    return { key: `run:${channelId}:${t}`, pattern: `${m} ${h} * * ${days}`, tz: s.timezone };
  });
}

/** The next `count` scheduled start times after `from`, soonest first. */
export function nextRuns(s: ChannelSchedule, from: Date, count: number): Date[] {
  if (!s.enabled || s.days.length === 0 || s.times.length === 0 || !isValidTimezone(s.timezone)) return [];
  const out: Date[] = [];
  const local = new Date(from.getTime() + offsetMinutes(from, s.timezone) * 60_000);
  for (let i = 0; i < 15 && out.length < count; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    if (!s.days.includes(day.getUTCDay())) continue;
    for (const t of [...s.times].sort()) {
      const [h, m] = t.split(":").map(Number);
      const at = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h!, m!, s.timezone);
      if (at > from && out.length < count) out.push(at);
    }
  }
  return out;
}
