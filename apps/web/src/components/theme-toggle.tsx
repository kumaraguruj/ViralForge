"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("vf-theme", next ? "dark" : "light");
    } catch {
      /* storage unavailable: theme still switches for this visit */
    }
    setDark(next);
  };
  return (
    <button
      onClick={toggle}
      className="vf-press grid rounded-lg p-2 text-[var(--ink-soft)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
    >
      {/* Both icons share one grid cell, so the swap crossfades in place instead of waiting for the exit. */}
      <AnimatePresence initial={false}>
        <motion.span
          key={dark ? "sun" : "moon"}
          className="col-start-1 row-start-1"
          initial={{ opacity: 0, rotate: -90, scale: 0.8 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 90, scale: 0.8 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
