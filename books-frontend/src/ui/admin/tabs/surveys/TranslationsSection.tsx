"use client";

/**
 * The survey in other languages, field by field.
 *
 * Laid out as a two-column sheet — the base (English) text on the left, the
 * translation on the right — rather than a language switch on every field above,
 * because translating is a pass over everything at once, and the sheet makes the
 * gaps obvious. Keys are tied to question and option ids, so reordering the
 * questions never detaches a translation from its text.
 *
 * Anything left blank shows the English, so a survey can go live half-translated;
 * the progress bar is there so that's a decision rather than an accident.
 *
 * Folded by default (most admins don't translate on every edit); the folded bar
 * reads "German 8/12" so the gap is visible without opening it.
 */
import { useState } from "react";
import { Languages } from "lucide-react";
import {
  SURVEY_TRANSLATION_LOCALES,
  translatableFields,
  translationCoverage,
  type Survey,
} from "../../../../core/config/surveys";
import { findLocale } from "../../../../core/i18n/locales";
import { isPublished } from "../../../../core/i18n/publish";
import { Textarea } from "../../../components/Input";
import { cn } from "../../../lib/cn";
import { MoreOptions, Notice } from "../marketing/editorKit";

export function localeName(id: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(id) ?? id;
  } catch {
    return findLocale(id)?.id ?? id;
  }
}

export function TranslationsSection({
  survey,
  onChange,
}: {
  survey: Survey;
  onChange: (patch: Partial<Survey>) => void;
}) {
  const [locale, setLocale] = useState(SURVEY_TRANSLATION_LOCALES[0] ?? "de");
  const fields = translatableFields(survey);
  const coverage = translationCoverage(survey, locale);
  const strings = survey.translations[locale] ?? {};
  const live = isPublished(locale);

  const set = (key: string, value: string) => {
    const next = { ...strings, [key]: value };
    if (!value) delete next[key];
    onChange({ translations: { ...survey.translations, [locale]: next } });
  };

  if (SURVEY_TRANSLATION_LOCALES.length === 0) return null;

  // Group consecutive fields under their heading ("Question 2"), so a long
  // survey reads as a list of questions rather than a wall of inputs.
  const groups: { title: string; items: typeof fields }[] = [];
  for (const f of fields) {
    const title = f.where.split(" · ")[0].startsWith("Question") ? f.where.split(" · ")[0] : "Card";
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.items.push(f);
    else groups.push({ title, items: [f] });
  }

  const summary = SURVEY_TRANSLATION_LOCALES.map((l) => {
    const c = translationCoverage(survey, l);
    return `${localeName(l)} ${c.done}/${c.total}`;
  }).join(" · ");
  const translated = SURVEY_TRANSLATION_LOCALES.reduce(
    (n, l) => n + translationCoverage(survey, l).done,
    0,
  );

  return (
    <MoreOptions
      label="Translations"
      description={summary}
      activeCount={translated}
      defaultOpen={coverage.done > 0 && coverage.done < coverage.total}
    >
      <p className="text-sm text-ink-500">
        The same survey in other languages. Answers in every language are counted together — only
        the words change. Anything blank shows the English.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {SURVEY_TRANSLATION_LOCALES.length > 1 && (
          <div
            role="tablist"
            aria-label="Language"
            className="inline-flex rounded-xl bg-ink-100/80 p-1 ring-1 ring-inset ring-ink-200/60"
          >
            {SURVEY_TRANSLATION_LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={l === locale}
                onClick={() => setLocale(l)}
                className={cn(
                  "rounded-xl px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-400 pointer-coarse:min-h-11",
                  l === locale ? "bg-white text-ink-900 shadow-2xs" : "text-ink-600 hover:text-ink-900",
                )}
              >
                {localeName(l)}
              </button>
            ))}
          </div>
        )}
        <div className="flex min-w-48 flex-1 items-center gap-2">
          <Languages aria-hidden className="size-4 text-ink-400" />
          <span
            role="progressbar"
            aria-label={`${localeName(locale)} translated`}
            aria-valuemin={0}
            aria-valuemax={coverage.total}
            aria-valuenow={coverage.done}
            className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100"
          >
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-full transition-[width]",
                coverage.done === coverage.total ? "bg-success-500" : "bg-brand-400",
              )}
              style={{ width: `${coverage.total ? (coverage.done / coverage.total) * 100 : 0}%` }}
            />
          </span>
          <span className="text-xs text-ink-500 tabular-nums">
            {localeName(locale)} {coverage.done} of {coverage.total}
          </span>
        </div>
      </div>

      {!live && (
        <Notice tone="warning">
          {localeName(locale)} isn&apos;t switched on for customers yet, so for now everyone sees the
          English. Translations saved here appear automatically once the site is published in{" "}
          {localeName(locale)}. Use the preview&apos;s language switch to check them now.
        </Notice>
      )}

      <div className="space-y-5">
        {groups.map((group) => (
          <div key={group.title} className="space-y-2">
            <h4 className="text-sm font-semibold text-ink-800">{group.title}</h4>
            <div className="hidden gap-2 text-xs font-medium text-ink-500 sm:grid sm:grid-cols-2">
              <span>English</span>
              <span>{localeName(locale)}</span>
            </div>
            <div className="space-y-2">
              {group.items.map((f) => {
                const value = strings[f.key] ?? "";
                const detail = f.where.includes(" · ") ? f.where.split(" · ")[1] : f.where;
                return (
                  <div key={f.key} className="grid items-start gap-2 sm:grid-cols-2">
                    <div className="rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-600">
                      <span className="mb-0.5 block text-xs font-medium text-ink-400">{detail}</span>
                      {f.base}
                    </div>
                    <Textarea
                      rows={Math.max(f.base.length, value.length) > 48 ? 2 : 1}
                      aria-label={`${f.where} in ${localeName(locale)}`}
                      value={value}
                      placeholder={f.base}
                      maxLength={240}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={cn(
                        "h-full min-h-10 resize-none",
                        !value.trim() && "border-dashed",
                      )}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </MoreOptions>
  );
}
