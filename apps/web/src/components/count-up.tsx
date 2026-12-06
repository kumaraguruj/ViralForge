"use client";

import { animate, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";

/** Counts a KPI up from 0 the first time it scrolls into view. */
export function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!inView || !ref.current) return;
    const node = ref.current;
    const show = (v: number) => (node.textContent = v.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
    // These are numbers you read: show them straight away when motion is reduced, and keep the count short otherwise.
    if (reduce) {
      show(value);
      return;
    }
    const controls = animate(0, value, { duration: 0.6, ease: [0.23, 1, 0.32, 1], onUpdate: show });
    return () => controls.stop();
  }, [inView, value, decimals, reduce]);
  return <span ref={ref}>{(0).toFixed(decimals)}</span>;
}
