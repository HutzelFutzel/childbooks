"use client";

import { useRef } from "react";
import { Languages } from "lucide-react";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import { StarRating } from "./StarRating";
import { useEditMode } from "./editMode";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { languageLabel, type DisplayStory } from "@/core/config/customerStories";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";

/**
 * Phase 5b — "Customer stories".
 *
 * **Rendered only when at least one story is published.** Stories come from the
 * admin (Marketing → Homepage → Customer stories) as a list of any length; each
 * has a quote, an author, an optional detail line and an optional 1–5 star
 * rating (stars appear only on stories that have one). Nothing is invented and
 * no review structured data is emitted: these are testimonials we host
 * ourselves, which search engines don't treat as independent reviews.
 *
 * - A story written in another language than the page's shows its machine
 *   translation as the quote, plainly marked "Translated from {language}", with
 *   the customer's untouched original beneath it (and `lang` set on both for
 *   screen readers and search engines). Until a translation exists the original
 *   is shown as is.
 * - Empty + not editing → `null` (no eyebrow, no mascots, no placeholder).
 * - Empty + an admin editing the page → a clear hint so the section can still be
 *   found; visitors never see it.
 * - Layout adapts to the count so a single quote never looks stranded:
 *   1 → one centred card · 2 → two columns (stacked on mobile) ·
 *   3+ → three-up grid on desktop, two-up on tablet, and a scroll-snap row on
 *   phones with the next card peeking in (keyboard-focusable).
 * - The eyebrow row's hairline is the divider the mascot quartet stands on.
 * - Responsive GSAP (`gsap.matchMedia()`): desktop draws the rule, pops the
 *   mascots and staggers the cards; mobile/tablet only fades the header (the
 *   snap row is never animated). Reduced motion: static.
 */
export function CustomerStories({
  stories,
  locale,
  images,
  text,
}: {
  stories: DisplayStory[];
  /** The page's language: names the languages in the translation notices. */
  locale: string;
  images: SiteImagesMap;
  text: SiteTextMap;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const editing = useEditMode((s) => s.enabled);
  const mascots = images["testimonials.mascots"];
  const count = stories.length;
  const visible = count > 0 || editing;

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        const peek = root.querySelector("[data-stories-mascots]");
        const copy = root.querySelectorAll("[data-stories-copy]");
        const cards = root.querySelectorAll("[data-story-card]");
        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.querySelector("[data-stories-row]"), start: "top 88%", once: true },
        });
        if (rule) tl.from(rule, { scaleX: 0, duration: 0.9, ease: "power3.out" });
        if (peek) tl.from(peek, { y: 40, opacity: 0, duration: 0.8, ease: "power3.out" }, 0.45);
        tl.from(copy, { y: 18, opacity: 0, stagger: 0.12, duration: 0.65, ease: "power2.out" }, 0.55);
        if (cards.length) {
          tl.from(cards, { y: 26, opacity: 0, stagger: 0.12, duration: 0.7, ease: "power3.out" }, 0.8);
        }
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        gsap.from(root.querySelectorAll("[data-stories-mascots],[data-stories-copy]"), {
          y: 14,
          opacity: 0,
          stagger: 0.08,
          duration: 0.6,
          ease: "power2.out",
          scrollTrigger: { trigger: root.querySelector("[data-stories-row]"), start: "top 92%", once: true },
        });
      });
    },
    { scope: sectionRef, dependencies: [visible, count], revertOnUpdate: true },
  );

  if (!visible) return null;

  const carousel = count >= 3;

  return (
    <section
      ref={sectionRef}
      id="customer-stories"
      aria-label="Customer stories"
      className="relative overflow-x-clip bg-canvas pb-16 pt-24 sm:pt-32 lg:pb-20 lg:pt-40"
    >
      <div className="mx-auto max-w-6xl px-6">
        <div data-stories-row className="relative">
          <SectionEyebrow>
            <EditableText
              slotId="testimonials.eyebrow"
              as="span"
              defaultValue="CUSTOMER STORIES"
              serverValue={text["testimonials.eyebrow"]}
            />
          </SectionEyebrow>

          {/* Quartet stands on the rule: bottom edge = vertical centre of the eyebrow row */}
          <div
            data-stories-mascots
            className="absolute bottom-1/2 right-0 w-40 translate-y-px sm:right-4 sm:w-52 lg:right-10 lg:w-64"
          >
            <EditableImage
              slotId="testimonials.mascots"
              serverUrl={mascots?.imageUrl}
              alt={mascots?.alt}
            />
          </div>
        </div>

        <div className="mt-8 max-w-xl">
          <div data-stories-copy>
            <EditableText
              slotId="testimonials.heading"
              as="h2"
              defaultValue="What families are saying"
              serverValue={text["testimonials.heading"]}
              className="text-editorial-h2 font-bold text-ink-900"
            />
          </div>
          <div data-stories-copy>
            <EditableText
              slotId="testimonials.subhead"
              as="p"
              multiline
              defaultValue="Kind words from families who have made a book with us."
              serverValue={text["testimonials.subhead"]}
              className="text-editorial-body mt-3 whitespace-pre-line text-ink-700"
            />
          </div>
        </div>

        {count === 0 ? (
          <p className="mt-10 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/60 p-6 text-sm text-ink-700">
            <strong className="text-ink-900">No customer stories are published yet,</strong> so visitors
            don’t see this section at all. Add real quotes (with the customer’s permission) in{" "}
            <em>Admin → Marketing → Homepage → Customer stories</em>.
          </p>
        ) : (
          <ul
            tabIndex={carousel ? 0 : undefined}
            aria-label={carousel ? "Customer stories" : undefined}
            className={cn(
              "mt-10",
              count === 1 && "mx-auto max-w-xl",
              count === 2 && "mx-auto grid max-w-4xl gap-5 md:grid-cols-2 md:gap-6",
              carousel &&
                cn(
                  "-mx-6 flex snap-x snap-mandatory gap-4 overflow-x-auto px-6 pb-4 scroll-px-6",
                  "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                  "md:mx-0 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-3",
                ),
            )}
          >
            {stories.map((story) => (
              <li
                key={story.id}
                data-story-card
                className={cn(
                  "h-full",
                  carousel && "w-[82vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none",
                )}
              >
                <figure className="relative flex h-full flex-col rounded-2xl border border-ink-100 bg-white p-6 shadow-soft sm:p-7">
                  <span
                    aria-hidden
                    className="font-editorial pointer-events-none absolute right-5 top-2 text-6xl leading-none text-brand-200"
                  >
                    ”
                  </span>
                  {story.rating !== undefined && <StarRating rating={story.rating} className="mb-3" />}
                  <blockquote
                    lang={story.lang}
                    className="font-editorial text-[1.05rem] italic leading-relaxed text-ink-900 sm:text-[1.15rem]"
                  >
                    <p>“{story.quote}”</p>
                  </blockquote>
                  {story.translation && (
                    <TranslationNote
                      translation={story.translation}
                      locale={locale}
                      translatedLabel={text["testimonials.translatedLabel"]}
                      originalLabel={text["testimonials.originalLabel"]}
                    />
                  )}
                  <figcaption className="mt-auto pt-5 text-sm leading-snug">
                    <span className="font-semibold text-ink-900">{story.author}</span>
                    {story.detail && (
                      <span lang={story.lang} className="block text-ink-600">
                        {story.detail}
                      </span>
                    )}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * The marker + the original under a translated quote. The marker sits right under
 * the quote (not in a tooltip) so nobody can read our wording as the customer's,
 * and the original, detail line included, is in plain sight rather than behind a
 * toggle. The translated detail line under the name is covered by the same marker.
 */
function TranslationNote({
  translation,
  locale,
  translatedLabel,
  originalLabel,
}: {
  translation: NonNullable<DisplayStory["translation"]>;
  locale: string;
  translatedLabel?: string;
  originalLabel?: string;
}) {
  const language = languageLabel(translation.fromLanguage, locale);
  const fill = (template: string) => template.replace("{language}", language);
  return (
    <div className="mt-3 text-sm leading-snug">
      <p className="inline-flex items-center gap-1.5 rounded-full bg-ink-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-600 ring-1 ring-inset ring-ink-100">
        <Languages className="size-3" aria-hidden />
        {fill(translatedLabel?.trim() || "Translated from {language}")}
      </p>
      <div className="mt-3 rounded-lg bg-ink-50/70 px-3 py-2.5 ring-1 ring-inset ring-ink-100">
        <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">
          {fill(originalLabel?.trim() || "Original ({language})")}
        </p>
        <p lang={translation.fromLanguage} className="font-editorial mt-1 italic text-ink-700">
          “{translation.originalQuote}”
        </p>
        {translation.originalDetail && (
          <p lang={translation.fromLanguage} className="mt-1 text-xs text-ink-500">
            {translation.originalDetail}
          </p>
        )}
      </div>
    </div>
  );
}
