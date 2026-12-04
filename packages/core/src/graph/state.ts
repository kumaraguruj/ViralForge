import { Annotation } from "@langchain/langgraph";
import type { ContentDraft, Language, RenderJobState, RewriteEntry, RunStatus, TrendCandidate, UploadResult, VideoAsset } from "../schemas";
import type { PublishDecision } from "../agents/publisher";
import { EMPTY_BUDGET, type DirectorBudget, type Next, type Step } from "./director";

export type Route = "pick" | "creator" | "gateA" | "producer" | "gateB" | "publisher" | "end" | null;

const last = <T>(fallback: () => T) => Annotation<T>({ reducer: (_prev, next) => next, default: fallback });

/** LangGraph state; mirrors the GraphState Zod schema plus routing/decision fields. Persisted by the checkpointer. */
export const PipelineState = Annotation.Root({
  runId: last<string>(() => ""),
  channelId: last<string>(() => ""),
  language: last<Language>(() => "ta"),
  candidates: last<TrendCandidate[]>(() => []),
  selectedCandidateId: last<string | null>(() => null),
  drafts: last<ContentDraft[]>(() => []),
  rewriteHistory: last<RewriteEntry[]>(() => []),
  rewriteTarget: last<string | null>(() => null),
  pendingFeedback: last<string | null>(() => null),
  approvedDraftId: last<string | null>(() => null),
  renderHash: last<string | null>(() => null),
  renderJob: last<RenderJobState | null>(() => null),
  videoAsset: last<VideoAsset | null>(() => null),
  publishDecision: last<PublishDecision | null>(() => null),
  uploadResult: last<UploadResult | null>(() => null),
  status: last<RunStatus>(() => "scouting"),
  errors: last<string[]>(() => []),
  route: last<Route>(() => null),
  /** The step that just reported to the Director. */
  lastStep: last<Step | null>(() => null),
  /** Where the Director sent the run next. */
  directorNext: last<Next | null>(() => null),
  directorBudget: last<DirectorBudget>(() => EMPTY_BUDGET),
  /** A retryable failure the step handed to the Director instead of stopping the run. */
  failure: last<{ step: Step; message: string } | null>(() => null),
});

export type PipelineValues = typeof PipelineState.State;
export type PipelineUpdate = typeof PipelineState.Update;
