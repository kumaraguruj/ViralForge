"use client";

import { Sparkles } from "lucide-react";
import { useTransition } from "react";
import { startRunAction } from "@/app/actions";
import { Button } from "./ui/button";

export function StartRunButton({ channelId }: { channelId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="primary" disabled={pending} onClick={() => start(() => startRunAction(channelId))}>
      <Sparkles size={16} />
      {pending ? "Starting…" : "Find trends now"}
    </Button>
  );
}
