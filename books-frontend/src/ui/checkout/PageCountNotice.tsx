"use client";

import { FilePlus2, Info, TriangleAlert } from "lucide-react";
import type { PageTemplate } from "../../core/book/pageTemplates";
import { bindingNoun } from "../../core/fulfillment";
import { BINDINGS } from "../../core/fulfillment/types";
import type { PageCountAlternative, PageCountPlan } from "../../core/print/pageCountPlan";
import { useCheckoutT, type CheckoutKey, type CheckoutT } from "../i18n/checkoutT";
import { Button } from "../components/Button";
import { InfoHint } from "../components/InfoHint";
import { cn } from "../lib/cn";
import { bindingText } from "./FormatPicker";

/**
 * The page arithmetic, said once and plainly: "18 story pages + 2 blank = 20
 * printed pages", why, and what it does to the price.
 *
 * It never blocks. Blank pages are added at the end whatever happens; the notice
 * only makes sure the customer isn't surprised by them, and offers to put them to
 * use. A book that is too long for a binding is the one real limit, and even
 * there the way out is a single button — the nearest binding that takes the book
 * — never a dead end.
 *
 * Three tones, proportionate to what's being asked of the customer:
 *   - a page or two of rounding (`padded`): a quiet note, nothing to decide;
 *   - mostly padding (`padded-heavy`): a warning, with a better binding offered;
 *   - too long: an error, with the binding that does take it.
 */
export function PageCountNotice({
  plan,
  binding,
  alternative,
  onSwitch,
  spareTemplates = [],
  onUseSpare,
  onEditInStudio,
  className,
}: {
  plan: PageCountPlan;
  /** Binding noun for the current choice, e.g. "stapled book". */
  binding: string;
  /** A binding that fits better, when there is one. */
  alternative: PageCountAlternative | null;
  onSwitch: (sku: string) => void;
  /**
   * Pages a customer can turn a spare one into. Back-of-book only, by the
   * caller's choice: a page added at the FRONT moves every later page to the
   * other side of the spread (swapping which margin is the binding), which is
   * something to do while looking at the whole book, not from the order screen.
   */
  spareTemplates?: readonly PageTemplate[];
  onUseSpare?: (template: PageTemplate) => void;
  /** Leave checkout for the studio, for anything that needs the book in view. */
  onEditInStudio?: () => void;
  className?: string;
}) {
  const t = useCheckoutT("pageCount");
  const tb = useCheckoutT("binding");
  if (plan.status === "exact") return null;
  const { headline, detail } = pageCountText(t, plan, localBinding(tb, binding));
  const tooLong = plan.status === "too-long";
  const heavy = plan.status === "padded-heavy";
  const tone = tooLong
    ? "border-danger-200 bg-danger-50 text-danger-700"
    : heavy
      ? "border-accent-200 bg-accent-50 text-accent-800"
      : "border-ink-200 bg-ink-50 text-ink-700";
  const Icon = tooLong || heavy ? TriangleAlert : Info;
  const canUseSpare = !tooLong && plan.blank > 0 && spareTemplates.length > 0 && onUseSpare;

  return (
    <div
      role={tooLong ? "alert" : "note"}
      className={cn("flex items-start gap-2 rounded-xl border px-3.5 py-3 text-sm", tone, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 font-medium">
          {headline}
          {detail && (
            <InfoHint title={headline} align="start" className="text-current opacity-70 hover:opacity-100">
              {detail}
            </InfoHint>
          )}
        </p>
        {tooLong && !alternative && (
          <p className="text-xs leading-relaxed">
            {t("noBinding")}
          </p>
        )}
        {alternative && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button size="sm" variant="secondary" onClick={() => onSwitch(alternative.sku)}>
              {t("switchTo", { binding: localBinding(tb, alternative.label) })}
            </Button>
            <span className="text-xs">
              {alternative.plan.blank === 0
                ? t("altNoBlank")
                : t("altSummary", { printed: alternative.plan.printed, blank: alternative.plan.blank })}
            </span>
          </div>
        )}
        {canUseSpare && (
          <div className="space-y-1.5 pt-1">
            <p className="text-xs font-medium">{t("fillBlank")}</p>
            <div className="flex flex-wrap gap-1.5">
              {spareTemplates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => onUseSpare(template)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-white px-2 text-xs font-medium text-ink-700 shadow-sm ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50"
                >
                  <FilePlus2 className="size-3.5" />
                  {t.has(`template.${template.id}`)
                    ? t(`template.${template.id}` as CheckoutKey<"pageCount">)
                    : template.label}
                </button>
              ))}
            </div>
            {onEditInStudio && (
              <button
                type="button"
                onClick={onEditInStudio}
                title={t("dedicationHint")}
                className="text-xs font-semibold underline underline-offset-2 hover:no-underline"
              >
                {t("dedicationLink")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The binding noun the caller passed (core's English, from `bindingNoun`) in
 * the reader's language; anything unrecognised is shown as given.
 */
function localBinding(tb: CheckoutT<"binding">, noun: string): string {
  const id = BINDINGS.find((b) => bindingNoun(b) === noun);
  return id ? bindingText(tb, id, "noun") : noun;
}

/** `pageCountCopy` (core/print/pageCountPlan), worded from the catalogue. */
function pageCountText(
  t: CheckoutT<"pageCount">,
  plan: PageCountPlan,
  binding: string,
): { headline: string; detail: string } {
  const { story, printed, blank, limits } = plan;
  if (plan.status === "too-long") {
    return {
      headline: t("tooLong", { count: story, binding }),
      detail: t("tooLongDetail", { binding, max: limits.max }),
    };
  }
  if (blank === 0) return { headline: t("noBlank", { count: printed }), detail: "" };
  const why =
    plan.reason === "minimum"
      ? t("whyMinimum", { binding, min: limits.min })
      : limits.step >= 4
        ? t("whySheets", { binding, step: limits.step })
        : t("whyEven", { binding });
  return {
    headline: t("padded", { story, blank, printed }),
    detail: `${why} ${t("blankAdded", { blank, printed })}`,
  };
}
