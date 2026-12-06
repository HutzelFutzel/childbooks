"use client";

/**
 * One proposed change, where it lands in the story.
 *
 * Undecided it is a highlighter stroke over the suggested words (struck words
 * for a removal) with a numbered pin glued to its last word. Decided, the
 * words settle into the plain story the way the decision reads: kept words
 * lose their stroke, dropped words fold away, swapped words cross-fade. Undo
 * draws the stroke back in.
 */
import { useRef, useState } from "react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT, GSAP_EASE_TRAVEL } from "../../motion";
import { KIND_COLORS, tintStyle } from "./pageStyle";
import type { ChangeView } from "./reviewModel";

type Settle = "lift" | "fold" | "swap" | "unstrike";

/** How the words leave the review once decided. */
function settleOf(view: ChangeView, decision: StoryRevisionDecision): Settle {
  const accepted = decision === "accepted";
  switch (view.kind) {
    case "add":
      return accepted ? "lift" : "fold";
    case "del":
      return accepted ? "fold" : "unstrike";
    case "rw":
      return accepted ? "lift" : "swap";
    case "cf":
      return accepted ? "swap" : "lift";
  }
}

/** The words a decided change leaves in the story, with the spaces that join them to it. */
export function finalText(view: ChangeView, decision: StoryRevisionDecision): string {
  return decision === "accepted" ? view.afterRaw : view.beforeRaw;
}

export function ChangeMark({
  view,
  total,
  decision,
  active,
  onActivate,
  onHover,
}: {
  view: ChangeView;
  total: number;
  decision?: StoryRevisionDecision;
  active: boolean;
  onActivate: (id: string) => void;
  onHover: (id: string | null) => void;
}) {
  const t = useGuideT("storyEditor");
  const [shown, setShown] = useState<"mark" | "final">(decision ? "final" : "mark");
  const root = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLElement>(null);
  const redraw = useRef(false);
  const colors = KIND_COLORS[view.kind];

  // Decided: play the settle, then show the plain words. Undone: back to the mark.
  // One context per state: a quick Undo mid-settle reverts it cleanly.
  useGSAP(
    (_context, contextSafe) => {
      const reduce = prefersReducedMotion();
      if (decision && shown === "mark") {
        const finish = contextSafe!(() => setShown("final"));
        const el = word.current;
        if (!el || reduce) {
          finish();
          return;
        }
        const kind = settleOf(view, decision);
        const long = el.textContent!.length > 48 || el.textContent!.includes("\n");
        const tl = gsap.timeline({ onComplete: finish, defaults: { ease: GSAP_EASE_EXIT } });
        tl.to("[data-pin]", { scale: 0, duration: DURATION.fast, ease: GSAP_EASE_EXIT }).addLabel("settle", "<");
        if (kind === "fold" && !long) {
          // An inline run of words has no transform that closes the gap it leaves;
          // the width fold is short and only ever runs on one element.
          tl.set(el, { display: "inline-block", whiteSpace: "nowrap", overflow: "hidden", verticalAlign: "bottom" }, "settle");
          tl.to(el, { width: 0, autoAlpha: 0, paddingLeft: 0, paddingRight: 0, duration: DURATION.slow, ease: GSAP_EASE_TRAVEL }, "settle");
        } else if (kind === "fold" || kind === "swap") {
          tl.to(el, { autoAlpha: 0, duration: DURATION.base, ease: GSAP_EASE_EXIT }, "settle");
        } else {
          tl.to(
            el,
            {
              backgroundSize: "0% 100%",
              backgroundPosition: "100% 0",
              ...(kind === "unstrike" ? { textDecorationColor: "rgba(0,0,0,0)", color: "#14163a" } : {}),
              duration: DURATION.slow,
            },
            "settle",
          );
        }
        return;
      }
      if (!decision && shown === "final") {
        redraw.current = true;
        setShown("mark");
        return;
      }
      if (reduce) return;
      // A swapped word fades in; an undone mark draws its stroke back.
      if (shown === "final" && decision && settleOf(view, decision) === "swap") {
        gsap.fromTo(root.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: DURATION.base, ease: GSAP_EASE, clearProps: "opacity,visibility" });
      }
      if (shown === "mark" && redraw.current && word.current) {
        redraw.current = false;
        gsap.fromTo(word.current, { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: DURATION.slow, ease: GSAP_EASE });
      }
    },
    { scope: root, dependencies: [decision, shown], revertOnUpdate: true },
  );

  if (shown === "final" && decision) {
    return (
      <span ref={root} data-anchor={view.id}>
        {view.detached ? "" : finalText(view, decision)}
      </span>
    );
  }

  const pin = (
    <button
      type="button"
      data-pin={view.id}
      aria-label={t("changeLabel", { kind: t(`kind_${view.kind}`), n: view.n, total })}
      onClick={() => onActivate(view.id)}
      className="mx-[3px] inline-grid size-[19px] -translate-y-[5px] place-items-center rounded-full align-middle font-sans text-[10.5px] font-semibold leading-none text-white shadow-[0_0_0_2.5px_#fffdf9] transition-[scale] hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-400"
      style={{ backgroundColor: colors.solid }}
    >
      {view.n}
    </button>
  );

  if (view.detached) {
    return (
      <span ref={root} data-anchor={view.id} className="whitespace-nowrap">
        {pin}
      </span>
    );
  }

  // The spaces around the words join them to the story; only the words are marked.
  const raw = view.kind === "add" || view.kind === "rw" ? view.afterRaw : view.beforeRaw;
  const lead = raw.match(/^\s*/)![0];
  const trail = raw.slice(lead.length).match(/\s*$/)![0];
  const text = raw.slice(lead.length, raw.length - trail.length);
  const cut = text.search(/\S+\s*$/);
  const head = cut > 0 ? text.slice(0, cut) : "";
  const tail = cut > 0 ? text.slice(cut) : text;
  const Tag = view.kind === "del" ? "del" : view.kind === "cf" ? "span" : "ins";
  return (
    <span
      ref={root}
      data-anchor={view.id}
      data-change={view.id}
      onMouseEnter={() => onHover(view.id)}
      onMouseLeave={() => onHover(null)}
      className="cursor-pointer"
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("[data-pin]")) onActivate(view.id);
      }}
    >
      {lead}
      <Tag
        ref={word as React.RefObject<HTMLModElement & HTMLSpanElement>}
        className="-mx-px rounded-[5px] px-[2px] py-px no-underline transition-shadow"
        style={{
          ...tintStyle(view.kind),
          ...(view.kind === "del"
            ? { textDecoration: "line-through", textDecorationColor: "rgba(194,71,59,.6)", textDecorationThickness: "1.5px", color: colors.ink }
            : {}),
          ...(active ? { boxShadow: `0 0 0 1.5px ${colors.solid}`, color: colors.ink } : {}),
        }}
      >
        {head}
        <span className="whitespace-nowrap">
          {tail}
          {pin}
        </span>
      </Tag>
      {trail}
    </span>
  );
}
