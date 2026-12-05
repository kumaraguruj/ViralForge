"use client";

import type { ContentDraft } from "@viralforge/core/schemas/index";
import { CalendarClock, Globe, Lock, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import { ConfirmDialog, TextDialog } from "./rewrite-dialog";
import { useResume } from "./use-resume";

const field = "w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm outline-none focus:border-brand";

/** datetime-local value read as India time → ISO UTC. */
export const istToUtcIso = (local: string) => new Date(`${local}:00+05:30`).toISOString();

function defaultLocalIst(): string {
  const t = new Date(Date.now() + 2 * 3_600_000 + 5.5 * 3_600_000);
  return t.toISOString().slice(0, 16);
}

export function GateB({ runId, draft, video, channelHandle }: { runId: string; draft: ContentDraft; video: { src: string; thumbnail: string | null }; channelHandle: string }) {
  const { send, pending } = useResume(runId);
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [tags, setTags] = useState(draft.tags.join(", "));
  const [when, setWhen] = useState(defaultLocalIst);
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [sendBack, setSendBack] = useState(false);
  const meta = () => ({ title: title.trim(), description, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_1fr]">
      <div className="mx-auto w-full max-w-[360px]">
        <video data-testid="final-video" src={video.src} controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-2xl border border-[var(--line)] bg-black object-cover" />
      </div>
      <div className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 flex justify-between font-medium">Title <span className="text-[var(--ink-faint)]">{title.length}/100</span></span>
          <input aria-label="Video title" className={field} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Description</span>
          <textarea aria-label="Video description" rows={5} className={field} value={description} onChange={(e) => setDescription(e.target.value)} />
          <span className="mt-1 block text-xs text-[var(--ink-faint)]">Hashtags and “Inspired by: {draft.sourceAttribution}” are added at the end automatically.</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Tags</span>
          <input aria-label="Video tags" className={field} value={tags} onChange={(e) => setTags(e.target.value)} />
        </label>
        <p className="rounded-lg border border-[var(--line)] p-3 text-xs text-[var(--ink-soft)]">
          Every upload goes up private first, is marked as made for adults (not kids), and is labelled as altered or synthetic content because the voice is AI-generated.
        </p>

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={pending || !title.trim()} onClick={() => setConfirmPublic(true)}><Globe size={16} /> Publish now</Button>
          <Button disabled={pending || !title.trim()} onClick={() => send({ type: "private", meta: meta() }, "Uploading as private")}><Lock size={16} /> Upload as private</Button>
          <Button variant="ghost" disabled={pending} onClick={() => setSendBack(true)}><Undo2 size={16} /> Send back to writer</Button>
        </div>

        <div className="flex flex-wrap items-end gap-2 border-t border-[var(--line)] pt-4">
          <label className="text-sm">
            <span className="mb-1 block font-medium">Schedule (India time)</span>
            <input aria-label="Schedule time" type="datetime-local" className={field} value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <Button disabled={pending || !title.trim()} onClick={() => send({ type: "schedule", publishAtUtc: istToUtcIso(when), meta: meta() }, "Scheduled")}><CalendarClock size={16} /> Schedule</Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmPublic}
        onOpenChange={setConfirmPublic}
        title={`Publish to ${channelHandle} now?`}
        description="The Short goes public on YouTube as soon as the upload finishes."
        confirm="Publish now"
        onConfirm={() => send({ type: "publishNow", meta: meta() }, "Publishing")}
      />
      <TextDialog
        open={sendBack}
        onOpenChange={setSendBack}
        title="Send back to the writer"
        description="The approved draft is rewritten with your note, then comes back to you as a script."
        placeholder="e.g. Too slow in the middle; cut the third beat"
        confirm="Send back"
        onConfirm={(feedback) => send({ type: "sendBack", feedback }, "Sent back to the writer")}
      />
    </div>
  );
}
