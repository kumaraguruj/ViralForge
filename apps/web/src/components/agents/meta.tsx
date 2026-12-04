import { Clapperboard, CloudUpload, Crown, Gavel, Mic, PenLine, Radar, UserRound, type LucideIcon } from "lucide-react";
import type { AgentId } from "@/lib/agents";

export const AGENT_META: Record<AgentId, { name: string; role: string; color: string; Icon: LucideIcon }> = {
  director: { name: "Director", role: "Runs the crew and decides each next step", color: "var(--ag-director)", Icon: Crown },
  scout: { name: "Scout", role: "Finds what's trending and screens it", color: "var(--ag-scout)", Icon: Radar },
  writer: { name: "Writer", role: "Writes three comedic angles", color: "var(--ag-writer)", Icon: PenLine },
  critic: { name: "Critic", role: "Scores hooks, jokes and risk", color: "var(--ag-critic)", Icon: Gavel },
  voice: { name: "Voice", role: "Records the Tamil voiceover", color: "var(--ag-voice)", Icon: Mic },
  render: { name: "Render", role: "Builds the 1080×1920 Short", color: "var(--ag-render)", Icon: Clapperboard },
  publisher: { name: "Publisher", role: "Uploads safely to YouTube", color: "var(--ag-publisher)", Icon: CloudUpload },
  you: { name: "You", role: "Approve before anything ships", color: "var(--ag-you)", Icon: UserRound },
};

export const GATE_LABEL = { pick: "Pick a topic", A: "Approve a script", B: "Approve the video" } as const;
