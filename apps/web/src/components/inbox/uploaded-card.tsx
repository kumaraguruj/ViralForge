"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { Card } from "../ui/card";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Celebrate only right after the upload; an old run you revisit just shows the card. */
const FRESH_MS = 10 * 60_000;

/**
 * The one moment in the flow that earns delight: the Short is on YouTube. The card settles in on a soft
 * spring, the check mark draws itself and a single ring radiates from it. Reduced motion keeps the fade only.
 */
export function UploadedCard({ uploadedAt, children }: { uploadedAt: string | null; children: ReactNode }) {
  const fresh = !!uploadedAt && Date.now() - Date.parse(uploadedAt) < FRESH_MS;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, scale: 0.96, y: 8 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", duration: 0.5, bounce: 0.2 }}
    >
      <Card className="space-y-2" data-testid="uploaded-card">
        <div className="flex items-center gap-3">
          <span className={`relative grid size-9 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-500 ${fresh ? "vf-ring-once" : ""}`}>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <motion.path
                d="M5 12.5l4.5 4.5L19 7.5"
                initial={fresh ? { pathLength: 0 } : false}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.15 }}
              />
            </svg>
          </span>
          <h2 className="font-semibold">Uploaded</h2>
        </div>
        {children}
      </Card>
    </motion.div>
  );
}
