"use client";

import { useEffect } from "react";
import type { GuideMessage } from "../../../core/guide/session";
import { useBookHistory } from "../../../state/bookHistory";
import { useProjectsStore } from "../../../state/projectsStore";
import { useChatStudio } from "../../../state/chatStudio";

/**
 * Whether a reader's message can be undone or redone right now: the one rule,
 * used by the message itself and by the receipt of the change it asked for.
 */
export function useLineUndo(message: GuideMessage | undefined, editable: boolean) {
  const projectId = useProjectsStore((s) => s.currentId) ?? undefined;
  const changeId = message?.changeId;
  // A change made through the book's change log can be taken back after the book
  // is drawn too (it only touches pages); whether it is undone is read from the log.
  useEffect(() => {
    if (projectId && changeId) useBookHistory.getState().hydrate(projectId);
  }, [projectId, changeId]);
  const entryState = useBookHistory((s) =>
    projectId && changeId ? s.logs[projectId]?.entries.find((e) => e.id === changeId)?.state : undefined,
  );
  // While the guide answers, undo and redo would be ignored: they show again once it has.
  const sending = useChatStudio((s) => s.sending);
  if (!message) return { undoable: false, redoable: false, undone: false };
  const tapped = message.keys?.includes("tap") ?? false;
  const undone = entryState === "undone";
  const legacy = Boolean(message.restore || message.before);
  return {
    undone,
    undoable: !sending && !undone && ((editable && (!tapped || legacy)) || entryState === "applied"),
    redoable: !sending && undone && !legacy,
  };
}
