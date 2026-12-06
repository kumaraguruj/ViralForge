import { nextRuns } from "@viralforge/core/schedule";
import type { ChannelRow } from "@viralforge/db";

type Fields = Pick<ChannelRow, "scheduleEnabled" | "scheduleDays" | "scheduleTimes" | "timezone" | "scheduleLast">;

export const formatRun = (at: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: timezone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(at)
    .replace(/^(\w+), /, "$1 ")
    .replace(" at ", ", ");

/** One line for the dashboard: when the schedule next starts a run, and why the last start was skipped. */
export function scheduleSummary(c: Fields, now: Date): { state: "on" | "off"; next: string | null; note: string | null } {
  if (!c.scheduleEnabled) return { state: "off", next: null, note: null };
  const [next] = nextRuns({ enabled: true, days: c.scheduleDays, times: c.scheduleTimes, timezone: c.timezone }, now, 1);
  const last = c.scheduleLast;
  const note = last?.outcome === "skipped" && last.reason ? `Skipped ${formatRun(new Date(last.at), c.timezone)}: ${last.reason.charAt(0).toLowerCase()}${last.reason.slice(1)}` : null;
  return { state: "on", next: next ? formatRun(next, c.timezone) : null, note };
}
