"use client";

import { RotateCcw } from "lucide-react";
import { Field, Input } from "../components/Input";
import { FOIL_STAMP_MAX_CHARS, foilStampReport } from "../../core/fulfillment/lulu/foilStamp";
import { VARIANT_AXIS_DEFS } from "../../core/config/variants";
import { useCheckoutT } from "../i18n/checkoutT";
import { variantText } from "./VariantPicker";

export interface SpineLines {
  title: string;
  author: string;
}

/**
 * The words foil-stamped on a linen book's spine. They start as the book's own
 * title and author and the customer can change them; the preview underneath is
 * exactly what is sent to the printer, so nothing about the spine is a surprise
 * when the book arrives. Clearing both gives a plain spine.
 */
export function SpineStampFields({
  value,
  defaults,
  foilLabel,
  onChange,
}: {
  value: SpineLines;
  defaults: SpineLines;
  foilLabel: string;
  onChange: (next: SpineLines) => void;
}) {
  const t = useCheckoutT("spine");
  const tv = useCheckoutT("variant");
  // The caller names the foil in core's English; say it in the reader's language.
  const foilOption = VARIANT_AXIS_DEFS.foil.options.find((o) => o.label === foilLabel);
  const foilName = foilOption ? variantText(tv, `option.foil.${foilOption.value}.label`, foilLabel) : foilLabel;
  // "gold foil" in English; German keeps its capitalised noun ("in Gold").
  const foil = tv.locale === "en" ? foilName.toLowerCase() : foilName;
  const report = foilStampReport(value);
  const edited = value.title !== defaults.title || value.author !== defaults.author;
  const over = report.length > FOIL_STAMP_MAX_CHARS;
  const notes: string[] = [];
  if (report.removedCharacters) {
    notes.push(t("removedChars"));
  }
  if (report.titleShortened) notes.push(t("titleShortened"));
  if (report.authorDropped) notes.push(t("authorDropped"));

  return (
    <div className="space-y-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-ink-800">{t("title")}</p>
          <p className="text-xs leading-relaxed text-ink-500">
            {t("body", { foil, max: FOIL_STAMP_MAX_CHARS })}
          </p>
        </div>
        {edited && (
          <button
            type="button"
            onClick={() => onChange(defaults)}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
          >
            <RotateCcw className="size-3" /> {t("reset")}
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label={t("titleLabel")} htmlFor="spine-title">
          <Input
            id="spine-title"
            value={value.title}
            maxLength={80}
            placeholder={t("titlePlaceholder")}
            aria-describedby="spine-preview"
            onChange={(e) => onChange({ ...value, title: e.target.value })}
          />
        </Field>
        <Field label={t("authorLabel")} htmlFor="spine-author">
          <Input
            id="spine-author"
            value={value.author}
            maxLength={60}
            placeholder={t("optional")}
            aria-describedby="spine-preview"
            onChange={(e) => onChange({ ...value, author: e.target.value })}
          />
        </Field>
      </div>
      <div id="spine-preview" aria-live="polite" className="space-y-1 text-xs leading-relaxed">
        <p className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 text-ink-700">
            {report.stamp ? (
              t.rich("willRead", {
                stamp: t("quoted", { text: [report.stamp.title, report.stamp.author].filter(Boolean).join(" · ") }),
                b: (c) => <span className="font-semibold">{c}</span>,
              })
            ) : value.title.trim() || value.author.trim() ? (
              t("nothingStampable")
            ) : (
              t("plain")
            )}
          </span>
          <span className={over ? "shrink-0 font-medium text-accent-700" : "shrink-0 text-ink-400"}>
            {Math.min(report.length, 999)} / {FOIL_STAMP_MAX_CHARS}
          </span>
        </p>
        {notes.map((n) => (
          <p key={n} className="text-accent-700">
            {n}
          </p>
        ))}
      </div>
    </div>
  );
}