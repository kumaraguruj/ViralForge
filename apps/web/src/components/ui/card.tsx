import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("glass rounded-2xl p-6", className)} {...props} />;
}

/**
 * A flat section: a heading and its content on the page itself, no box. Use Card only for the one or two
 * things that need your attention; everything secondary sits in a Section so the page has a clear lead.
 */
export function Section({ title, aside, className, children, ...props }: HTMLAttributes<HTMLElement> & { title?: string; aside?: ReactNode }) {
  return (
    <section className={cn("border-t border-[var(--line)] pt-5", className)} {...props}>
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-base">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ className, tone = "neutral", ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: "neutral" | "good" | "warn" | "bad" | "accent" }) {
  const tones = {
    neutral: "border-[var(--line)] text-[var(--ink-soft)]",
    good: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    warn: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    bad: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    accent: "border-brand/30 bg-brand/10 text-brand-fg",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium", tones[tone], className)} {...props} />;
}
