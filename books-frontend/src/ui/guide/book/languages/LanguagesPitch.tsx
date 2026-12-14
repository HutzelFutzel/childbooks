"use client";

/**
 * Why a book in more than one language (docs/MULTI_LANGUAGE.md, "Adding and
 * removing languages"): shown at the top of "+ Add a language" while the book
 * is in one language, so a parent learns what it does before they choose.
 *
 * A small page writes itself in: the same line in three languages, each in
 * its own ink, the lead first and the others under it. Then three short
 * points: up to three languages on every page, rewritten (rhymes, tone and
 * names kept) rather than translated word for word, and kept in step when the
 * story changes. The lines ink in once when the panel opens (docs/MOTION.md:
 * an entrance, never a loop); with reduced motion they are simply there.
 */
import { useRef } from "react";
import { Languages, Music2, RefreshCw } from "lucide-react";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE } from "../../motion";

/** The sample's inks: the lead's dark ink, the second language's softer gray, the third's warm tone. */
const SAMPLE_INKS = ["#1f1a17", "#6b6561", "#8a4a2f"] as const;

export function LanguagesPitch() {
  const t = useGuideT("languages");
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { ease: GSAP_EASE } });
      tl.from("[data-sample-page]", { opacity: 0, y: 6, duration: DURATION.base });
      tl.fromTo(
        "[data-sample-line]",
        { clipPath: "inset(0 100% 0 0)", opacity: 0.4 },
        { clipPath: "inset(0 0% 0 0)", opacity: 1, duration: DURATION.slow, stagger: 0.22 },
        "-=0.1",
      );
      tl.from("[data-sample-tag]", { opacity: 0, x: -4, duration: DURATION.fast, stagger: 0.22 }, "<0.2");
      tl.from("[data-pitch-point]", { opacity: 0, y: 6, duration: DURATION.base, stagger: 0.08 }, "-=0.3");
    },
    { scope: root },
  );

  const lines = [
    { tag: t("pitch.sampleTagMain"), text: t("pitch.sample1") },
    { tag: t("pitch.sampleTag2"), text: t("pitch.sample2") },
    { tag: t("pitch.sampleTag3"), text: t("pitch.sample3") },
  ];
  const points = [
    { icon: Languages, title: t("pitch.upToThree"), body: t("pitch.upToThreeBody") },
    { icon: Music2, title: t("pitch.notWordForWord"), body: t("pitch.notWordForWordBody") },
    { icon: RefreshCw, title: t("pitch.inStep"), body: t("pitch.inStepBody") },
  ];

  return (
    <div ref={root} className="space-y-3">
      <div data-sample-page aria-hidden className="space-y-1.5 rounded-2xl bg-paper-100 px-3.5 py-3 ring-1 ring-ink-100">
        {lines.map((line, i) => (
          <div key={line.tag} className="flex items-baseline gap-2">
            <span data-sample-tag className="w-6 shrink-0 text-xs font-medium uppercase tracking-wide text-ink-400">
              {line.tag}
            </span>
            <span data-sample-line className="font-serif text-sm leading-snug" style={{ color: SAMPLE_INKS[i] }}>
              {line.text}
            </span>
          </div>
        ))}
      </div>
      <ul className="space-y-2">
        {points.map(({ icon: Icon, title, body }) => (
          <li key={title} data-pitch-point className="flex gap-2.5">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-ink-50 text-ink-600">
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink-900">{title}</span>
              <span className="block text-xs text-ink-500">{body}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
