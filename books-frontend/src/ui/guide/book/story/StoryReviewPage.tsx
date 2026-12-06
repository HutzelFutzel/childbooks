"use client";

/**
 * The page while a proposed change is reviewed: the same sheet, the same type
 * and the same place as the editor, read-only, with each change marked where
 * it lands. When the review opens the strokes sweep in one after another and
 * the pins pop up; nothing else on the page moves.
 */
import { useRef } from "react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_STEADY } from "../../motion";
import { ChangeMark } from "./ChangeMark";
import { PAGE_COLUMN, PAGE_TEXT, pageFont } from "./pageStyle";
import type { ChangeView, PageRun } from "./reviewModel";

export function StoryReviewPage({
  reviewId,
  runs,
  views,
  decisions,
  active,
  onActivate,
  onHover,
}: {
  /** Which review this is: the intro plays once per review. */
  reviewId: string;
  runs: PageRun[];
  views: ChangeView[];
  decisions: Record<string, StoryRevisionDecision> | undefined;
  active: string | null;
  onActivate: (id: string) => void;
  onHover: (id: string | null) => void;
}) {
  const t = useGuideT("storyEditor");
  const root = useRef<HTMLDivElement>(null);

  // Once per review: the strokes sweep in, the pins arrive just behind them.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { stagger: 0.12 } });
      tl.addLabel("strokes")
        .fromTo(
          "[data-change] > ins, [data-change] > del, [data-change] > span",
          { backgroundSize: "0% 100%" },
          { backgroundSize: "100% 100%", duration: DURATION.slow, ease: GSAP_EASE_STEADY },
          "strokes",
        )
        .fromTo(
          "[data-pin]",
          { scale: 0.9, autoAlpha: 0 },
          { scale: 1, autoAlpha: 1, duration: DURATION.slow, ease: GSAP_EASE, clearProps: "transform,opacity,visibility" },
          "strokes+=0.25",
        );
    },
    { scope: root, dependencies: [reviewId], revertOnUpdate: true },
  );

  return (
    <div className={PAGE_COLUMN}>
      <div ref={root} className={PAGE_TEXT} style={pageFont}>
        {runs.map((run, index) => {
          switch (run.type) {
            case "text":
              return <span key={index}>{run.text}</span>;
            case "author":
              return (
                <span
                  key={index}
                  title={t("authorEdit")}
                  className="rounded-sm underline decoration-ink-300 decoration-dotted decoration-2 underline-offset-[5px]"
                >
                  {run.text}
                </span>
              );
            case "change":
              return (
                <ChangeMark
                  key={run.view.id}
                  view={run.view}
                  total={views.length}
                  decision={decisions?.[run.view.id]}
                  active={active === run.view.id}
                  onActivate={onActivate}
                  onHover={onHover}
                />
              );
          }
        })}
      </div>
    </div>
  );
}
