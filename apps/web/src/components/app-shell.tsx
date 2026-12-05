import { Inbox, LayoutDashboard, Radar, Tv } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "./theme-toggle";
import { NavLink } from "./nav-link";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/trends", label: "Trends", icon: Radar },
  { href: "/inbox", label: "Approvals", icon: Inbox, badge: true },
  { href: "/channels", label: "Channels", icon: Tv },
] as const;

export function AppShell({ children, inbox, channel }: { children: ReactNode; inbox: number; channel: { id: string; handle: string; displayName: string } | null }) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-[var(--line)] p-4 md:flex">
        <Link href="/" className="mb-8 flex items-center gap-2 px-2 pt-2">
          <span className="accent-gradient grid size-8 place-items-center rounded-lg text-sm font-bold text-brand-ink">V</span>
          <span className="text-lg font-semibold tracking-tight">ViralForge</span>
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <NavLink key={n.href} href={n.href} icon={<n.icon size={18} />} label={n.label} badge={"badge" in n ? inbox : 0} />
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-between px-2">
          {channel ? (
            <Link href={`/channels/${channel.id}`} className="min-w-0 truncate text-xs text-[var(--ink-faint)] hover:text-[var(--ink)]" title={`${channel.displayName}: channel settings`}>
              {channel.handle}
            </Link>
          ) : (
            <Link href="/channels" className="text-xs text-[var(--ink-faint)] hover:text-[var(--ink)]">Set up a channel</Link>
          )}
          <ThemeToggle />
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg)]/80 px-4 py-3 backdrop-blur md:hidden">
        <span className="font-semibold">ViralForge</span>
        <ThemeToggle />
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-6 md:px-8 md:pb-12">{children}</main>

      <nav className="glass fixed inset-x-3 bottom-3 z-30 grid grid-cols-4 rounded-2xl p-1 md:hidden">
        {NAV.map((n) => (
          <NavLink key={n.href} href={n.href} icon={<n.icon size={20} />} label={n.label} badge={"badge" in n ? inbox : 0} compact />
        ))}
      </nav>
    </div>
  );
}
