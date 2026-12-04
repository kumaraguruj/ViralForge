import { describe, expect, it } from "vitest";
import { buildTimeline, deriveAgentStates, deriveDirector, deriveSpokes, directorLog, groupStream, SPOKES, type StreamEvent } from "../lib/agents";

const t0 = Date.parse("2026-12-03T10:00:00Z");
let n = 0;
const ev = (agent: NonNullable<StreamEvent["agent"]>, kind: StreamEvent["kind"], message: string, sec: number, extra: Partial<StreamEvent> = {}): StreamEvent => ({
  id: String(++n), runId: "r", node: "x", agent, kind, message, createdAt: new Date(t0 + sec * 1000).toISOString(), ...extra,
});

describe("deriveAgentStates", () => {
  it("marks earlier agents done, the current one working with its latest line and progress", () => {
    const events = [
      ev("scout", "start", "Scanning", 0),
      ev("scout", "progress", "Kept a", 1, { detail: { done: 3, total: 12 } }),
    ];
    const s = deriveAgentStates("scouting", events);
    expect(s.scout).toMatchObject({ state: "working", line: "Kept a", progress: 0.25 });
    expect(s.writer.state).toBe("idle");
  });

  it("shows the human as waiting at a gate and the agents before it as done", () => {
    const s = deriveAgentStates("awaiting_gate_a", [ev("writer", "end", "3 drafts ready", 5), ev("critic", "end", "Draft 3: hook 8", 6)]);
    expect(s.scout.state).toBe("done");
    expect(s.writer).toMatchObject({ state: "done", line: "3 drafts ready" });
    expect(s.critic.state).toBe("done");
    expect(s.gateA.state).toBe("waiting");
    expect(s.voice.state).toBe("idle");
  });

  it("splits drafting between writer and critic by who spoke last", () => {
    const s = deriveAgentStates("drafting", [ev("writer", "start", "Writing", 1), ev("critic", "end", "Draft 1: hook 7", 2)]);
    expect(s.critic.state).toBe("working");
    expect(s.writer.state).toBe("done");
  });

  it("uses render progress from detail", () => {
    const s = deriveAgentStates("producing", [ev("voice", "end", "Voiceover recorded", 1), ev("render", "progress", "Rendering 50%", 2, { detail: { progress: 0.5 } })]);
    expect(s.voice.state).toBe("done");
    expect(s.render).toMatchObject({ state: "working", progress: 0.5 });
  });

  it("flags the agent that errored on a failed run", () => {
    const s = deriveAgentStates("failed", [ev("voice", "end", "ok", 1), ev("render", "error", "chrome crashed", 2)]);
    expect(s.render.state).toBe("error");
    expect(s.voice.state).toBe("done");
    expect(s.publisher.state).toBe("idle");
  });

  it("marks everything done when the run is done", () => {
    const s = deriveAgentStates("done", []);
    expect(Object.values(s).every((a) => a.state === "done")).toBe(true);
  });
});

describe("groupStream", () => {
  it("groups consecutive events by agent (newest first) and nests tool calls", () => {
    const events = [
      ev("scout", "start", "Scanning", 0),
      ev("scout", "tool", "YOUTUBE_LIST_MOST_POPULAR_VIDEOS", 1, { latencyMs: 400 }),
      ev("scout", "end", "10 safe", 2),
      ev("you", "gate", "Waiting for a topic pick", 3),
    ];
    const groups = groupStream([...events].reverse());
    expect(groups.map((g) => g.agent)).toEqual(["you", "scout"]);
    expect(groups[1]!.items.map((i) => i.message)).toEqual(["10 safe", "Scanning"]);
    expect(groups[1]!.tools.map((t) => t.message)).toEqual(["YOUTUBE_LIST_MOST_POPULAR_VIDEOS"]);
  });
});

describe("buildTimeline", () => {
  it("gives each agent segment a duration, cost and token total", () => {
    const events = [
      ev("scout", "start", "Scanning", 0),
      ev("scout", "end", "done", 4),
      ev("writer", "start", "Writing", 10),
      ev("writer", "tool", "Claude", 16, { costUsd: 0.012, detail: { inputTokens: 1000, outputTokens: 500 } }),
      ev("critic", "end", "Draft 1", 18),
      ev("writer", "end", "3 drafts ready", 20),
    ];
    const tl = buildTimeline(events);
    expect(tl.segments.map((s) => s.agent)).toEqual(["scout", "writer", "critic"]);
    expect(tl.segments[0]).toMatchObject({ durationMs: 4000 });
    expect(tl.segments[1]).toMatchObject({ durationMs: 10_000, costUsd: 0.012, tokens: 1500 });
    expect(tl.totalCostUsd).toBeCloseTo(0.012, 6);
    expect(tl.totalMs).toBe(20_000);
  });
});

describe("deriveDirector", () => {
  it("shows the latest decision, where it sent the run, and how many calls it has made", () => {
    const events = [
      ev("director", "end", "10 safe topics found. Your pick.", 1, { detail: { from: "scout", next: "pick", action: "route" } }),
      ev("director", "end", "Topic picked. Writer, you're up.", 5, { detail: { from: "pick", next: "writer", action: "route", to: "writer", brief: "Write three drafts on the picked topic." } }),
    ];
    expect(deriveDirector("drafting", events)).toMatchObject({ state: "conducting", line: "Topic picked. Writer, you're up.", next: "writer", decisions: 2, brief: "Write three drafts on the picked topic." });
  });
  it("is waiting on you at a gate, done when the run is done, and idle with no run", () => {
    expect(deriveDirector("awaiting_gate_a", []).state).toBe("waiting");
    expect(deriveDirector("done", []).state).toBe("done");
    expect(deriveDirector(null, []).state).toBe("idle");
    expect(deriveDirector("failed", []).state).toBe("error");
  });
});

describe("buildTimeline without the Director", () => {
  it("leaves the Director's instant decisions out of the per-agent bars", () => {
    const tl = buildTimeline([ev("scout", "start", "a", 0), ev("director", "end", "route", 1), ev("scout", "end", "b", 2)]);
    expect(tl.segments.map((s) => s.agent)).toEqual(["scout"]);
  });
});

describe("hub and spokes", () => {
  it("has one spoke per agent and one for you, all from the Director", () => {
    expect(SPOKES.map((s) => s.id)).toEqual(["scout", "writer", "critic", "voice", "render", "publisher", "you"]);
  });

  it("puts the brief on the spoke of the agent the Director is talking to; the rest are quiet", () => {
    const s = deriveSpokes(deriveAgentStates("drafting", [ev("writer", "start", "Writing", 1)]));
    expect(s.writer).toMatchObject({ state: "working", line: "out" });
    expect(s.scout).toMatchObject({ state: "done", line: "done" });
    expect(s.critic).toMatchObject({ state: "idle", line: "idle" });
    expect(s.you).toMatchObject({ state: "done", gate: null });
  });

  it("folds your three approvals into one spoke that names the one waiting", () => {
    const s = deriveSpokes(deriveAgentStates("awaiting_gate_b", []));
    expect(s.you).toMatchObject({ state: "waiting", gate: "B", line: "out" });
    expect(deriveSpokes(deriveAgentStates("scouting", [])).you).toMatchObject({ state: "idle", gate: null });
  });

  it("lists the Director's recent calls newest first, with who it briefed", () => {
    const events = [
      ev("director", "end", "Starting the run.", 0, { detail: { from: "start", next: "scout", action: "route", to: "scout", brief: "Scan" } }),
      ev("scout", "end", "10 safe", 1),
      ev("director", "end", "Your pick.", 2, { detail: { from: "scout", next: "pick", action: "route" } }),
    ];
    expect(directorLog(events, 5).map((d) => [d.from, d.next, d.line])).toEqual([
      ["scout", "pick", "Your pick."],
      ["start", "scout", "Starting the run."],
    ]);
  });
});
