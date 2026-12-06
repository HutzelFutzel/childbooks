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

  return (
    <div className="flex h-full min-h-0 overflow-hidden px-4 py-5 sm:px-6">
      <div
        data-edit="*:story"
        onFocus={() => {
          window.clearTimeout(leaveTimer.current);
          setTyping(true);
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          leaveTimer.current = window.setTimeout(() => setTyping(false), 350);
        }}
        className="mx-auto flex h-full min-h-0 w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-[#fffdf9] shadow-lifted ring-1 ring-ink-900/5"
      >
        <TitleFields project={project} locked={locked} busy={writing} />
        {locked ? (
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
