import { CalendarClock, Inbox, LayoutDashboard, Radar, Tv, Upload } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ChannelRow } from "@viralforge/db";
import { scheduleSummary } from "@/lib/schedule-summary";
import { NavLink, RailLink } from "./nav-link";
import { StartRunButton } from "./start-run-button";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/trends", label: "Trends", icon: Radar },
  { href: "/inbox", label: "Approvals", icon: Inbox, badge: true },
  { href: "/channels", label: "Channels", icon: Tv },
] as const;

export type ShellChannel = Pick<ChannelRow, "id" | "handle" | "displayName" | "scheduleEnabled" | "scheduleDays" | "scheduleTimes" | "timezone" | "scheduleLast">;

/**
 * Command-centre shell: a slim icon rail for navigation, and one sticky bar with what matters on every page —
 * which channel, when it next runs, how many uploads are left, and the button that starts a run.
 */
export function AppShell({ children, inbox, channel, uploads }: { children: ReactNode; inbox: number; channel: ShellChannel | null; uploads: number | null }) {
  const schedule = channel ? scheduleSummary(channel, new Date()) : null;
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[72px_minmax(0,1fr)]">
      <aside className="sticky top-0 z-30 hidden h-dvh flex-col items-center gap-6 border-r border-[var(--line)] py-4 md:flex">
        <Link href="/" aria-label="ViralForge home" className="accent-gradient grid size-10 place-items-center rounded-xl font-[family-name:var(--font-display)] text-lg font-bold text-brand-ink">
          V
        </Link>
        <nav className="flex flex-col items-center gap-2" aria-label="Main">
          {NAV.map((n) => (
            <RailLink key={n.href} href={n.href} icon={<n.icon size={20} />} label={n.label} badge={"badge" in n ? inbox : 0} />
          ))}
        </nav>
        <div className="mt-auto">
          <ThemeToggle />
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] px-4 backdrop-blur-md md:px-6">
          <Link href="/" className="font-[family-name:var(--font-display)] text-lg font-semibold md:hidden">
            ViralForge
          </Link>
          {channel ? (
            <Link href={`/channels/${channel.id}`} className="hidden min-w-0 items-center gap-2 rounded-lg py-1 pr-2 hover:bg-[var(--surface)] md:flex" title="Channel settings">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--surface-strong)] text-xs font-semibold text-brand-fg shadow-[inset_0_0_0_1px_var(--line)]">
                {channel.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate text-sm font-medium">{channel.displayName}</span>
              <span className="hidden truncate text-sm text-[var(--ink-faint)] xl:inline">{channel.handle}</span>
            </Link>
          ) : (
            <Link href="/channels" className="hidden text-sm text-[var(--ink-soft)] hover:text-[var(--ink)] md:inline">
              Set up a channel
            </Link>
          )}

          {channel && schedule && (
            <Link
              href={`/channels/${channel.id}#schedule`}
              className="hidden items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-[var(--ink-soft)] hover:bg-[var(--surface)] hover:text-[var(--ink)] lg:flex"
              title={schedule.note ?? (schedule.state === "on" ? "Edit schedule" : "Set a schedule")}
              data-testid="schedule-line"
            >
              <CalendarClock size={15} className={schedule.note ? "text-turn" : schedule.state === "on" ? "text-brand-fg" : "text-[var(--ink-faint)]"} />
              {schedule.state === "on" ? (
                <span>
                  Next run <span className="font-medium text-[var(--ink)]">{schedule.next ?? "not in the next two weeks"}</span>
                </span>
              ) : (
                <span>No schedule</span>
              )}
              {schedule.note && <span className="size-1.5 rounded-full bg-turn" aria-label={schedule.note} />}
            </Link>
          )}

          {uploads !== null && (
            <span className="hidden items-center gap-1.5 px-2 text-sm text-[var(--ink-soft)] lg:flex" title="YouTube uploads left today (resets at midnight Pacific time)">
              <Upload size={15} className="text-[var(--ink-faint)]" />
              <span className="font-medium tabular-nums text-[var(--ink)]">{uploads}</span> uploads left
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <kbd className="hidden rounded-md border border-[var(--line)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-faint)] md:inline" title="Command palette">
              ⌘K
            </kbd>
            {channel && <StartRunButton channelId={channel.id} />}
            <span className="md:hidden">
              <ThemeToggle />
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-6 md:px-6 md:pb-12">{children}</main>
      </div>

      <nav className="glass fixed inset-x-3 bottom-3 z-30 grid grid-cols-4 rounded-2xl p-1 md:hidden" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.href} href={n.href} icon={<n.icon size={20} />} label={n.label} badge={"badge" in n ? inbox : 0} compact />
        ))}
      </nav>
    </div>
  );
}
