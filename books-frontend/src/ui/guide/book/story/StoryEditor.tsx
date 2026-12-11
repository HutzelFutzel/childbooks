"use client";

/**
 * The story editor: one layout in every state.
 *
 *   ┌──────────────────────────────┬───────────────┐
 *   │ page (the story's words)     │ rail head     │
 *   │                              ├───────────────┤
 *   │                              │ rail body     │
 *   ├──────────────────────────────┴───────────────┤
 *   │ status bar                                   │
 *   └──────────────────────────────────────────────┘
 *
 * Writing, waiting for the guide and reviewing its changes happen in the same
 * frame: the page keeps its type, width and place, and only what the rail and
 * the status bar hold changes, in place. Changes are asked for in the chat;
 * nothing here asks the guide for anything. A review marks each change on the
 * page and gives it a card beside its words; a decision applies at once and the
 * review closes by itself when every change is decided.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getBookLanguage } from "../../../../core/config/bookLanguages";
import { resolveAudienceProfile } from "../../../../core/config/audience";
import type { resolveStoryCraft } from "../../../../core/config/storyCraft";
import { wordCount } from "../../../../core/story/brief";
import { restoreModelLineBreaks } from "../../../../core/story/lineBreaks";
import {
  buildStoryMergePlan,
  STORY_EDIT_SCOPE_ERROR,
  type StoryRevisionDecision,
} from "../../../../core/story/revision";
import type { StoryMark } from "../../../../core/story/storyMark";
import type { Project } from "../../../../core/types";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import type { useStoryRevision } from "../../../studio/story/useStoryRevision";
import type { StoryHistoryOptions } from "../../../studio/story/storyUndo";
import { useGuideT } from "../../intl";
import { DURATION, EASE_EXIT, exitFast, GSAP_EASE, moveBase } from "../../motion";
import { StoryFacts } from "../StoryFacts";
import { ChangeCard } from "./ChangeCard";
import { NARROW_WIDTH, PAGE_COLUMN } from "./pageStyle";
import { changeViews, pageRuns } from "./reviewModel";
import { scrollPageTo } from "./scrollPage";
import { StoryPolishPage, StoryStreamPage } from "./StoryStreamPage";
import { endStoryStream, usePolishSummary, useStoryStreamFor } from "../../../../state/storyStream";
import { StoryEditPage } from "./StoryEditPage";
import { LengthNote, RailHead, RailPlaceholders, type RailHeadState } from "./StoryRail";
import { StoryReviewPage } from "./StoryReviewPage";
import { StoryStatusBar, type StatusState } from "./StoryStatusBar";
import { useReviewLinks } from "./useReviewLinks";

/** A story shorter than this is not a story yet. */
const READY_CHARS = 20;
/** After the last decision: long enough to see it settle, and to undo it. */
const AUTO_FINISH_MS = 1100;

type RevisionFlow = ReturnType<typeof useStoryRevision>;

export interface HandOverAction {
  label: string;
  hint: string;
  waiting: boolean;
  onClick: () => void;
}

export function StoryEditor({
  project,
  craft,
  onChange,
  writing,
  translating,
  revisionFlow,
  mark,
  onMark,
  handOver,
  onStop,
}: {
  project: Project;
  craft: ReturnType<typeof resolveStoryCraft>;
  onChange: (text: string, options?: StoryHistoryOptions) => void;
  writing: boolean;
  translating: boolean;
  revisionFlow: RevisionFlow;
  mark: StoryMark | null;
  onMark: (mark: StoryMark | null) => void;
  handOver?: HandOverAction;
  /** Stop the draft being written. */
  onStop?: () => void;
}) {
  const t = useGuideT("storyEditor");
  const tChrome = useGuideT("chrome");
  const storyText = project.config.storyText;
  const language = getBookLanguage(project.config.contentLocale);
  // The words of the draft being written, as they come, and then until the
  // page has shown the last of them (`settling`): only then is it editable.
  const run = project.authoringState?.storyRun;
  const stream = useStoryStreamFor(project.id, run && !run.translating ? run.startedAt : undefined);
  const settling = Boolean(stream?.settling);
  const streamed = (stream?.story.trim() || stream?.previous.trim()) && (writing || settling) ? stream : null;
  const polishing = Boolean(stream?.polishing);
  // What the editor did to the story just written, said once it is on the page.
  const lastPolish = usePolishSummary();
  const polishSummary =
    lastPolish.projectId === project.id && run?.startedAt === lastPolish.startedAt ? lastPolish.summary : null;
  const polishReason = polishing ? (stream?.reason ?? null) : null;
  // The first draft dims and waits for the second pass's first words.
  const polishWaiting = Boolean(streamed && polishing && !streamed.story.trim());
  const streamStartedAt = stream?.startedAt;
  const onRevealed = useCallback(() => {
    if (streamStartedAt != null) endStoryStream(streamStartedAt);
  }, [streamStartedAt]);
  const busy = writing || translating || Boolean(streamed && settling);

  // ── Geometry ──────────────────────────────────────────────────────────
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const railViewRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setNarrow(el.clientWidth < NARROW_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ── The review ────────────────────────────────────────────────────────
  const { revision, saving } = revisionFlow;
  const status = revision?.status;
  const revising = status === "pending" || status === "running";
  const proposal = status === "ready" ? revision?.proposal : undefined;
  const reviewId = proposal ? revision!.id : null;
  const [pausedId, setPausedId] = useState<string | null>(null);
  const reviewing = Boolean(proposal) && pausedId !== reviewId;
  const plan = useMemo(
    () => (proposal && revision ? buildStoryMergePlan(revision.baseStory, storyText, proposal) : null),
    [proposal, revision, storyText],
  );
  const views = useMemo(() => (plan ? changeViews(plan) : []), [plan]);
  const runs = useMemo(() => (plan ? pageRuns(plan, views) : []), [plan, views]);
  const decisions = revision?.decisions;
  const pending = views.filter((view) => !decisions?.[view.id]);
  const unresolvedConflicts = views.filter((view) => view.change.conflict && !decisions?.[view.id]).length;
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const lit = hover ?? active;
  const [popId, setPopId] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);

  // A new review starts on its first change, with nothing open.
  useEffect(() => {
    setActive(null);
    setPopId(null);
  }, [reviewId]);

  // Every change decided: the review closes by itself, after a moment to see it (or undo).
  const { keepSelected, keepAll, discardAll, decide, undecide } = revisionFlow;
  const allDecided = reviewing && views.length > 0 && pending.length === 0;
  useEffect(() => {
    if (!allDecided || saving) return;
    const timer = window.setTimeout(keepSelected, AUTO_FINISH_MS);
    return () => window.clearTimeout(timer);
  }, [allDecided, saving, keepSelected]);

  // A model sometimes writes line breaks as the characters `\n`; the page shows real ones.
  useEffect(() => {
    if (busy) return;
    const restored = restoreModelLineBreaks(storyText);
    if (restored !== storyText) onChange(restored);
  }, [busy, storyText, onChange]);

  const links = useReviewLinks({
    enabled: reviewing && !narrow,
    reviewId,
    views,
    decisions,
    active: lit,
    bodyRef,
    scrollerRef,
    pageRef,
    railViewRef,
    layerRef,
    svgRef,
    spacerRef,
  });

  /** Light a change up (page, pin, line, card) and bring it into view. */
  const focusChange = useCallback(
    (id: string | null, scroll = true) => {
      setActive(id);
      if (!id || !scroll) return;
      const anchor = scrollerRef.current?.querySelector(`[data-anchor="${id}"]`);
      if (anchor && scrollerRef.current) void scrollPageTo(scrollerRef.current, anchor, 0.3);
    },
    [],
  );

  const openPop = useCallback((id: string) => {
    setActive(id);
    setPopId(null);
    const anchor = scrollerRef.current?.querySelector(`[data-anchor="${id}"]`);
    if (anchor && scrollerRef.current) void scrollPageTo(scrollerRef.current, anchor, 0.2).then(() => setPopId(id));
    else setPopId(id);
  }, []);

  const activate = useCallback((id: string) => (narrow ? openPop(id) : focusChange(id, false)), [narrow, openPop, focusChange]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (!pending.length) return;
      const at = pending.findIndex((view) => view.id === active);
      const next = pending[(at + direction + pending.length) % pending.length].id;
      if (narrow) openPop(next);
      else focusChange(next);
    },
    [active, pending, narrow, openPop, focusChange],
  );

  const onDecide = useCallback(
    (id: string, decision: StoryRevisionDecision) => {
      void decide(id, decision);
      const next = pending.find((view) => view.id !== id)?.id ?? null;
      if (popId) {
        if (next) openPop(next);
        else setPopId(null);
      } else setActive(next);
    },
    [decide, pending, popId, openPop],
  );

  // Keys while reviewing: ↑/↓ (or j/k) move between changes, A accepts, R rejects.
  useEffect(() => {
    if (!reviewing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!rootRef.current?.isConnected) return;
      if (event.key === "ArrowDown" || event.key === "j") {
        event.preventDefault();
        step(1);
      } else if (event.key === "ArrowUp" || event.key === "k") {
        event.preventDefault();
        step(-1);
      } else if ((event.key === "a" || event.key === "r") && active && !decisions?.[active]) {
        onDecide(active, event.key === "a" ? "accepted" : "rejected");
      } else if (event.key === "Escape") {
        setPopId(null);
        setActive(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reviewing, step, active, decisions, onDecide]);

  // A popover belongs to where its words were; scrolling closes it.
  const pageTop = useRef(0);
  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    pageTop.current = event.currentTarget.scrollTop;
    if (popId) setPopId(null);
  };
  // The finished draft takes the place of the words being written: the page
  // stays where the reader had followed it to, instead of jumping to the top.
  const wasStreaming = useRef(false);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (wasStreaming.current && !streamed && scroller) scroller.scrollTop = pageTop.current;
    wasStreaming.current = Boolean(streamed);
  }, [streamed]);

  // ── What the rail head and the status bar say ─────────────────────────
  const words = wordCount(storyText);
  const trimmed = storyText.trim();
  const revisionError =
    status === "error" && revision && dismissedError !== revision.id
      ? revision.error === STORY_EDIT_SCOPE_ERROR
        ? tChrome("revisionOutsideMark")
        : tChrome("revisionFailed")
      : null;

  const head: RailHeadState = busy
    ? { kind: "writing", translating, polishing, reason: polishReason, ...(stream?.idea ? { idea: stream.idea, ideaLang: project.config.contentLocale } : {}) }
    : revising
      ? { kind: "revising", instruction: revision!.instruction }
      : proposal
        ? {
            kind: "review",
            instruction: revision!.instruction,
            left: pending.length,
            total: views.length,
            paused: !reviewing,
            onResume: () => setPausedId(null),
          }
        : revisionError
          ? { kind: "error", message: revisionError, onDismiss: () => setDismissedError(revision!.id) }
          : mark
            ? { kind: "marked", text: mark.text, onClear: () => onMark(null) }
            : { kind: "story", words, ...(polishSummary ? { polished: polishSummary } : {}) };

  const [notesOpen, setNotesOpen] = useState(false);
  useEffect(() => {
    if (!narrow) setNotesOpen(false);
  }, [narrow]);

  const status_: StatusState = busy
    ? {
        kind: "writing",
        translating,
        polishing,
        ...(polishing && stream?.previous.trim() ? { keeps: true } : {}),
        ...(writing && onStop ? { onStop } : {}),
      }
    : revising
      ? { kind: "revising" }
      : reviewing
        ? {
            kind: "review",
            views,
            decisions,
            unresolvedConflicts,
            saving,
            narrow,
            onAcceptAll: keepAll,
            onRejectAll: discardAll,
            onPause: () => setPausedId(reviewId),
            onStep: step,
          }
        : {
            kind: "edit",
            words,
            readiness: !trimmed ? "empty" : trimmed.length < READY_CHARS ? "short" : "ready",
            narrow,
            onOpenNotes: () => setNotesOpen((open) => !open),
            handOver,
          };

  // ── Rail body ─────────────────────────────────────────────────────────
  const audience = useAppConfigStore((s) => s.audience);
  const ageWriting = useAppConfigStore((s) => s.ageWriting);
  const storyCraftConfig = useAppConfigStore((s) => s.storyCraft);
  const band = resolveAudienceProfile(project.config.ageRangeId, { audience, ageWriting, storyCraft: storyCraftConfig }).label;
  const notes = (
    <>
      {!busy && <StoryFacts project={project} mark={mark} />}
      <LengthNote words={words} min={craft.structure.minWords} max={craft.structure.maxWords} band={band} />
    </>
  );
  const railKind = busy || revising ? "wait" : reviewing ? "review" : "notes";

  const popView = popId ? views.find((view) => view.id === popId) : undefined;

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      <div
        ref={bodyRef}
        className={cn("relative grid min-h-0 flex-1", narrow ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_19rem]")}
      >
        <svg ref={svgRef} aria-hidden className="pointer-events-none absolute inset-0 z-[1] size-full overflow-visible" />

        <div className="relative z-[2] flex min-h-0 flex-col">
          {narrow && <RailHead state={head} compact />}
          <div
            ref={scrollerRef}
            onScroll={onScroll}
            className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-color:var(--color-ink-200)_transparent] [scrollbar-width:thin]"
          >
            <div ref={pageRef}>
              {streamed ? (
                <AnimatePresence initial={false} mode="wait">
                  {polishWaiting ? (
                    <motion.div key={`polish-${streamed.pass}`} exit={{ opacity: 0, transition: { duration: DURATION.base, ease: EASE_EXIT } }}>
                      <StoryPolishPage
                        previous={streamed.previous}
                        reason={polishReason}
                        steps={stream?.steps ?? []}
                        language={language}
                        scrollerRef={scrollerRef}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`pass-${streamed.pass}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: moveBase }}
                      // Into the polish the words stay where they are: the dimmed page takes over in place.
                      exit={{ opacity: 1, transition: { type: false } }}
                    >
                      <StoryStreamPage
                        text={streamed.story}
                        thought={stream?.thought ?? ""}
                        complete={settling}
                        onRevealed={settling ? onRevealed : undefined}
                        language={language}
                        scrollerRef={scrollerRef}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              ) : busy && !trimmed ? (
                <WritingSkeleton />
              ) : reviewing && reviewId ? (
                <StoryReviewPage
                  reviewId={reviewId}
                  runs={runs}
                  views={views}
                  decisions={decisions}
                  active={lit}
                  onActivate={activate}
                  onHover={setHover}
                />
              ) : (
                <StoryEditPage storyText={storyText} onChange={onChange} onMark={onMark} language={language} readOnly={busy} />
              )}
            </div>
            <div ref={spacerRef} aria-hidden />
            {narrow && popView && (
              <PopCard key={popView.id} anchorId={popView.id} scrollerRef={scrollerRef}>
                <ChangeCard
                  view={popView}
                  decision={decisions?.[popView.id]}
                  active
                  busy={saving}
                  floating
                  onDecide={onDecide}
                  onUndo={(id) => void undecide(id)}
                />
              </PopCard>
            )}
          </div>
        </div>

        {!narrow && (
          <aside className="relative z-[3] flex min-h-0 flex-col border-l border-paper-300 bg-linear-to-b from-paper-200/35 to-paper-200/15">
            <RailHead state={head} />
            <div ref={railViewRef} className="relative min-h-0 flex-1 overflow-hidden" onScroll={(e) => (e.currentTarget.scrollTop = 0)}>
              <AnimatePresence initial={false} mode="wait">
                <motion.div
                  key={railKind}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0, transition: moveBase }}
                  exit={{ opacity: 0, x: 12, transition: exitFast }}
                  className="absolute inset-0"
                >
                  {railKind === "review" ? (
                    <div ref={layerRef} className="absolute inset-x-0 top-0 will-change-transform">
                      {views.map((view) => (
                        <ChangeCard
                          key={view.id}
                          view={view}
                          decision={decisions?.[view.id]}
                          active={lit === view.id}
                          busy={saving}
                          onDecide={onDecide}
                          onUndo={(id) => {
                            void undecide(id);
                            setActive(id);
                          }}
                          onHover={setHover}
                          onActivate={(id) => focusChange(id)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3.5 pb-6 [scrollbar-width:thin]">
                      {railKind === "wait" ? <RailPlaceholders heights={[112, 150, 96]} /> : notes}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </aside>
        )}

        <AnimatePresence>
          {narrow && notesOpen && !reviewing && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0, transition: moveBase }}
              exit={{ opacity: 0, y: 16, transition: exitFast }}
              className="absolute inset-x-3 bottom-3 z-10 flex max-h-[75%] flex-col gap-3 overflow-y-auto rounded-2xl bg-paper-50 p-3.5 shadow-lifted ring-1 ring-ink-900/5"
            >
              {notes}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <StoryStatusBar state={status_} />
      {/* Keeps the cards in step when the rail's own size changes. */}
      <ResizeNudge onResize={links.relayout} />
    </div>
  );
}

/** A narrow page: the change's card opens right under its words. */
function PopCard({
  anchorId,
  scrollerRef,
  children,
}: {
  anchorId: string;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
    const scroller = scrollerRef.current, el = ref.current;
    const anchor = scroller?.querySelector(`[data-anchor="${anchorId}"]`);
    if (!scroller || !el || !anchor) return;
    const s = scroller.getBoundingClientRect(), a = anchor.getClientRects();
    const last = a[a.length - 1] ?? anchor.getBoundingClientRect();
    const left = Math.min(Math.max(12, last.left - s.left - 40), scroller.clientWidth - el.offsetWidth - 12);
    el.style.left = `${left}px`;
    el.style.top = `${last.bottom - s.top + scroller.scrollTop + 8}px`;
    if (!prefersReducedMotion())
      gsap.fromTo(el, { autoAlpha: 0, y: -6, scale: 0.98 }, { autoAlpha: 1, y: 0, scale: 1, duration: DURATION.base, ease: GSAP_EASE });
    },
    { scope: ref, dependencies: [anchorId, scrollerRef], revertOnUpdate: true },
  );
  return (
    <div ref={ref} className="absolute z-20 w-[min(20rem,calc(100%-1.5rem))] [&_article]:shadow-lifted [&_article]:ring-1 [&_article]:ring-ink-900/5">
      {children}
    </div>
  );
}

function WritingSkeleton() {
  return (
    <div className={PAGE_COLUMN} aria-hidden>
      {[0, 1, 2].map((block) => (
        <div key={block} className={cn(block > 0 && "mt-10")}>
          {[92, 100, 78, 0, 96, 86].map((width, line) =>
            width ? (
              <div
                key={line}
                className="mb-[18px] h-3 animate-pulse rounded-full bg-linear-to-r from-ink-100 via-magic-100 to-ink-100 motion-reduce:animate-none"
                style={{ width: `${width}%`, animationDelay: `${(block * 6 + line) * 80}ms` }}
              />
            ) : (
              <div key={line} className="h-5" />
            ),
          )}
        </div>
      ))}
    </div>
  );
}

function ResizeNudge({ onResize }: { onResize: () => void }) {
  useEffect(() => {
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [onResize]);
  return null;
}
