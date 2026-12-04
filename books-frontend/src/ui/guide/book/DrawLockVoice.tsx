"use client";

/**
 * The draw lock in the reader's language.
 *
 * `DrawLockVoice` (mounted once by each studio) hands the translated wording to
 * `state/drawLockState`, so a change refused outside React is told in the same
 * words, as a toast. `DrawLockNote` is the line a disabled control shows.
 */
import { useCallback, useEffect } from "react";
import { Lock } from "lucide-react";
import type { DrawLockReason } from "../../../core/book/drawLock";
import { setDrawLockRefusalHandler, setDrawLockVoice } from "../../../state/drawLockState";
import { notify } from "../../lib/notify";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";

export function useDrawLockWords(): (reason: DrawLockReason) => string {
  const t = useGuideT("chrome");
  return useCallback(
    (reason: DrawLockReason) => {
      switch (reason.code) {
        case "page":
          if (reason.cover === "front") return t("lockFrontCover");
          if (reason.cover === "back") return t("lockBackCover");
          return t("lockPage", { n: reason.page ?? "" });
        case "book":
          return t("lockBook");
        case "person":
          return t("lockPerson", { name: reason.name });
      }
    },
    [t],
  );
}

export function DrawLockVoice() {
  const t = useGuideT("chrome");
  const words = useDrawLockWords();
  useEffect(() => {
    setDrawLockVoice(words);
    // One toast per refused change; the same reason twice in a row is one toast.
    let last = "";
    let lastAt = 0;
    setDrawLockRefusalHandler((reasons) => {
      const text = words(reasons[0]!);
      const now = Date.now();
      if (text === last && now - lastAt < 4_000) return;
      last = text;
      lastAt = now;
      notify.info(t("lockRefused"), text);
    });
    return () => {
      setDrawLockVoice(null);
      setDrawLockRefusalHandler(null);
    };
  }, [words, t]);
  return null;
}

/** Why the controls beside it are disabled. Nothing when they are not. */
export function DrawLockNote({ reason, className }: { reason: DrawLockReason | null; className?: string }) {
  const words = useDrawLockWords();
  if (!reason) return null;
  return (
    <p
      role="status"
      className={cn(
        "flex items-start gap-1.5 rounded-md bg-magic-50 px-2 py-1.5 text-[11px] leading-snug text-magic-800 ring-1 ring-inset ring-magic-200",
        className,
      )}
    >
      <Lock className="mt-px size-3 shrink-0" aria-hidden />
      <span>{words(reason)}</span>
    </p>
  );
}
