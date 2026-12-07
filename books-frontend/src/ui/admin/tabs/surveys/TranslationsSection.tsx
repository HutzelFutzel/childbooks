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
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import { ImpactNote, Section } from "../products/parts";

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
  const readOnly = useReadOnly();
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

  return (
    <Section
      title="Translations"
      hint="The same survey in other languages. Answers in every language are counted together — only the words change."
      collapsible
      defaultOpen={coverage.done > 0 && coverage.done < coverage.total}
      summary={SURVEY_TRANSLATION_LOCALES.map((l) => {
        const c = translationCoverage(survey, l);
        return `${localeName(l)} ${c.done}/${c.total}`;
      }).join(" · ")}
    >
      <div className="flex flex-wrap items-center gap-3">
        {SURVEY_TRANSLATION_LOCALES.length > 1 && (
          <div role="tablist" className="inline-flex rounded-lg bg-ink-50 p-0.5 ring-1 ring-ink-100 ring-inset">
            {SURVEY_TRANSLATION_LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={l === locale}
                onClick={() => setLocale(l)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium",
                  l === locale ? "bg-white text-ink-900 shadow-sm" : "text-ink-500",
                )}
              >
                {localeName(l)}
              </button>
            ))}
          </div>
        )}
        <div className="flex min-w-48 flex-1 items-center gap-2">
          <Languages className="size-4 text-ink-400" />
          <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100">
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
        <ImpactNote>
          {localeName(locale)} isn&apos;t switched on for customers yet, so for now everyone sees the
          English. Translations saved here appear automatically once the site is published in{" "}
          {localeName(locale)}. Use the preview&apos;s language switch to check them now.
        </ImpactNote>
      )}

      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-ink-400 uppercase">{group.title}</p>
            <div className="space-y-1.5">
              {group.items.map((f) => {
                const value = strings[f.key] ?? "";
                const detail = f.where.includes(" · ") ? f.where.split(" · ")[1] : f.where;
                return (
                  <div key={f.key} className="grid items-start gap-2 sm:grid-cols-2">
                    <div className="rounded-lg bg-ink-50/60 px-3 py-2 text-[13px] text-ink-600">
                      <span className="mb-0.5 block text-[10px] font-medium tracking-wide text-ink-400 uppercase">
                        {detail}
                      </span>
                      {f.base}
                    </div>
                    <textarea
                      rows={Math.max(f.base.length, value.length) > 48 ? 2 : 1}
                      aria-label={`${f.where} in ${localeName(locale)}`}
                      disabled={readOnly}
                      value={value}
                      placeholder={f.base}
                      maxLength={240}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={cn(
                        "h-full min-h-10 w-full resize-none rounded-lg border px-3 py-2 leading-snug text-[13px] text-ink-800 transition outline-none placeholder:text-ink-300 focus:border-brand-400 focus:ring-4 focus:ring-brand-100",
                        value.trim() ? "border-ink-200 bg-white" : "border-dashed border-ink-300 bg-white/60",
                      )}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}
