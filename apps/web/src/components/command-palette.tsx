"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Inbox, LayoutDashboard, MoonStar, Play, Radar, Search, Sparkles, Tv } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { startRunAction } from "@/app/actions";
import { cn } from "@/lib/cn";
import { filterCommands } from "@/lib/ui-helpers";

type Cmd = { id: string; label: string; hint?: string; keywords?: string[]; icon: ReactNode; run: () => void };

/** ⌘K / Ctrl+K: jump anywhere or start a run without the mouse. */
export function CommandPalette({ channelId, latestRunId }: { channelId: string | null; latestRunId: string | null }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const router = useRouter();
  const [, start] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => () => router.push(href);
  const commands = useMemo<Cmd[]>(
    () => [
      ...(channelId ? [{ id: "run", label: "Find trends now", hint: "Start a run", keywords: ["start", "scan", "scout", "new"], icon: <Sparkles size={16} />, run: () => start(() => startRunAction(channelId)) }] : []),
      ...(latestRunId ? [{ id: "latest", label: "Open the latest run", keywords: ["run", "current"], icon: <Play size={16} />, run: go(`/inbox/${latestRunId}`) }] : []),
      { id: "dash", label: "Go to Mission control", keywords: ["dashboard", "home"], icon: <LayoutDashboard size={16} />, run: go("/") },
      { id: "trends", label: "Go to Trends", keywords: ["radar", "topics"], icon: <Radar size={16} />, run: go("/trends") },
      { id: "inbox", label: "Go to Approvals", keywords: ["inbox", "gate", "review"], icon: <Inbox size={16} />, run: go("/inbox") },
      { id: "channels", label: "Go to Channels", keywords: ["account", "verify", "settings"], icon: <Tv size={16} />, run: go("/channels") },
      {
        id: "theme",
        label: "Toggle light / dark",
        keywords: ["theme", "mode"],
        icon: <MoonStar size={16} />,
        run: () => {
          const dark = document.documentElement.classList.toggle("dark");
          try {
            localStorage.setItem("vf-theme", dark ? "dark" : "light");
          } catch {
            /* theme still switches for this visit */
          }
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [channelId, latestRunId],
  );
  const results = filterCommands(commands, query);
  const choose = (c: Cmd | undefined) => {
    if (!c) return;
    setOpen(false);
    setQuery("");
    c.run();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (setOpen(o), setActive(0))}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content className="glass fixed left-1/2 top-[18vh] z-50 w-[min(92vw,560px)] -translate-x-1/2 overflow-hidden rounded-2xl bg-[var(--surface-strong)] p-0 shadow-2xl">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Type to filter, Enter to run</Dialog.Description>
          <div className="flex items-center gap-3 border-b border-[var(--line)] px-4">
            <Search size={16} className="text-[var(--ink-faint)]" />
            <input
              autoFocus
              value={query}
              onChange={(e) => (setQuery(e.target.value), setActive(0))}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, results.length - 1)));
                if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
                if (e.key === "Enter") (e.preventDefault(), choose(results[active]));
              }}
              placeholder="Type a command…"
              aria-label="Command"
              className="h-12 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none"
            />
            <kbd className="rounded border border-[var(--line)] px-1.5 font-mono text-[10px] text-[var(--ink-faint)]">esc</kbd>
          </div>
          <ul className="max-h-80 overflow-y-auto p-2" role="listbox">
            {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-[var(--ink-soft)]">No command matches “{query}”.</li>}
            {results.map((c, i) => (
              <li key={c.id} role="option" aria-selected={i === active}>
                <button
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(c)}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm", i === active ? "bg-violet-500/15 text-[var(--ink)]" : "text-[var(--ink-soft)]")}
                >
                  <span className={i === active ? "text-violet-500 dark:text-violet-300" : ""}>{c.icon}</span>
                  <span className="flex-1">{c.label}</span>
                  {c.hint && <span className="text-xs text-[var(--ink-faint)]">{c.hint}</span>}
                </button>
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
