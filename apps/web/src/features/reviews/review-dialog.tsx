import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ConversationFiles } from "@plugins/files/contract";
import type { TargetInput } from "@plugins/reviews/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { errorMessage } from "@/lib/api";
import { useOptionalHold } from "@/lib/chord";
import { uuidv7 } from "@/lib/ids";
import { conversationStarts } from "@/features/composer/conversation-start";
import { outgoingMessage } from "@/features/composer/use-outbox";
import type { Workspace } from "@/features/conversations/use-workspace";
import { useFolderFiles, useQuery } from "@/features/files/use-folder-files";
import { useProjectBranches } from "@/features/projects/use-project-branches";
import { modelKey, selection } from "@/features/providers/model-selection";
import { prepareReview } from "./commands";
import { ReviewForm, type Step } from "./review-form";
import {
  closeReview,
  type ReviewRequest,
  useReviewRequest,
} from "./review-store";
import { defaultBase, defaultTarget } from "./targets";

const PAGE = 50;
/** The model of the last review this page started: the next one starts with it. */
let lastModel: { model: ModelSelection; thinking: ThinkingLevel } | undefined;

/**
 * Starts a review of the open conversation: a centered dialog on a desktop, a bottom sheet on a phone. Opened through
 * `openReview` by `/review`, the header's Reviews button, and the Changes panel.
 */
export function ReviewDialog({ ws }: { ws: Workspace }) {
  const request = useReviewRequest();
  const mobile = useIsMobile();
  const [step, setStep] = useState<Step>("summary");
  const open =
    !!request && request.parent === ws.active.id && !!ws.active.conversation;
  const change = (
    next: boolean,
    details?: { reason?: string; cancel?: () => void },
  ) => {
    if (next) return;
    // Escape in a picker goes back to the summary, as Back does.
    if (details?.reason === "escape-key" && step !== "summary") {
      details.cancel?.();
      setStep("summary");
      return;
    }
    setStep("summary");
    closeReview();
  };
  const body = open && (
    <Body
      // A new request starts the form over.
      key={JSON.stringify(request)}
      ws={ws}
      request={request}
      mobile={mobile}
      step={step}
      setStep={setStep}
    />
  );
  if (mobile)
    return (
      <Sheet open={open} onOpenChange={change}>
        <SheetContent
          side="bottom"
          className="flex h-[85dvh] max-h-[85dvh] flex-col gap-0"
        >
          <SheetTitle className="px-4 pt-4 pb-2 text-base">
            Review changes
          </SheetTitle>
          {body}
        </SheetContent>
      </Sheet>
    );
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-0 p-0 sm:max-w-md">
        <DialogTitle className="px-4 pt-5 pb-3">Review changes</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  ws,
  request,
  mobile,
  step,
  setStep,
}: {
  ws: Workspace;
  request: ReviewRequest;
  mobile: boolean;
  step: Step;
  setStep: (step: Step) => void;
}) {
  const [, navigate] = useLocation();
  const { active, choice } = ws;
  const parent = request.parent;
  const projectId = active.conversation?.projectId ?? null;
  const files = useFolderFiles();
  // Watched while the dialog is open: edits made outside the agent's tool rounds count as uncommitted.
  useOptionalHold(ConversationFiles, { conversation: parent, watch: true });
  const [limit, setLimit] = useState(PAGE);
  const log = useQuery(files.queries.log(0, limit));
  const branches = useProjectBranches(projectId);
  const worktree = ws.worktrees.of(parent);
  const base = defaultBase(worktree?.base, branches.branches?.local);
  const [model, setModel] = useState(
    () =>
      request.model ??
      lastModel ??
      (choice.model && choice.thinking
        ? { model: choice.model, thinking: choice.thinking }
        : undefined),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(request.error ?? "");
  // Mounted only for the current request: dismissing, replacing, or leaving it unmounts this body, and a prepare
  // that answers after that starts nothing.
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  // The default target needs the changes, the latest commit, and the base: the form waits for them.
  const loaded =
    files.ready &&
    (log.value !== undefined || log.error !== undefined) &&
    (!projectId ||
      branches.branches !== undefined ||
      branches.error !== undefined);
  if (!loaded)
    return (
      <p role="status" className="flex items-center gap-2 p-4">
        <Spinner /> Loading…
      </p>
    );
  const target =
    request.target ??
    defaultTarget({
      changes: files.changes.length,
      worktree: !!worktree,
      branch: files.repo?.branch,
      base,
      latest: log.value?.commits[0]?.hash,
    });
  async function start(
    target: TargetInput,
    instructions: string,
    autoReport: boolean,
  ) {
    if (!model) {
      setError("Choose a model.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const prepared = await prepareReview({
        parent,
        target,
        instructions,
        autoReport,
      });
      if (!current.current) return;
      lastModel = model;
      // The page opens the review at once; its create runs whenever the page is connected.
      const id = uuidv7();
      conversationStarts.add({
        id,
        projectId,
        worktree: null,
        review: {
          parent,
          target: prepared.target,
          draft: { target, instructions, autoReport },
        },
        model: model.model,
        thinking: model.thinking,
        message: outgoingMessage(uuidv7(), prepared.content, "steer"),
      });
      closeReview();
      navigate(`/c/${id}`);
    } catch (reason) {
      if (current.current) setError(errorMessage(reason));
    } finally {
      if (current.current) setPending(false);
    }
  }
  const selected =
    model &&
    choice.models.find(
      (each) => modelKey(selection(each)) === modelKey(model.model),
    );
  return (
    <ReviewForm
      changes={files.changes.length}
      commits={{
        list: log.value?.commits,
        error: log.error,
        more: !!log.value?.more && limit < 200,
        loadMore: () => setLimit((value) => Math.min(200, value + PAGE)),
      }}
      branches={{ value: branches.branches, error: branches.error }}
      base={base}
      initial={{
        target,
        instructions: request.instructions ?? "",
        autoReport: request.autoReport ?? false,
      }}
      model={
        <ModelThinkingPicker
          models={choice.models}
          value={selected}
          thinking={model?.thinking ?? null}
          thinkingFor={choice.thinkingFor}
          onChange={(next, thinking) =>
            setModel({
              model: next,
              thinking: thinking ?? model?.thinking ?? "off",
            })
          }
          variant="outline"
          align="end"
        />
      }
      working={active.running}
      pending={pending}
      error={error}
      mobile={mobile}
      step={step}
      onStepChange={setStep}
      onStart={(target, instructions, autoReport) =>
        void start(target, instructions, autoReport)
      }
    />
  );
}
