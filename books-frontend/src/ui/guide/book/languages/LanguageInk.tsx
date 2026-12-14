"use client";

/**
 * A language's color in the studio (docs/MULTI_LANGUAGE.md, "Colors per
 * language"): the ink dot on its chip and the swatches that change it.
 *
 * The dot is the same ink the pages print the language in (`languageInk`), so
 * the chip and the page agree. When the color changes, the dot eases from the
 * old ink to the new one and a coral ring settles once around it: a
 * `property` change in the studio's motion language (docs/MOTION.md). The page
 * itself plays the edit choreography through `setLanguageColor`.
 */
import { useMemo, useRef } from "react";
import { Check, Pipette, RotateCcw } from "lucide-react";
import type { BookLanguageId } from "../../../../core/config/bookLanguages";
import { leadLanguageOf, otherLanguagesOf } from "../../../../core/book/bookLanguages";
import { chosenLanguageColor, cleanLanguageColor, fadesOnPaper } from "../../../../core/book/languageColors";
import { defaultLanguageInk, languageInk, type LanguageInks } from "../../../../core/book/languageTone";
import { storyBoxOf } from "../../../../core/book/storyBox";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../../core/types";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, EDIT_TONE, GSAP_EASE } from "../../motion";

/** Colors that read as words on a pale page, from quiet to bright. Yellow last: it reads faintly. */
export const LANGUAGE_SWATCHES = [
  { id: "charcoal", color: "#3f3f46" },
  { id: "navy", color: "#1e3a8a" },
  { id: "blue", color: "#2563eb" },
  { id: "teal", color: "#0f766e" },
  { id: "green", color: "#3f6212" },
  { id: "plum", color: "#6b21a8" },
  { id: "rust", color: "#9a3412" },
  { id: "brown", color: "#78350f" },
  { id: "gold", color: "#ca8a04" },
] as const;

const PAPER_INK = { color: "#1f1a17" } as const;

/** The book's story box as most pages show it: what the chips color their dots by. */
function storyBoxLook(project: Project): { color: string; fill?: string } {
  for (const [pageId, page] of Object.entries(project.design?.pages ?? {})) {
    if (pageId === COVER_FRONT_ID || pageId === COVER_BACK_ID) continue;
    const box = storyBoxOf(page);
    if (typeof box !== "string") return box.fill ? { color: box.color, fill: box.fill } : { color: box.color };
  }
  return PAPER_INK;
}

/** Each of the book's languages in the ink it prints in, and in its default ink (no chosen color). */
export function useChipInks(project: Project): { ink: (lang: BookLanguageId) => string; fallback: (lang: BookLanguageId) => string } {
  const { config } = project;
  const box = useMemo(() => storyBoxLook(project), [project]);
  return useMemo(() => {
    const inks: LanguageInks = { lead: leadLanguageOf(config), others: otherLanguagesOf(config), colors: config.languages?.colors };
    return {
      ink: (lang) => languageInk(lang, box, inks),
      fallback: (lang) => defaultLanguageInk(lang, box, inks),
    };
  }, [config, box]);
}

/** A language's ink as a small dot; eases to a new ink and rings once when it changes. */
export function InkDot({ color, className }: { color: string; className?: string }) {
  const dot = useRef<HTMLSpanElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);

  useGSAP(
    () => {
      const el = dot.current;
      if (!el) return;
      const before = shown.current;
      shown.current = color;
      if (before === null || before === color || prefersReducedMotion()) {
        gsap.set(el, { backgroundColor: color });
        return;
      }
      const tl = gsap.timeline();
      tl.fromTo(el, { backgroundColor: before }, { backgroundColor: color, duration: DURATION.slow, ease: GSAP_EASE }, 0);
      tl.fromTo(el, { scale: 1 }, { scale: 1.35, duration: DURATION.fast, ease: GSAP_EASE, yoyo: true, repeat: 1 }, 0);
      if (ring.current) {
        tl.fromTo(
          ring.current,
          { opacity: 0.9, scale: 0.6 },
          { opacity: 0, scale: 2.2, duration: DURATION.settle, ease: GSAP_EASE },
          DURATION.fast,
        );
      }
    },
    { dependencies: [color] },
  );

  return (
    <span aria-hidden className={cn("relative inline-flex size-2.5 shrink-0", className)}>
      <span ref={ring} className="absolute inset-0 rounded-full opacity-0" style={{ boxShadow: `0 0 0 1.5px ${EDIT_TONE.landed}` }} />
      <span ref={dot} className="relative size-full rounded-full ring-1 ring-black/10" />
    </span>
  );
}

/** The menu section that picks a language's color: its usual tone, a row of swatches, or any color. */
export function InkSwatches({
  project,
  lang,
  name,
  onPick,
}: {
  project: Project;
  lang: BookLanguageId;
  name: string;
  onPick: (color: string | null) => void;
}) {
  const t = useGuideT("languages");
  const { fallback } = useChipInks(project);
  const chosen = chosenLanguageColor(project, lang);
  const usual = fallback(lang);
  const custom = chosen && !LANGUAGE_SWATCHES.some((one) => one.color === chosen) ? chosen : null;
  const picker = useRef<HTMLInputElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swatch =
    "relative grid size-8 place-items-center rounded-full ring-1 ring-black/10 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-400 pointer-coarse:size-11";

  return (
    <div className="space-y-2 px-3 py-2.5" role="group" aria-label={t("colorFor", { language: name })}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-ink-700">{t("color")}</p>
        {chosen && fadesOnPaper(chosen) && <p className="text-xs text-ink-500">{t("colorFaint")}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-row
          aria-pressed={!chosen}
          aria-label={t("colorUsual")}
          title={t("colorUsual")}
          onClick={() => onPick(null)}
          className={cn(swatch, !chosen && "ring-2 ring-ink-900 ring-offset-2")}
          style={{ backgroundColor: usual }}
        >
          {chosen ? <RotateCcw className="size-3.5 text-white mix-blend-difference" aria-hidden /> : <Check className="size-3.5 text-white" aria-hidden />}
        </button>
        {LANGUAGE_SWATCHES.map((one) => {
          const on = chosen === one.color;
          return (
            <button
              key={one.id}
              type="button"
              data-row
              aria-pressed={on}
              aria-label={t(`swatch.${one.id}`)}
              title={t(`swatch.${one.id}`)}
              onClick={() => onPick(one.color)}
              className={cn(swatch, on && "ring-2 ring-ink-900 ring-offset-2")}
              style={{ backgroundColor: one.color }}
            >
              {on && <Check className="size-3.5 text-white" aria-hidden />}
            </button>
          );
        })}
        <button
          type="button"
          data-row
          aria-pressed={Boolean(custom)}
          aria-label={t("colorAny")}
          title={t("colorAny")}
          onClick={() => picker.current?.click()}
          className={cn(swatch, "bg-white", custom && "ring-2 ring-ink-900 ring-offset-2")}
          style={custom ? { backgroundColor: custom } : { background: "conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)" }}
        >
          <Pipette className="size-3.5 text-white drop-shadow" aria-hidden />
        </button>
        <input
          ref={picker}
          type="color"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          defaultValue={chosen ?? usual}
          onChange={(event) => {
            // The native picker reports every step of a drag: only the color it settles on is one change (one Undo).
            const clean = cleanLanguageColor(event.target.value);
            if (settle.current) clearTimeout(settle.current);
            if (clean) settle.current = setTimeout(() => onPick(clean), 400);
          }}
        />
      </div>
    </div>
  );
}
