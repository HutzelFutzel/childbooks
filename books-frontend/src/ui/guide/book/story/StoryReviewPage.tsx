"use client";

/**
 * The page while a proposed change is reviewed: the same sheet, the same type
 * and the same place as the editor, read-only, with each change marked where
 * it lands. When the review opens the strokes sweep in one after another and
 * the pins pop up; nothing else on the page moves.
 */
import { useLayoutEffect, useRef } from "react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { ChangeMark } from "./ChangeMark";
import { PAGE_COLUMN, PAGE_TEXT, SECTION_GAP, SECTION_HEADING, pageFont } from "./pageStyle";
import type { ChangeView, PageRun } from "./reviewModel";
import { SectionNumber } from "./StoryEditPage";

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

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || prefersReducedMotion()) return;
    const strokes = el.querySelectorAll("[data-change] > ins, [data-change] > del, [data-change] > span");
    const pins = el.querySelectorAll("[data-pin]");
    const tl = gsap.timeline();
    tl.fromTo(strokes, { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.7, ease: "power2.inOut", stagger: 0.12 });
    tl.fromTo(pins, { scale: 0 }, { scale: 1, duration: 0.4, ease: "back.out(2.4)", stagger: 0.12, clearProps: "scale" }, 0.25);
    return () => {
      tl.progress(1).kill();
    };
  }, [reviewId]);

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
            case "heading":
              return (
                <span
                  key={index}
                  className={cn(SECTION_HEADING, "whitespace-normal", index > 0 && SECTION_GAP)}
                >
                  <SectionNumber index={run.index} />
                  <span className="font-sans text-ink-500">{run.title}</span>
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
