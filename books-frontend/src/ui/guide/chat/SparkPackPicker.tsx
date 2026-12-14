"use client";

/**
 * The Sparks packs as three tickets side by side, one coral button under them.
 * Used wherever the chat offers Sparks: when a paid step can't be covered
 * (`TopUp`) and when the reader asks for more (`SparksOffer`).
 *
 * The middle pack is preselected and marked as recommended; a pack too small
 * for the step at hand stays visible but can't be picked, so the choice is
 * always between packs that actually let the step start. Every figure on the
 * card (bonus, saving, pictures it buys) is computed from the live pack
 * config and the estimate, never written by hand.
 *
 * Motion (GSAP, skipped under reduced motion): the tickets rise in one after
 * another; picking one slides the coral ring across with Flip.
 *
 * The button carries the statutory order wording (§ 312j(3) BGB,
 * `checkout.legal.buyNow`) and the price; the chosen ticket shows the Sparks.
 */
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { packTotalSparks, type SparkPack } from "../../../core/config/sparks";
import { formatMoney } from "../../../core/i18n/format";
import { Flip, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL, STAGGER } from "../motion";
import { Button } from "../../components/Button";
import { BindingOrderNote, useEuConsumerRules } from "../../checkout/ConsumerLawNotices";
import { useLegalT } from "../../i18n/legalT";
import { useShipCountry } from "../../hooks/useShipCountry";

const MAX_PACKS = 3;

/**
 * Up to three packs to show, smallest first. Packs that cover `needed` come
 * first in priority; when fewer than three do, the largest of the rest fill
 * the row (shown, but not pickable).
 */
export function packsToOffer(packs: SparkPack[], needed = 0): SparkPack[] {
  const active = packs.filter((p) => p.active).sort((a, b) => packTotalSparks(a) - packTotalSparks(b));
  const covering = active.filter((p) => packTotalSparks(p) >= needed);
  const short = active.filter((p) => packTotalSparks(p) < needed);
  const room = MAX_PACKS - Math.min(MAX_PACKS, covering.length);
  return [...(room > 0 ? short.slice(-room) : []), ...covering.slice(0, MAX_PACKS)];
}

export function SparkPackPicker({
  packs,
  currency,
  needed = 0,
  balance,
  cost,
  perPicture,
  busy,
  onBuy,
  footer,
}: {
  /** All configured packs; the picker chooses which to show. */
  packs: SparkPack[];
  currency: string;
  /** Sparks still missing for the step at hand; smaller packs can't be picked. */
  needed?: number;
  balance: number;
  /** What the step at hand costs, when there is one. */
  cost?: number;
  /** Sparks one picture costs, for "about N more pictures". */
  perPicture?: number;
  busy: boolean;
  onBuy: (pack: SparkPack) => void;
  footer?: ReactNode;
}) {
  const t = useGuideT("chrome");
  // § 312j(3) BGB: the button that leads to the paid order says so, as in
  // every other checkout.
  const { t: legalT } = useLegalT();
  const { detected: detectedCountry } = useShipCountry();
  const euRules = useEuConsumerRules(detectedCountry);
  // In-app, this button only opens the payment step; the binding "buy now" is in there.
  const inAppPayment = useAppConfigStore((st) => st.inAppPayment);
  const buyLabel = legalT(inAppPayment ? "checkout.legal.continueToPayment" : "checkout.legal.buyNow");
  const shown = useMemo(() => packsToOffer(packs, needed), [packs, needed]);
  const covers = (pack: SparkPack) => packTotalSparks(pack) >= needed;
  // For a step at hand, the smallest pack that covers it: the fair pick, and the
  // one that makes "Covers the 84" true with the least money. Without one, the middle.
  const recommended = useMemo(() => {
    if (cost !== undefined && needed > 0) return shown.find(covers) ?? null;
    const middle = shown[Math.floor((shown.length - 1) / 2)];
    return middle && covers(middle) ? middle : shown.find(covers) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, needed, cost]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen = shown.find((p) => p.id === chosenId && covers(p)) ?? recommended;

  // Savings are against the dearest Spark on offer, so each pack says what it saves.
  const perSpark = (pack: SparkPack) => {
    const price = pack.prices[currency];
    return typeof price === "number" && price > 0 ? price / Math.max(1, packTotalSparks(pack)) : null;
  };
  const dearest = Math.max(0, ...shown.map((p) => perSpark(p) ?? 0));
  const saving = (pack: SparkPack) => {
    const value = perSpark(pack);
    if (value === null || dearest <= 0) return 0;
    return Math.round((1 - value / dearest) * 100);
  };
  const price = (pack: SparkPack) => {
    const value = pack.prices[currency];
    return typeof value === "number" ? formatMoney(navigator.language, value, currency) : null;
  };

  const rootRef = useRef<HTMLDivElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);

  // The tickets rise in once, one after another.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-pack-tile]", { y: 14, autoAlpha: 0, duration: DURATION.slow, stagger: STAGGER.base, ease: GSAP_EASE, clearProps: "transform,opacity,visibility" });
    },
    { scope: rootRef },
  );

  // After a pick: the ring glides from the old ticket to the new one.
  useGSAP(
    () => {
      const state = flipState.current;
      flipState.current = null;
      if (!state || prefersReducedMotion()) return;
      Flip.from(state, { targets: "[data-pack-ring]", duration: DURATION.slow, ease: GSAP_EASE_TRAVEL });
    },
    { scope: rootRef, dependencies: [chosen?.id] },
  );

  const pick = (pack: SparkPack) => {
    if (!covers(pack) || pack.id === chosen?.id || busy) return;
    if (rootRef.current) flipState.current = Flip.getState(rootRef.current.querySelectorAll("[data-pack-ring]"));
    setChosenId(pack.id);
  };

  if (shown.length === 0) return null;
  // "Covers it" only says something when some pack on show does not.
  const markCovering = cost !== undefined && needed > 0 && shown.some((pack) => !covers(pack));
  const chosenTotal = chosen ? packTotalSparks(chosen) : 0;
  const left = cost !== undefined ? balance + chosenTotal - cost : balance + chosenTotal;
  const pictures = perPicture && perPicture > 0 && chosen ? Math.floor(Math.max(0, left) / perPicture) : null;

  return (
    <div ref={rootRef} className="flex w-full flex-col gap-3">
      {cost !== undefined && <BalanceRow balance={balance} cost={cost} />}
      <div
        role="group"
        aria-label={t("packsLabel")}
        className={cn("grid gap-2 pt-2.5", shown.length === 1 ? "grid-cols-1" : shown.length === 2 ? "grid-cols-2" : "grid-cols-3")}
      >
        {shown.map((pack) => {
          const selected = pack.id === chosen?.id;
          const enough = covers(pack);
          const save = saving(pack);
          const amount = price(pack);
          return (
            <button
              key={pack.id}
              type="button"
              data-pack-tile
              aria-pressed={selected}
              disabled={!enough || busy}
              onClick={() => pick(pack)}
              className={cn(
                "relative flex min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1.5 pt-[18px] pb-3 text-ink-900 transition duration-300",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400 focus-visible:ring-offset-2",
                selected
                  ? "-translate-y-1 bg-brand-50 shadow-[0_12px_24px_-10px_rgba(224,79,46,0.45)]"
                  : "bg-[linear-gradient(180deg,#fff_0%,#fdfbf7_100%)] shadow-[0_1px_2px_rgba(20,22,58,0.06)] ring-1 ring-ink-900/12",
                enough && !selected && "hover:ring-brand-300",
                !enough && "cursor-not-allowed opacity-55",
                busy && enough && !selected && "cursor-default",
              )}
            >
              {selected && (
                <span
                  aria-hidden
                  data-pack-ring
                  data-flip-id="pack-ring"
                  className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-brand-500"
                />
              )}
              {pack.id === recommended?.id && shown.length > 1 && (
                <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-ink-900 px-2 py-0.5 text-xs font-semibold tracking-wide whitespace-nowrap text-white uppercase">
                  {t("packRecommended")}
                </span>
              )}
              <span className="max-w-full truncate font-display text-sm font-medium text-ink-500">{pack.label}</span>
              <span className="flex items-center gap-1 font-display text-2xl leading-none font-semibold tabular-nums sm:text-[26px]">
                <Sparkles className="size-4 shrink-0 text-brand-600" aria-hidden />
                {packTotalSparks(pack)}
                <span className="sr-only"> Sparks</span>
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
                  pack.bonusSparks > 0 ? "bg-magic-100 text-magic-800" : "invisible",
                )}
              >
                {t("packBonus", { bonus: pack.bonusSparks })}
              </span>
              {amount && <span className="text-sm font-semibold tabular-nums">{amount}</span>}
              <span className="min-h-4 text-xs leading-4 text-ink-500">
                {!enough ? t("packTooSmall") : save > 0 ? t("packSave", { percent: save }) : null}
              </span>
              {markCovering && enough && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                  <Check className="size-3" aria-hidden />
                  {t("packCoversIt")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {chosen && (
        <Button
          type="button"
          onClick={() => onBuy(chosen)}
          disabled={busy}
          className="w-full"
        >
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          <span>{buyLabel}</span>
          {price(chosen) && <span className="font-normal text-white/85">· {price(chosen)}</span>}
        </Button>
      )}
      <p className="-mt-1 text-center text-xs text-ink-500">
        {pictures !== null && (
          <>
            {cost !== undefined && needed > 0
              ? t("packCoversMissing", { missing: needed, count: pictures })
              : cost !== undefined
                ? t("packThenMore", { count: pictures })
                : t("packAbout", { count: pictures })}{" "}
          </>
        )}
        {t("packCheckout")}
      </p>
      {euRules && !inAppPayment && <BindingOrderNote button={buyLabel} />}
      {footer}
    </div>
  );
}

/**
 * What the reader has, what the step costs and what is missing, as three
 * numbers the size of the pack prices, with a bar filled up to the balance.
 * "Missing" is the number the packs below solve, so it carries the accent.
 */
function BalanceRow({ balance, cost }: { balance: number; cost: number }) {
  const t = useGuideT("chrome");
  const missing = Math.max(0, cost - balance);
  const filled = cost > 0 ? Math.max(0, Math.min(100, (balance / cost) * 100)) : 100;
  const cells: { label: string; value: number; accent?: boolean }[] = [
    { label: t("packYouHave"), value: Math.max(0, balance) },
    { label: t("packThisNeeds"), value: cost },
    ...(missing > 0 ? [{ label: t("packMissing"), value: missing, accent: true }] : []),
  ];
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-ink-900/[0.03] px-3.5 py-3 ring-1 ring-ink-900/6">
      <dl className={cn("grid gap-2", cells.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {cells.map((cell) => (
          <div key={cell.label} className="flex min-w-0 flex-col gap-0.5">
            <dt className={cn("truncate text-xs font-medium", cell.accent ? "text-brand-700" : "text-ink-500")}>
              {cell.label}
            </dt>
            <dd
              className={cn(
                "flex items-center gap-1 font-display text-xl leading-none font-semibold tabular-nums",
                cell.accent ? "text-brand-700" : "text-ink-900",
              )}
            >
              <Sparkles className={cn("size-3.5 shrink-0", cell.accent ? "text-brand-600" : "text-ink-400")} aria-hidden />
              {cell.value.toLocaleString()}
            </dd>
          </div>
        ))}
      </dl>
      <span
        aria-hidden
        className="relative block h-1.5 overflow-hidden rounded-full bg-[repeating-linear-gradient(135deg,var(--color-brand-200)_0_4px,var(--color-brand-100)_4px_8px)]"
      >
        <span className="absolute inset-y-0 left-0 rounded-full bg-ink-700" style={{ width: `${filled}%` }} />
      </span>
    </div>
  );
}
