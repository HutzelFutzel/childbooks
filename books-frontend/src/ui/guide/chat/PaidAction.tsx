"use client";

/**
 * The one coral button. It fetches its estimate as it appears and starts
 * exactly the batch that estimate covers, once. When the balance can't cover
 * it, the same place offers the packs that do; the purchase comes
 * back to this book and the same estimate.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Loader2, Sparkles } from "lucide-react";
import type { GenerationQuote, GenerationQuoteUnit } from "../../../core/billing/generationQuote";
import type { SparkPack } from "../../../core/config/sparks";
import { buySparkPack } from "../../../platform/payments";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSparkPackCurrency } from "../../hooks/useBuyerCurrency";
import { useAuthStore } from "../../../state/authStore";
import { notify } from "../../lib/notify";
import {
  holdKeptQuote,
  quoteKey,
  SPARKS_ARRIVING_MS,
  sparksPaidAt,
  takeResumeDraw,
  useChatStudio,
} from "../../../state/chatStudio";
import { useProjectsStore } from "../../../state/projectsStore";
import { useSparksStore } from "../../../state/sparksStore";
import { cn } from "../../lib/cn";
import { useGuideLabel, useGuideT } from "../intl";
import { SparkPackPicker } from "./SparkPackPicker";
import { Button } from "../../components/Button";
import { beginPayment } from "../../checkout/payment/beginPayment";

export function PaidAction({
  purpose,
  units,
  extraKey = "",
  label,
  start,
  onDefault,
  preset,
  whenShort,
  alongside,
}: {
  purpose: GenerationQuote["purpose"];
  units: GenerationQuoteUnit[];
  extraKey?: string;
  label: string;
  start: (quote: GenerationQuote) => Promise<boolean | void>;
  /** Registers what Enter on an empty field does while this is the well. */
  onDefault?: (run: (() => void) | null) => void;
  /** A price the reader already holds (frozen pages), used instead of a fresh one. */
  preset?: GenerationQuote | null;
  /**
   * A second way forward under the packs while the balance is short, started
   * through the same one-at-a-time confirm as the main button.
   */
  whenShort?: (args: {
    quote: GenerationQuote;
    balance: number;
    starting: boolean;
    run: (start: (quote: GenerationQuote) => Promise<boolean | void>) => void;
  }) => ReactNode;
  /** The same kind of second way forward, under the button while the balance covers it. */
  alongside?: (args: {
    quote: GenerationQuote;
    balance: number;
    starting: boolean;
    run: (start: (quote: GenerationQuote) => Promise<boolean | void>) => void;
  }) => ReactNode;
}) {
  const t = useGuideT("chrome");
  const key = useMemo(() => quoteKey(purpose, units, extraKey), [purpose, units, extraKey]);
  const slot = useChatStudio((s) => s.quotes[key]);
  const starting = useChatStudio((s) => s.starting === key);
  // Only one paid start at a time: while another is on its way, this one waits, visibly.
  const otherStarting = useChatStudio((s) => s.starting !== null && s.starting !== key);
  const ensureQuote = useChatStudio((s) => s.ensureQuote);
  const confirm = useChatStudio((s) => s.confirm);
  const balance = useSparksStore((s) => s.balance);
  const balanceLoading = useSparksStore((s) => s.loading);

  useEffect(() => {
    void ensureQuote(key, purpose, units, preset);
    // `units` is folded into `key`; a preset is the same price while it lasts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ensureQuote, purpose, preset?.id, preset?.expiresAt]);

  const quote = slot?.status === "ready" ? slot.quote : null;
  const short = quote && !balanceLoading && balance < quote.maximumSparks;
  const run = () => {
    if (quote && !short) void confirm(key, start);
  };

  useEffect(() => {
    onDefault?.(quote && !short ? run : null);
    return () => onDefault?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, short, onDefault]);

  // Back from buying the Sparks for exactly this: start it once they've landed.
  useEffect(() => {
    if (quote && !short && !balanceLoading && takeResumeDraw(quote.id)) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, short, balanceLoading]);

  if (short && quote) {
    return (
      <div className="flex w-full flex-col gap-3">
        <SparksArriving quoteId={quote.id}>
          <TopUp needed={quote.maximumSparks - balance} quote={quote} quoteSlot={key} />
        </SparksArriving>
        {whenShort?.({
          quote,
          balance,
          starting: starting || otherStarting,
          run: (other) => void confirm(key, other),
        })}
      </div>
    );
  }

  const second =
    quote && !balanceLoading
      ? alongside?.({
          quote,
          balance,
          starting: starting || otherStarting,
          run: (other) => void confirm(key, other),
        })
      : null;

  const main = (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={run}
        disabled={!quote || starting || otherStarting}
        aria-busy={starting || otherStarting}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 rounded-full bg-linear-to-b from-brand-600 to-brand-700 px-5 text-base font-semibold text-white shadow-[0_4px_14px_-4px_rgba(249,106,77,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] ring-1 ring-brand-600/80 transition",
          // No lift on hover: a button that moves out from under the pointer flickers at its edge.
          "hover:from-brand-700 hover:to-brand-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2",
          "disabled:cursor-default disabled:opacity-70",
        )}
      >
        {starting && <Loader2 className="size-4 animate-spin" />}
        {label}
        {/* The price lives on the button it buys, once. */}
        {quote && (
          <span className="-mr-2 ml-0.5 inline-flex items-center gap-1 rounded-full bg-white/22 px-2 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset ring-white/30">
            <Sparkles className="size-3" aria-hidden />
            <span className="sr-only">{t("sparks", { sparks: quote.maximumSparks })}</span>
            <span aria-hidden>{quote.maximumSparks}</span>
          </span>
        )}
      </button>
      {!quote && (
        <p className="flex items-center gap-1.5 text-xs text-ink-500">
          <Sparkles className="size-3 text-ink-400" aria-hidden />
          {slot?.status === "error" ? (
            <button type="button" onClick={() => void ensureQuote(key, purpose, units, preset)} className="underline underline-offset-2">
              {t("estimateFailed")}
            </button>
          ) : (
            <span>{t("estimating")}</span>
          )}
        </p>
      )}
    </div>
  );
  if (!second) return main;
  return (
    <div className="flex w-full flex-col gap-3">
      {main}
      {second}
    </div>
  );
}

/**
 * Back from paying for Sparks that haven't been credited yet: say they are on
 * their way rather than offer the same pack again. The action starts by itself
 * when they land (`takeResumeDraw`). Past {@link SPARKS_ARRIVING_MS} the pack
 * shows again, so a credit that never comes is not a dead end.
 */
function SparksArriving({ quoteId, children }: { quoteId: string; children: ReactNode }) {
  const t = useGuideT("chrome");
  const [paidAt, setPaidAt] = useState(() => sparksPaidAt(quoteId));
  useEffect(() => {
    const at = sparksPaidAt(quoteId);
    setPaidAt(at);
    if (at === null) return;
    const timer = setTimeout(() => setPaidAt(sparksPaidAt(quoteId)), Math.max(0, at + SPARKS_ARRIVING_MS - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [quoteId]);
  if (paidAt === null) return <>{children}</>;
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-ink-600">
      <Loader2 className="size-4 animate-spin text-ink-400" aria-hidden />
      {t("sparksArriving")}
    </p>
  );
}

/**
 * Not enough Sparks: the packs that cover this, bought in place (the middle one
 * preselected). The purchase comes back to this book and the same estimate.
 */
export function TopUp({ needed, quote, quoteSlot }: { needed: number; quote: GenerationQuote; quoteSlot: string }) {
  const label = useGuideLabel();
  const packs = useAppConfigStore((s) => s.sparks.packs);
  const currency = useSparkPackCurrency();
  const projectId = useProjectsStore((s) => s.currentId);
  const balance = useSparksStore((s) => s.balance);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const [busy, setBusy] = useState(false);
  if (!packs.some((p) => p.active)) return null;
  const buy = async (pack: SparkPack) => {
    setBusy(true);
    try {
      const start = await buySparkPack(pack.id, currency, undefined, projectId ?? undefined, quote.id);
      if (start.quoteExpiresAt) holdKeptQuote(quoteSlot, quote, start.quoteExpiresAt);
      const paying = beginPayment(start, {
        kind: "sparks",
        title: `${(pack.sparks + pack.bonusSparks).toLocaleString()} Sparks`,
        detail: pack.label,
      });
      if (paying === "sheet") setBusy(false);
    } catch (err) {
      setBusy(false);
      notify.error(err, "Couldn't start checkout. Please try again.");
    }
  };
  // Guests can't buy Sparks: the way forward is an account, not a button that fails.
  if (accessLevel === "guest") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-start gap-1.5">
        <Button
          type="button"
          onClick={() => openAuthDialog("drawBook")}
          
        >
          {label("createAccount")}
        </Button>
      </motion.div>
    );
  }
  return (
    <SparkPackPicker
      packs={packs}
      currency={currency}
      needed={needed}
      balance={balance}
      cost={quote.maximumSparks}
      perPicture={quote.units.length > 0 ? quote.maximumSparks / quote.units.length : undefined}
      busy={busy}
      onBuy={(pack) => void buy(pack)}
    />
  );
}
