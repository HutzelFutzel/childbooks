"use client";

/**
 * The manuscript is a writing surface, not a print preview. It stays stable
 * while the reader writes; physical format is chosen beside the Draw action,
 * where changing it has a visible relationship to the book being produced.
 *
 * The story is changed in the conversation, not here: this surface has no
 * field or button that asks the guide for anything. It is where the story is
 * read, typed and reviewed. A proposed change is reviewed on the same page, in
 * the same frame, as the story is written (`story/StoryEditor.tsx`), and the
 * guide narrates each step in the thread. Typing here never hides the card in
 * the chat (`core/guide/cardDeck.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveStoryCraft } from "../../../core/config/storyCraft";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useStoryRevision } from "../../studio/story/useStoryRevision";
import type { StoryHistoryOptions } from "../../studio/story/storyUndo";
import { useStudio } from "../../studio/StudioContext";
import { useChatStudio } from "../../../state/chatStudio";
import { useGuideLabel, useGuideT } from "../intl";
import { useHandOverStory } from "../useHandOverStory";
import { journeyEntry } from "../../../core/guide/journey";
import { storyHandedOver } from "../../../core/guide/ownWords";
import { StoryboardView } from "./StoryboardView";
import { TitleFields } from "./TitleFields";
import { storyTextHash } from "../../../core/story/revision";
import { useStoryMark } from "../../../state/storyMark";
import { StoryEditor } from "./story/StoryEditor";
import { isMultiLanguage, leadLanguageOf } from "../../../core/book/bookLanguages";
import { LanguageChips } from "./languages/LanguageChips";
import { LanguageChecks, LanguageFilter, LanguageLines } from "./languages/LanguageLines";
import { LanguageLayoutPicker, LanguagePages } from "./languages/LanguagePages";
import { useLanguageView } from "../../../state/languageView";
import { barDivider } from "../../layout/chrome";

/** Revisions the guide already announced as ready, so a tab switch does not say it twice. */
const announced = new Set<string>();

const BUSY_REVISION = new Set(["pending", "running", "ready"]);

export function StoryView({ project, locked, drawOffered = false }: { project: Project; locked: boolean; drawOffered?: boolean }) {
  const { updateStory } = useStudio();
  const storyCraft = useAppConfigStore((s) => s.storyCraft);
  const craft = useMemo(
    () => resolveStoryCraft(project.config.ageRangeId, storyCraft),
    [project.config.ageRangeId, storyCraft],
  );
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  // The guide says how each review ended, so the thread is the whole record.
  const onOutcome = useCallback((outcome: "kept" | "discarded") => {
    if (lockedRef.current) return;
    useChatStudio
      .getState()
      .say([{ key: outcome === "kept" ? "revisionKept" : "revisionDiscarded", priority: "result" }], { unprompted: true });
  }, []);
  const revisionFlow = useStoryRevision({ onOutcome });
  const stopStory = useCallback(() => void useChatStudio.getState().stopStory(), []);
  const discardRevision = revisionFlow.discardAll;
  const reviewReady =
    revisionFlow.revision?.status === "ready" && Boolean(revisionFlow.revision.proposal);
  const run = project.authoringState?.storyRun;
  const writing = run?.status === "running";
  const revisionBusy = !locked && BUSY_REVISION.has(revisionFlow.revision?.status ?? "");

  useEffect(() => {
    if (locked && reviewReady) discardRevision();
  }, [locked, reviewReady, discardRevision]);

  // The changes are marked: say so in the conversation, once per proposal.
  const readyId = reviewReady && !locked ? revisionFlow.revision?.id : undefined;
  useEffect(() => {
    if (!readyId || announced.has(readyId)) return;
    announced.add(readyId);
    useChatStudio.getState().say([{ key: "revisionReady", priority: "result" }], { unprompted: true });
  }, [readyId]);

  // The passage the reader marked is what the next message is about. It only
  // holds while the story is the one it was taken from and can still be edited.
  const mark = useStoryMark((s) => s.mark);
  const setMark = useStoryMark((s) => s.setMark);
  const storyText = project.config.storyText;
  const markable = !locked && !writing && !reviewReady;
  useEffect(() => {
    const held = useStoryMark.getState().mark;
    if (held && (!markable || held.baseHash !== storyTextHash(storyText))) setMark(null);
  }, [markable, storyText, setMark]);
  useEffect(() => () => useStoryMark.getState().setMark(null), []);

  // Whether the story can be handed over right now.
  const setStoryFocus = useChatStudio((s) => s.setStoryFocus);
  const [typing, setTyping] = useState(false);
  const leaveTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setStoryFocus(locked ? null : revisionBusy ? "reviewing" : typing ? "editing" : null);
  }, [locked, revisionBusy, typing, setStoryFocus]);
  useEffect(
    () => () => {
      window.clearTimeout(leaveTimer.current);
      useChatStudio.getState().setStoryFocus(null);
    },
    [],
  );

  const onChange = useCallback(
    (text: string, options?: StoryHistoryOptions) => {
      if (!lockedRef.current) void updateStory({ storyText: text }, options);
    },
    [updateStory],
  );

  // Own words: the way on is under the story, where the reader just pasted it.
  const label = useGuideLabel();
  const t = useGuideT("chrome");
  const handOverStory = useHandOverStory();
  const handOverWaiting = writing || revisionBusy;
  const handOver =
    storyText.trim() && journeyEntry(project) === "own" && !storyHandedOver(project)
      ? {
          label: label("storyIsReady"),
          hint: handOverWaiting ? t("storyDoneWaiting") : t("storyDoneHint"),
          waiting: handOverWaiting,
          onClick: handOverStory,
        }
      : undefined;

  // A book in several languages: the lines in every language (or the one chosen), unless the main
  // language alone is shown, or the story is being written or reviewed (that happens in the main language).
  const several = isMultiLanguage(project.config);
  const show = useLanguageView((s) => s.show[project.id] ?? "all");
  const languageRow = Boolean(storyText.trim()) || several;
  const linesView =
    several && show !== leadLanguageOf(project.config) && !writing && !reviewReady && !revisionBusy && storyText.trim().length > 0;

  return (
    <div className="flex h-full min-h-0 overflow-hidden px-4 py-5 sm:px-6">
      <div
        data-edit="*:story"
        onFocus={(event) => {
          window.clearTimeout(leaveTimer.current);
          // Writing is a field with a caret. A language chip or the layout menu is
          // a tap, not writing: it must not hold the guide's questions back.
          setTyping(isWritingField(event.target));
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          leaveTimer.current = window.setTimeout(() => setTyping(false), 350);
        }}
        className="mx-auto flex h-full min-h-0 w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-paper-50 shadow-lifted ring-1 ring-ink-900/5"
      >
        <TitleFields project={project} locked={locked} busy={writing} divider={!languageRow} />
        {languageRow && (
          <div className="flex flex-col gap-2 border-b border-ink-100 px-5 pt-3 pb-3 sm:px-8">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <LanguageChips project={project} />
              {several && (
                <div className="ml-auto flex items-center gap-2">
                  {project.design && <LanguageLayoutPicker project={project} />}
                  {project.design && <span aria-hidden className={barDivider} />}
                  <LanguageFilter project={project} />
                </div>
              )}
            </div>
            {several && (
              // Gaps, not margins: a list with nothing to say takes no room.
              <div className="hidden flex-col gap-1.5 has-[>:not(:empty)]:flex">
                <LanguageChecks project={project} />
                {project.design && <LanguagePages project={project} />}
              </div>
            )}
          </div>
        )}
        {linesView ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <LanguageLines project={project} readOnly={false} />
          </div>
        ) : locked ? (
          <StoryboardView project={project} drawOffered={drawOffered} />
        ) : (
          <StoryEditor
            project={project}
            craft={craft}
            onChange={onChange}
            writing={writing && !run?.translating}
            translating={writing && run?.translating === true}
            revisionFlow={revisionFlow}
            mark={markable ? mark : null}
            onMark={setMark}
            handOver={handOver}
            onStop={stopStory}
          />
        )}
      </div>
    </div>
  );
}

/** A place the reader types into: a text field or an editable block. */
function isWritingField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return !target.readOnly && !target.disabled;
  if (target instanceof HTMLInputElement) {
    const kind = target.type;
    return !target.readOnly && !target.disabled && (kind === "text" || kind === "search" || kind === "");
  }
  return false;
}
