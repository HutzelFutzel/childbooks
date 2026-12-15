"use client";

/**
 * The text toolbar's color, per language (docs/MULTI_LANGUAGE.md, "Colors per
 * language"). A box that carries the words of more than one of the book's
 * languages shows one color per language instead of one for the box: each is
 * the language's color on every page (`config.languages.colors`, through
 * `useBookLanguages().setLanguageColor`), so the parent changes it where they
 * see it, on the page, and every page follows. "Usual color" goes back to the
 * language's default tone. One Undo step per change; the page plays the
 * `property` edit motion.
 */
import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { getBookLanguage, type BookLanguageId } from "../../core/config/bookLanguages";
import { languageInk } from "../../core/book/languageTone";
import { baseLanguage } from "../../core/languages";
import { useBookLanguages } from "../../state/bookLanguageActions";
import type { TextBox } from "../../core/types";
import { notify } from "../lib/notify";
import { useBookInks } from "./bookLeadLanguage";
import { ColorField } from "./ColorPicker";

/** The book's languages whose words are in this box, the lead first. */
export function useBoxLanguages(box: Pick<TextBox, "paragraphs"> | undefined): BookLanguageId[] {
  const inks = useBookInks();
  return useMemo(() => {
    if (!box || !inks || !inks.others?.length) return [];
    const present = new Set(box.paragraphs.flatMap((p) => p.spans.map((span) => span.source?.lang).filter(Boolean)));
    return [inks.lead, ...inks.others].filter((lang) => present.has(lang));
  }, [box, inks]);
}

function pick(lang: BookLanguageId, color: string | null): void {
  void useBookLanguages.getState().setLanguageColor(lang, color).then((result) => {
    if (!result.ok) notify.info(result.message);
  });
}

/** One color per language in the box; shown only when the box holds more than one. */
export function LanguageInkFields({ box }: { box: Pick<TextBox, "paragraphs" | "color" | "fill"> }) {
  const inks = useBookInks();
  const langs = useBoxLanguages(box);
  if (!inks || langs.length < 2) return null;
  return (
    <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Text color per language">
      {langs.map((lang) => {
        const name = getBookLanguage(lang).endonym;
        const chosen = Boolean(inks.colors?.[lang]);
        return (
          <span key={lang} className="flex items-center gap-0.5">
            <span aria-hidden className="text-xs font-medium text-ink-500 uppercase">
              {baseLanguage(lang)}
            </span>
            <ColorField
              value={languageInk(lang, box, inks)}
              onChange={(color) => pick(lang, color)}
              allowAlpha={false}
              compact
              live={false}
              look="glyph"
              label={`${name} text color, on every page`}
              footer={
                <div className="mt-2 space-y-2 border-t border-ink-100 pt-2">
                  <p className="text-xs text-ink-500">Changes {name} on every page.</p>
                  {chosen && (
                    <button
                      type="button"
                      onClick={() => pick(lang, null)}
                      className="flex h-8 w-full items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-ink-700 hover:bg-ink-50 pointer-coarse:h-11"
                    >
                      <RotateCcw className="size-3.5" aria-hidden />
                      Usual color
                    </button>
                  )}
                </div>
              }
            />
          </span>
        );
      })}
    </div>
  );
}
