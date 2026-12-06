import { zonedToUtc } from "@viralforge/core/schedule";

/** A datetime-local value ("YYYY-MM-DDTHH:MM") read as wall-clock time in `timezone` → ISO UTC. */
export function localInputToUtcIso(local: string, timezone: string): string {
  const [date, time] = local.split("T");
  const [y, mo, d] = date!.split("-").map(Number);
  const [h, mi] = time!.split(":").map(Number);
  return zonedToUtc(y!, mo!, d!, h!, mi!, timezone).toISOString();
}

/** An instant shown as a datetime-local value in `timezone`. */
export function utcToLocalInput(at: Date, timezone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
