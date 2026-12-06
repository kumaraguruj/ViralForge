"use client";

import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

type Toast = { id: number; text: string; tone: "good" | "bad" | "info" };
const Ctx = createContext<(text: string, tone?: Toast["tone"]) => void>(
  () => {},
);

export const useToast = () => useContext(Ctx);

export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {/* Every Framer Motion animation in the app follows the OS reduced-motion setting: transforms off, fades kept. */}
      <MotionConfig reducedMotion="user">
        {children}
        <div
          className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end"
          role="status"
          aria-live="polite"
        >
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                className={cn(
                  "glass pointer-events-auto max-w-sm rounded-xl px-4 py-3 text-sm shadow-xl",
                  t.tone === "good" && "border-emerald-500/40",
                  t.tone === "bad" && "border-rose-500/40",
                )}
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </MotionConfig>
    </Ctx.Provider>
  );
}
