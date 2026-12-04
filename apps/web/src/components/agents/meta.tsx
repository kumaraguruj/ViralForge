import { Clapperboard, CloudUpload, Gavel, Mic, PenLine, Radar, UserRound, type LucideIcon } from "lucide-react";
import type { AgentId } from "@/lib/agents";

export const AGENT_META: Record<AgentId, { name: string; role: string; color: string; Icon: LucideIcon }> = {
  scout: { name: "Scout", role: "Finds what's trending and screens it", color: "#22d3ee", Icon: Radar },
  writer: { name: "Writer", role: "Writes three comedic angles", color: "#a78bfa", Icon: PenLine },
  critic: { name: "Critic", role: "Scores hooks, jokes and risk", color: "#fbbf24", Icon: Gavel },
  voice: { name: "Voice", role: "Records the Tamil voiceover", color: "#34d399", Icon: Mic },
  render: { name: "Render", role: "Builds the 1080×1920 Short", color: "#f472b6", Icon: Clapperboard },
  publisher: { name: "Publisher", role: "Uploads safely to YouTube", color: "#60a5fa", Icon: CloudUpload },
  you: { name: "You", role: "Approve before anything ships", color: "#ec4899", Icon: UserRound },
};

export const GATE_LABEL = { pick: "Pick a topic", A: "Approve a script", B: "Approve the video" } as const;
