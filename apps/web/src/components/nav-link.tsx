"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function NavLink({ href, icon, label, badge, compact }: { href: string; icon: ReactNode; label: string; badge: number; compact?: boolean }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
 "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        compact && "flex-col gap-1 px-1 py-2 text-[11px]",
        active ? "bg-[var(--surface)] text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]",
      )}
    >
      {icon}
      <span>{label}</span>
      {badge > 0 && (
        <span className={cn("accent-gradient rounded-full px-1.5 text-[11px] font-semibold text-brand-ink", compact ? "absolute right-3 top-1" : "ml-auto")} aria-label={`${badge} waiting`}>
          {badge}
        </span>
      )}
    </Link>
  );
}

/** An icon in the slim side rail. Its label shows as a tooltip on hover or keyboard focus, and to screen readers. */
export function RailLink({ href, icon, label, badge }: { href: string; icon: ReactNode; label: string; badge: number }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative grid size-11 place-items-center rounded-xl transition-colors",
        active ? "bg-[var(--surface-strong)] text-[var(--ink)] shadow-[inset_0_0_0_1px_var(--line)]" : "text-[var(--ink-faint)] hover:bg-[var(--surface)] hover:text-[var(--ink)]",
      )}
    >
      {active && <span className="absolute -left-3 top-2.5 h-6 w-1 rounded-r-full bg-brand" aria-hidden />}
      {icon}
      <span className="sr-only">{label}</span>
      {badge > 0 && (
        <span className="accent-gradient absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold leading-4 text-brand-ink" aria-label={`${badge} waiting`}>
          {badge}
        </span>
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute left-full z-40 ml-3 whitespace-nowrap rounded-md border border-[var(--line)] bg-[var(--surface-strong)] px-2 py-1 text-xs font-medium text-[var(--ink)] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </Link>
  );
}
