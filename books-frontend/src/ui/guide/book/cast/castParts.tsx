"use client";

/**
 * Small pieces the cast sheet's stage, reel and lightbox share: what one
 * person's portrait is doing, their age set as a gallery label, and the one
 * field the sheet still edits in place (the name of someone nobody has named).
 */
import { useEffect, useRef, useState } from "react";
import { normalizeAnchorName } from "../../../../core/book/anchorRefs";
import { currentPortrait, portraitStatus } from "../../../../core/guide/portrait";
import type { Project, StoryCastMember } from "../../../../core/types";
import { useBlobUrl } from "../../../hooks/useBlobUrl";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { GSAP_EASE, GSAP_EASE_EXIT, GSAP_EASE_TRAVEL } from "../../motion";
import { useUnitWorking } from "../UnitStatus";
import type { HugoCanvasKind } from "../ArtSlot";
import { useUnitDrawState } from "../useUnitDrawState";

/** Shared easing for the sheet: the studio's curves for landing, travel and leaving. */
export const CAST_EASE = { land: GSAP_EASE, travel: GSAP_EASE_TRAVEL, leave: GSAP_EASE_EXIT } as const;

/** The flip id a person's portrait carries, in the reel and on the stage, so one can grow into the other. */
export const castFlipId = (castId: string) => `cast-${castId}`;

/** The character sheet drawn for this person, matched by cast id, else by name. */
export function characterAnchorOf(project: Project, castId: string, name: string) {
  const anchors = project.anchors ?? [];
  return (
    anchors.find((anchor) => anchor.type === "character" && anchor.castId === castId) ??
    anchors.find(
      (anchor) =>
        anchor.type === "character" &&
        !anchor.castId &&
        normalizeAnchorName(anchor.name) === normalizeAnchorName(name),
    )
  );
}

/** One person's portrait and whether it is being drawn or prepared right now. */
export function useCastPortrait(project: Project, member: StoryCastMember) {
  const portrait = currentPortrait(project, member.id);
  const url = useBlobUrl(portrait?.blobId);
  const name = member.name.trim();
  const characterAnchor = characterAnchorOf(project, member.id, name);
  const { working, preparing } = useUnitWorking(member.id, characterAnchor?.id, false, Boolean(url));
  return {
    url,
    name,
    characterAnchorId: characterAnchor?.id,
    working,
    preparing,
    stale: portraitStatus(project, member.id) === "stale",
  };
}

/** Longest the reveal may hold the frame after the portrait landed. */
const ARRIVAL_MAX_MS = 2_500;

/**
 * Whether Hugo paints in this person's frame, and in which state: while their
 * first portrait is drawn (a redraw keeps the old one on show under a sheen),
 * and for a moment after it lands so the reveal can play.
 */
export function usePortraitPainting(
  member: StoryCastMember,
  hasArt: boolean,
  working: boolean,
  preparing: boolean,
): { show: boolean; kind: HugoCanvasKind; arriving: boolean; onArrived: () => void } {
  const state = useUnitDrawState(member.id, hasArt);
  const [arriving, setArriving] = useState(false);
  const painted = useRef(false);
  const painting = working && !hasArt;

  useEffect(() => {
    if (painting) {
      painted.current = true;
      return;
    }
    if (hasArt && painted.current) {
      painted.current = false;
      setArriving(true);
      const timer = window.setTimeout(() => setArriving(false), ARRIVAL_MAX_MS);
      return () => window.clearTimeout(timer);
    }
  }, [painting, hasArt]);

  const kind: HugoCanvasKind =
    state.kind === "queued" || state.kind === "waiting" || state.kind === "landing" || state.kind === "failed"
      ? state.kind
      : preparing
        ? "waiting"
        : "drawing";
  return { show: painting || arriving, kind, arriving, onArrived: () => setArriving(false) };
}

/** The age the book uses: given by the author, or only estimated from the story or the picture. */
export function ageOf(member: StoryCastMember) {
  const given = member.age != null || member.ageMonths != null;
  const months = member.age == null && member.ageMonths != null;
  const n = member.age ?? member.ageMonths ?? member.visualAge?.years;
  return n == null ? null : { n, months, given };
}

/** The hover text: the full age, or that it is only an estimate and how to set it. */
function useAgeTitle(member: StoryCastMember) {
  const t = useGuideT("plate");
  const chrome = useGuideT("chrome");
  const age = ageOf(member);
  if (!age) return null;
  const full = age.months ? chrome("ageMonthsValue", { n: age.n }) : chrome("ageYearsValue", { n: age.n });
  return age.given ? full : t("ageEstimatedHint", { age: full });
}

/**
 * The age, read-only, as a quiet "5 yrs" (a number alone could be anything);
 * an estimate reads "About 5 yrs". No age, nothing: the chat asks for it.
 */
export function AgeShort({ member, className }: { member: StoryCastMember; className?: string }) {
  const t = useGuideT("plate");
  const title = useAgeTitle(member);
  const age = ageOf(member);
  if (!age) return null;
  const short = age.months
    ? t("ageMonthsShort", { n: age.n })
    : t(age.given ? "ageYearsShort" : "ageYearsAbout", { n: age.n });
  return (
    <span className={cn("shrink-0 tabular-nums", className)} title={title ?? undefined}>
      {short}
    </span>
  );
}

/** The age as a gallery label: a large numeral with its unit beside it, "about" when only estimated. */
export function AgeMark({ member, tone = "ink" }: { member: StoryCastMember; tone?: "ink" | "light" }) {
  const t = useGuideT("plate");
  const title = useAgeTitle(member);
  const age = ageOf(member);
  if (!age) return null;
  const light = tone === "light";
  return (
    <p className="flex items-baseline gap-2" title={title ?? undefined}>
      {!age.given && (
        <span className={cn("font-editorial text-base italic", light ? "text-white/55" : "text-ink-400")}>
          {t("ageAbout")}
        </span>
      )}
      <span
        className={cn(
          "font-editorial text-5xl leading-none font-light tabular-nums tracking-tight",
          light ? "text-white" : "text-ink-900",
        )}
      >
        {age.n}
      </span>
      <span
        className={cn(
          "text-xs font-medium uppercase tracking-[0.18em]",
          light ? "text-white/60" : "text-ink-400",
        )}
      >
        {t(age.months ? "ageMonthsUnit" : "ageYearsUnit", { n: age.n })}
      </span>
    </p>
  );
}

/** A name set word by word, each word in its own mask so it can rise into place. */
export function MaskedWords({ text, wordClassName }: { text: string; wordClassName?: string }) {
  return (
    <>
      {text.split(/\s+/).map((word, index) => (
        <span key={`${index}-${word}`} className="inline-block overflow-hidden pb-[0.12em] align-bottom">
          <span data-word className={cn("inline-block", wordClassName)}>
            {word}
          </span>
          {" "}
        </span>
      ))}
    </>
  );
}

export function PlateInput({
  value,
  onCommit,
  placeholder,
  disabled,
  autoFocus,
  className,
}: {
  value: string;
  /** Resolve to false when the change was refused: the field then shows what the book still says. */
  onCommit: (value: string) => void | boolean | Promise<boolean | void>;
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = async () => {
    if (draft.trim() === value.trim()) return;
    if ((await onCommit(draft.trim())) === false) setDraft(value);
  };
  return (
    <input
      value={draft}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      aria-label={placeholder}
      onBlur={() => void commit()}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className={cn(
        "bg-transparent transition placeholder:text-ink-400 focus:outline-none disabled:opacity-100",
        className,
      )}
    />
  );
}
