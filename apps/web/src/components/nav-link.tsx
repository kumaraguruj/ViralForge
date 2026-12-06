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
