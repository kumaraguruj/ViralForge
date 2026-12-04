import { z } from "zod";
import { ContentDraft } from "./draft";

export const DraftEdits = ContentDraft.pick({
  hook: true,
  script: true,
  title: true,
  description: true,
  tags: true,
  hashtags: true,
  thumbnailText: true,
}).partial();
export type DraftEdits = z.infer<typeof DraftEdits>;

export const GateADecision = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve"), draftId: z.string().min(1), edits: DraftEdits.optional() }),
  z.object({ type: z.literal("rewrite"), draftId: z.string().min(1), feedback: z.string().trim().min(1) }),
  z.object({ type: z.literal("regenerateAll"), feedback: z.string().optional() }),
  z.object({ type: z.literal("reject"), reason: z.string().optional() }),
]);
export type GateADecision = z.infer<typeof GateADecision>;

export const PickDecision = z.object({ type: z.literal("pickCandidate"), candidateId: z.string().min(1) });
export type PickDecision = z.infer<typeof PickDecision>;

export const PublishMeta = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().max(5000),
  tags: z.array(z.string()),
});
export type PublishMeta = z.infer<typeof PublishMeta>;

const disclosure = { syntheticDisclosureConfirmed: z.boolean().optional() };

export const GateBDecision = z.discriminatedUnion("type", [
  z.object({ type: z.literal("publishNow"), meta: PublishMeta, ...disclosure }),
  z.object({ type: z.literal("private"), meta: PublishMeta, ...disclosure }),
  z.object({ type: z.literal("schedule"), publishAtUtc: z.iso.datetime({ offset: true }), meta: PublishMeta, ...disclosure }),
  z.object({ type: z.literal("sendBack"), feedback: z.string().trim().min(1) }),
]);
export type GateBDecision = z.infer<typeof GateBDecision>;

export const MIN_SCHEDULE_LEAD_MS = 15 * 60 * 1000;

/** Parses a Gate B decision; a schedule must be at least 15 minutes after `now`. */
export function parseGateBDecision(input: unknown, now: Date): GateBDecision {
  const decision = GateBDecision.parse(input);
  if (decision.type === "schedule") {
    const at = Date.parse(decision.publishAtUtc);
    if (at - now.getTime() < MIN_SCHEDULE_LEAD_MS) {
      throw new z.ZodError([
        {
          code: "custom",
          path: ["publishAtUtc"],
          message: "Schedule must be at least 15 minutes from now",
          input: decision.publishAtUtc,
        },
      ]);
    }
  }
  return decision;
}
