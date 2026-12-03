"use client";

import type { ContentDraft, DraftEdits } from "@viralforge/core/schemas/index";
import { useState } from "react";
import { Button } from "../ui/button";

const field = "w-full rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm outline-none focus:border-violet-400";

/** Inline edits are kept as a diff against the draft and sent with Approve. */
export function DraftEditor({ draft, initial, onSave, onCancel }: { draft: ContentDraft; initial: DraftEdits; onSave: (e: DraftEdits) => void; onCancel: () => void }) {
  const merged = { ...draft, ...initial } as ContentDraft;
  const [hook, setHook] = useState(merged.hook);
  const [title, setTitle] = useState(merged.title);
  const [description, setDescription] = useState(merged.description);
  const [thumbnailText, setThumb] = useState(merged.thumbnailText);
  const [tags, setTags] = useState(merged.tags.join(", "));
  const [lines, setLines] = useState(merged.script.map((b) => b.voiceLine));
  const words = hook.trim().split(/\s+/u).filter(Boolean).length;

  const save = () => {
    const edits: DraftEdits = {};
    if (hook !== draft.hook) edits.hook = hook;
    if (title !== draft.title) edits.title = title;
    if (description !== draft.description) edits.description = description;
    if (thumbnailText !== draft.thumbnailText) edits.thumbnailText = thumbnailText;
    const tagList = tags.split(",").map((t) => t.trim()).filter(Boolean);
    if (tagList.join("|") !== draft.tags.join("|")) edits.tags = tagList;
    if (lines.some((l, i) => l !== draft.script[i]?.voiceLine)) edits.script = draft.script.map((b, i) => ({ ...b, voiceLine: lines[i] ?? b.voiceLine }));
    onSave(edits);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm">
        <span className="mb-1 flex justify-between font-medium">Hook <span className={words > 8 ? "text-rose-500" : "text-[var(--ink-faint)]"}>{words}/8 words</span></span>
        <input aria-label="Hook" className={field} value={hook} onChange={(e) => setHook(e.target.value)} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 flex justify-between font-medium">Title <span className={title.length > 60 ? "text-rose-500" : "text-[var(--ink-faint)]"}>{title.length}/60</span></span>
        <input aria-label="Title" className={field} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="space-y-2">
        <span className="text-sm font-medium">Voice lines</span>
        {lines.map((l, i) => (
          <textarea key={i} aria-label={`Voice line ${i + 1}`} rows={2} className={field} value={l} onChange={(e) => setLines((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Description</span>
        <textarea aria-label="Description" rows={3} className={field} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Thumbnail text</span>
        <input aria-label="Thumbnail text" className={field} value={thumbnailText} onChange={(e) => setThumb(e.target.value)} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Tags</span>
        <input aria-label="Tags" className={field} value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <Button variant="primary" size="sm" onClick={save} disabled={words > 8 || title.length > 60 || !title.trim()}>Save edits</Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
