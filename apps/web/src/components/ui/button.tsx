import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "ghost" | "danger" | "outline";

const styles: Record<Variant, string> = {
  primary: "accent-gradient text-white shadow-[0_8px_24px_-8px_rgba(236,72,153,0.55)] hover:brightness-110",
  ghost: "text-[var(--ink-soft)] hover:bg-[var(--surface)] hover:text-[var(--ink)]",
  outline: "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-violet-400/50",
  danger: "border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 dark:text-rose-300 text-rose-700",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }>(
  ({ className, variant = "outline", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
        styles[variant],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
