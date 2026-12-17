"use client";

/**
 * "Start with the cover": the second way forward under the packs when the
 * Sparks cover the book's cover but not the whole book. The sheets and covers
 * are drawn now; the pages keep their price, frozen for the admin's freeze
 * length (`SparksConfig.priceFreezeHours`), and are offered on the pages card.
 *
 * It is offered beside the main button too, when the Sparks cover the whole
 * book (`alongside`): a reader may want to see the cover before the pages.
 *
 * It splits the payment, it is never a cheaper deal: the note says what the
 * pages will cost, for how long, and that the story is fixed from here, as
 * drawing the book fixes it. The end is a time, never a ticking countdown.
 */
import { ImageIcon, Lock, Sparkles } from "lucide-react";
import { useLocale } from "next-intl";
import { coversFirstSplit, offersCoversFirst, type GenerationQuote } from "../../../core/billing/generationQuote";
import { priceFreezeHoursOf } from "../../../core/config/sparks";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useGuideT } from "../intl";
import { WellButton } from "./wellKit";

/**
 * When a freeze ends, as a reader would say it: the time today, "tomorrow" and
 * the time, or the weekday and the time further out.
 */
export function freezeEndLabel(until: number, locale: string, now = Date.now()): string {
  const end = new Date(until);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(end);
  const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(end) - day(new Date(now))) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) {
    const tomorrow = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(1, "day");
    return `${tomorrow} ${time}`;
  }
  const weekday = new Intl.DateTimeFormat(locale, days < 7 ? { weekday: "short" } : { weekday: "short", month: "short", day: "numeric" }).format(end);
  return `${weekday} ${time}`;
}

export function CoversFirstOption({
  quote,
  balance,
  starting,
  onStart,
  alongside = false,
}: {
  quote: GenerationQuote;
  balance: number;
  starting: boolean;
  onStart: () => void;
  /** Offered beside an affordable book, not instead of it: only the covers must be affordable. */
  alongside?: boolean;
}) {
  const t = useGuideT("chrome");
  const hours = useAppConfigStore((s) => priceFreezeHoursOf(s.sparks));
  const split = coversFirstSplit(quote);
  if (!split) return null;
  if (alongside ? balance < split.covers.maximumSparks : !offersCoversFirst(quote, balance)) return null;
  const pages = split.pages.units.length;
  return (
    <div className="flex w-full flex-col gap-2.5">
      <div className="flex items-center gap-3 text-xs text-ink-400" aria-hidden>
        <span className="h-px flex-1 bg-ink-900/10" />
        {t("coversFirstOr")}
        <span className="h-px flex-1 bg-ink-900/10" />
      </div>
      <div className="flex flex-col items-start gap-2 rounded-2xl bg-ink-900/[0.03] px-3.5 py-3 ring-1 ring-ink-900/6">
        <WellButton
          kind="option"
          busy={starting}
          disabled={starting}
          icon={<ImageIcon className="size-4 text-brand-600" aria-hidden />}
          onClick={onStart}
        >
          {t("coversFirst")}
          <span className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-ink-900/6 px-2 py-0.5 text-xs font-semibold tabular-nums">
            <Sparkles className="size-3 text-brand-600" aria-hidden />
            <span className="sr-only">{t("sparks", { sparks: split.covers.maximumSparks })}</span>
            <span aria-hidden>{split.covers.maximumSparks}</span>
          </span>
        </WellButton>
        <p className="text-xs leading-snug text-ink-600">
          {t(alongside ? "coversFirstLaterNote" : "coversFirstNote", { count: pages, sparks: split.pages.maximumSparks, hours })}
        </p>
        <p className="flex items-start gap-1.5 text-xs leading-snug text-ink-500">
          <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
          {t("coversFirstFixes")}
        </p>
      </div>
    </div>
  );
}

/** Above the pages card while their price is frozen: what is held, and until when. */
export function FrozenPagesNote({ pages, sparks, until }: { pages: number; sparks: number; until: number }) {
  const t = useGuideT("chrome");
  const locale = useLocale();
  return (
    <p className="flex max-w-prose items-start gap-2 text-sm leading-snug text-ink-600">
      <Lock className="mt-0.5 size-3.5 shrink-0 text-brand-600" aria-hidden />
      <span>{t("pagesFrozen", { count: pages, sparks, until: freezeEndLabel(until, locale) })}</span>
    </p>
  );
}
