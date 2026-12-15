"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Gift, ImageIcon, Loader2, Plus, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { packTotalSparks, type SparksLedgerEntry } from "../../core/config/sparks";
import { CheckoutPriceChangedError, buySparkGift, buySparkPack } from "../../platform/payments";
import { fromMinorUnits, type DigitalQuoteView } from "../../core/billing/printQuote";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useSparkPackCurrency } from "../hooks/useBuyerCurrency";
import { useAuthStore } from "../../state/authStore";
import { useSparksStore } from "../../state/sparksStore";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";
import { PackCouponBox } from "../checkout/PackCouponBox";
import { BindingOrderNote, useEuConsumerRules } from "../checkout/ConsumerLawNotices";
import { useLegalT } from "../i18n/legalT";
import { useShipCountry } from "../hooks/useShipCountry";
import { OffersBlock } from "../layout/OffersBlock";
import { CouponsBlock } from "../layout/CouponsBlock";
import { usePageSparkEstimate } from "../layout/SparkCost";
import { labelFor } from "../layout/SparksBadge";
import { fmtMoney } from "../admin/tabs/products/parts";
import { SheetSection } from "./parts";
import { Button } from "../components/Button";
import { beginPayment } from "../checkout/payment/beginPayment";

/** "2.4¢" — what one Spark costs in a pack, in the currency's small unit. */
function perSpark(price: number, total: number, currency: string): string | null {
  if (total <= 0) return null;
  const minor = (price / total) * 100;
  if (currency === "USD") return `${minor.toFixed(1)}¢`;
  if (currency === "GBP") return `${minor.toFixed(1)}p`;
  if (currency === "EUR") return `${minor.toFixed(1)} ct`;
  return null;
}

/**
 * The Sparks chapter: the balance (and what it's good for), one way to add
 * more — pick a pack, say who it's for, one button that states the charge —
 * and the history written as what actually happened, a day at a time.
 * Same purchase rules as the studio wallet.
 */
export function SparksAccountContent() {
  const balance = useSparksStore((s) => s.balance);
  const loading = useSparksStore((s) => s.loading);
  const ledger = useSparksStore((s) => s.ledger);
  const older = useSparksStore((s) => s.older);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const pageEstimate = usePageSparkEstimate();

  const outOf = !loading && balance <= 0;
  const runningLow = !loading && !outOf && pageEstimate > 0 && balance < pageEstimate;
  const note = outOf
    ? "You're out of Sparks — add some below to keep illustrating."
    : runningLow
      ? "Running low — not quite enough for another page."
      : null;

  return (
    <div className="space-y-12">
      <BalanceCard
        balance={balance}
        loading={loading}
        pagesLeft={pageEstimate > 0 && balance > 0 ? Math.floor(balance / pageEstimate) : null}
        note={note}
        showMembership={accessLevel === "full"}
      />

      {accessLevel === "full" && <OffersBlock open />}
      {accessLevel === "full" && <CouponsBlock open />}

      <TopUp pageEstimate={pageEstimate} />

      <Activity ledger={ledger} older={older} />
    </div>
  );
}

/* ─── Balance ─────────────────────────────────────────────────────────────── */

/**
 * "Add Sparks" on the balance card: glide down to the top-up (clear of the
 * sticky site header), then let the panel glow once so the eye lands on it.
 */
function scrollToTopUp(e: React.MouseEvent<HTMLAnchorElement>) {
  const section = document.getElementById("add-sparks");
  if (!section) return;
  e.preventDefault();
  const reduce = prefersReducedMotion();
  gsap.to(window, {
    scrollTo: { y: section, offsetY: 96, autoKill: true },
    duration: reduce ? 0 : 0.9,
    ease: "power3.inOut",
    overwrite: "auto",
    onComplete: () => {
      const panel = section.querySelector<HTMLElement>("[data-topup]");
      // Keyboard users carry on from the panel's first choice, not the top of the page.
      panel?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
      if (!panel || reduce) return;
      gsap.fromTo(
        panel,
        { boxShadow: "0 0 0 0px rgba(255, 130, 102, 0.45)" },
        { boxShadow: "0 0 0 12px rgba(255, 130, 102, 0)", duration: 0.9, ease: "power2.out", clearProps: "boxShadow" },
      );
    },
  });
}

/**
 * The balance, set on deep indigo with a slow-breathing violet glow (violet is
 * reserved for Sparks and generation) and a few sparks drifting up through it.
 */
function BalanceCard({
  balance,
  loading,
  pagesLeft,
  note,
  showMembership,
}: {
  balance: number;
  loading: boolean;
  pagesLeft: number | null;
  note: string | null;
  showMembership: boolean;
}) {
  const cardRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.to("[data-glow]", { scale: 1.15, opacity: 0.85, duration: 3.2, ease: "sine.inOut", yoyo: true, repeat: -1, stagger: 1.4 });
      gsap.utils.toArray<HTMLElement>("[data-spark]").forEach((spark, i) => {
        gsap.fromTo(
          spark,
          { y: 30, autoAlpha: 0, rotate: 0, scale: 0.6 },
          {
            y: -70 - i * 12,
            rotate: 120,
            scale: 1,
            keyframes: { autoAlpha: [0, 1, 1, 0] },
            duration: 4 + i * 0.7,
            ease: "none",
            repeat: -1,
            delay: i * 1.1,
          },
        );
      });
    },
    { scope: cardRef },
  );

  return (
    <section
      ref={cardRef}
      aria-label="Spark balance"
      className="relative isolate overflow-hidden rounded-3xl bg-ink-900 px-6 py-7 text-white sm:px-9 sm:py-9"
    >
      <div
        data-glow
        aria-hidden
        className="absolute -top-32 -right-20 -z-10 size-96 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-magic-500)_80%,transparent),transparent_68%)] opacity-70"
      />
      <div
        data-glow
        aria-hidden
        className="absolute right-40 -bottom-40 -z-10 size-72 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-brand-500)_55%,transparent),transparent_70%)] opacity-60"
      />
      {["right-[18%] bottom-8 size-3.5", "right-[30%] bottom-4 size-2.5", "right-[10%] bottom-14 size-2", "right-[24%] bottom-16 size-3"].map(
        (pos) => (
          <Sparkles key={pos} data-spark aria-hidden className={`invisible absolute -z-10 text-magic-200 ${pos}`} />
        ),
      )}

      <p className="flex items-center gap-2 text-sm font-medium text-magic-200">
        <Sparkles className="size-4" />
        Spark balance
      </p>
      <p className="mt-4 font-editorial text-6xl leading-none font-bold tracking-[-0.02em] sm:text-7xl">
        {loading ? "—" : <AnimatedNumber value={balance} />}
      </p>
      <p className="mt-4 max-w-md text-base leading-relaxed text-ink-200">
        {pagesLeft !== null && (
          <span className="font-semibold text-white">
            Enough for about {pagesLeft.toLocaleString()} illustrated page{pagesLeft === 1 ? "" : "s"}.{" "}
          </span>
        )}
        Sparks are only used for pictures — writing and editing are always free.
      </p>
      {note && <p className="mt-3 inline-flex rounded-full bg-accent-400/15 px-3 py-1 text-sm font-medium text-accent-200">{note}</p>}
      <div className="mt-7 flex flex-wrap gap-2.5">
        <a
          href="#add-sparks"
          onClick={scrollToTopUp}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink-900 transition hover:bg-magic-50 focus-visible:ring-2 focus-visible:ring-magic-300 focus-visible:outline-none"
        >
          <Plus className="size-4" />
          Add Sparks
        </a>
        {showMembership && (
          <Link
            href="/account/membership"
            className="inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold text-white ring-1 ring-white/25 transition ring-inset hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-magic-300 focus-visible:outline-none"
          >
            Compare memberships
          </Link>
        )}
      </div>
    </section>
  );
}

/* ─── Add Sparks ──────────────────────────────────────────────────────────── */

function SparkGlyph({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} style={style} data-pack-star="">
      <path fill="currentColor" d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5Z" />
    </svg>
  );
}

/**
 * One choice, one button: pick a pack tile, say whether it's for you or a
 * gift, and the button states exactly what will be charged.
 */
function TopUp({ pageEstimate }: { pageEstimate: number }) {
  const sparks = useAppConfigStore((s) => s.sparks);
  const currency = useSparkPackCurrency();
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const [chosen, setChosen] = useState<string | null>(null);
  const [asGift, setAsGift] = useState(false);
  const [busy, setBusy] = useState(false);
  // The selected pack's code quote; picking another pack drops it (a minimum
  // spend can qualify on one pack and not the next).
  const [quote, setQuote] = useState<DigitalQuoteView | null>(null);
  const [couponReset, setCouponReset] = useState(0);
  // § 312j(3) BGB: the button that leads to the paid order says so (see the Sparks wallet in `SparksBadge`).
  const { t: legalT } = useLegalT();
  const { detected: detectedCountry } = useShipCountry();
  const euRules = useEuConsumerRules(detectedCountry);
  // In-app, this button only opens the payment step; the binding "buy now" is in there.
  const inAppPayment = useAppConfigStore((st) => st.inAppPayment);
  const buyLabel = legalT(inAppPayment ? "checkout.legal.continueToPayment" : "checkout.legal.buyNow");

  const packs = sparks.packs.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const priceOf = (pack: (typeof packs)[number]) => {
    const raw = pack.prices[currency];
    return typeof raw === "number" && raw > 0 ? raw : null;
  };
  const selected = packs.find((p) => p.id === chosen) ?? packs[Math.min(1, packs.length - 1)] ?? null;
  const selectedPrice = selected ? priceOf(selected) : null;
  const shownPrice = quote ? fromMinorUnits(quote.lines.totalMinor, quote.lines.currency) : selectedPrice;
  const selectedTotal = selected ? packTotalSparks(selected) : 0;

  // The cheapest Spark on offer earns "Best value" when one pack clearly wins.
  const perSparkValues = packs.map((p) => {
    const price = priceOf(p);
    return price === null ? Infinity : price / Math.max(1, packTotalSparks(p));
  });
  const cheapest = Math.min(...perSparkValues);
  const bestValueId =
    packs.length > 1 && Number.isFinite(cheapest) && perSparkValues.filter((v) => v === cheapest).length === 1
      ? packs[perSparkValues.indexOf(cheapest)].id
      : null;

  const forgetQuote = () => {
    setQuote(null);
    setCouponReset((n) => n + 1);
  };

  const checkout = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const start = asGift
        ? await buySparkGift({
            packId: selected.id,
            currency,
            couponCode: quote?.discount?.code ?? undefined,
            quoteId: quote?.quoteId,
          })
        : await buySparkPack(selected.id, currency, quote?.discount?.code ?? undefined, undefined, undefined, quote?.quoteId);
      const sparks = selected.sparks + selected.bonusSparks;
      const paying = beginPayment(start, {
        kind: asGift ? "gift" : "sparks",
        title: `${sparks.toLocaleString()} Sparks`,
        detail: asGift ? "A gift for someone else" : selected.label,
      });
      if (paying === "sheet") setBusy(false);
    } catch (err) {
      if (err instanceof CheckoutPriceChangedError) forgetQuote();
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
      setBusy(false);
    }
  };

  // Motion: the "For me / As a gift" pill glides; the button label rolls in
  // like an odometer whenever what it says changes; a picked tile springs.
  const rootRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const { contextSafe } = useGSAP(
    () => {
      const reduce = prefersReducedMotion();
      if (pillRef.current) gsap.to(pillRef.current, { xPercent: asGift ? 100 : 0, duration: reduce ? 0 : 0.45, ease: "power3.out" });
      if (labelRef.current && !reduce) {
        gsap.fromTo(labelRef.current, { yPercent: 70, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.35, ease: "power3.out" });
      }
    },
    { scope: rootRef, dependencies: [asGift, selected?.id, shownPrice] },
  );
  const pick = contextSafe((packId: string, el: HTMLElement) => {
    if (packId !== selected?.id) {
      setChosen(packId);
      if (quote) forgetQuote();
    }
    if (prefersReducedMotion()) return;
    gsap.fromTo(el, { scale: 0.95 }, { scale: 1, duration: 0.7, ease: "elastic.out(1, 0.45)", clearProps: "transform" });
    gsap.fromTo(
      el.querySelectorAll("[data-pack-star]"),
      { rotate: -40, scale: 0.4 },
      { rotate: 0, scale: 1, duration: 0.5, ease: "back.out(3)", stagger: 0.05 },
    );
  });

  return (
    <SheetSection id="add-sparks" title="Add Sparks" aside="One-time packs never expire.">
      {accessLevel !== "full" ? (
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">Verify your account to purchase Sparks.</p>
      ) : packs.length === 0 || !selected ? (
        <p className="text-sm text-ink-500">No top-up packs are available right now.</p>
      ) : (
        <section ref={rootRef} data-topup aria-label="Add Sparks" className="rounded-[6px_24px_24px_6px] border border-paper-400 bg-paper-100 p-5 sm:p-7">
          <div role="radiogroup" aria-label="Who are the Sparks for?" className="relative grid max-w-xs grid-cols-2 rounded-full bg-white p-1 ring-1 ring-paper-400">
            <span ref={pillRef} aria-hidden className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-ink-900" />
            {[
              { gift: false, label: "For me", icon: <Sparkles className="size-4" /> },
              { gift: true, label: "As a gift", icon: <Gift className="size-4" /> },
            ].map((opt) => {
              const on = asGift === opt.gift;
              return (
                <button
                  key={opt.label}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setAsGift(opt.gift)}
                  className={cn(
                    "relative z-10 flex h-10 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors duration-300 outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
                    on ? "text-white" : "text-ink-500 hover:text-ink-800",
                  )}
                >
                  {opt.icon}
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div
            role="radiogroup"
            aria-label="Pack"
            className={cn("mt-7 grid gap-3", packs.length >= 3 ? "sm:grid-cols-3" : packs.length === 2 ? "sm:grid-cols-2" : "")}
          >
            {packs.map((pack, i) => {
              const total = packTotalSparks(pack);
              const price = priceOf(pack);
              const on = pack.id === selected.id;
              const stars = [[16], [14, 21], [12, 22, 15]][Math.min(i, 2)];
              const each = price !== null ? perSpark(price, total, currency) : null;
              return (
                <button
                  key={pack.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`${total.toLocaleString()} Sparks${price !== null ? `, ${fmtMoney(price, currency)}` : ""}`}
                  disabled={price === null}
                  onClick={(e) => pick(pack.id, e.currentTarget)}
                  className={cn(
                    "relative flex flex-col items-center rounded-2xl bg-white px-3 pt-6 pb-5 text-center transition-[box-shadow,translate] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 disabled:opacity-50",
                    on
                      ? "-translate-y-1 shadow-[inset_0_0_0_2px_var(--color-brand-500),0_16px_32px_-16px_rgba(224,79,46,0.5)]"
                      : "shadow-[inset_0_0_0_1px_var(--color-ink-200)] hover:-translate-y-0.5 hover:shadow-[inset_0_0_0_1px_var(--color-ink-300),0_10px_22px_-16px_rgba(20,22,58,0.35)]",
                  )}
                >
                  {pack.id === bestValueId && (
                    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-ink-900 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-white">
                      Best value
                    </span>
                  )}
                  <span className="flex h-7 items-end gap-0.5 text-accent-500">
                    {stars.map((s, k) => (
                      <SparkGlyph key={k} style={{ width: s, height: s }} />
                    ))}
                  </span>
                  <span className="mt-2 font-editorial text-[2rem] leading-none font-semibold text-ink-900 tabular-nums">
                    {total.toLocaleString()}
                  </span>
                  <span className="mt-0.5 text-xs text-ink-500">{pack.label || "Sparks"}</span>
                  <span className="mt-2 flex min-h-5 items-center">
                    {pack.bonusSparks > 0 && (
                      <span className="rounded-md bg-accent-100 px-1.5 py-0.5 text-xs font-semibold text-accent-800">
                        includes {pack.bonusSparks.toLocaleString()} free
                      </span>
                    )}
                  </span>
                  <span className="mt-2 text-lg font-semibold text-ink-900">{price !== null ? fmtMoney(price, currency) : "—"}</span>
                  {each && <span className="text-xs text-ink-500">{each} per Spark</span>}
                </button>
              );
            })}
          </div>

          <div className="mx-auto mt-7 max-w-md">
            <Button
              type="button"
              onClick={() => void checkout()}
              disabled={busy || selectedPrice === null}
              size="lg" className="w-full overflow-hidden"
            >
              {busy ? <Loader2 className="size-5 animate-spin" /> : asGift ? <Gift className="size-5" /> : <SparkGlyph className="size-5" />}
              <span ref={labelRef} className="inline-block">
                {shownPrice !== null
                  ? (inAppPayment
                      ? `${buyLabel} · ${fmtMoney(shownPrice, currency)}`
                      : legalT("checkout.legal.buyNowPrice", { price: fmtMoney(shownPrice, currency) }))
                  : buyLabel}
              </span>
            </Button>
            <p className="mt-2.5 text-center text-sm text-ink-500">
              {asGift
                ? "You'll get a claim code to share with them."
                : pageEstimate > 0
                  ? `About ${Math.floor(selectedTotal / pageEstimate).toLocaleString()} illustrated pages.`
                  : null}
            </p>
            <div className="mt-3 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {selectedPrice !== null && (
                  <PackCouponBox key={selected.id} packId={selected.id} currency={currency} resetKey={couponReset} onQuote={setQuote} />
                )}
              </div>
              <span className="shrink-0 pt-px text-xs text-ink-500">Tax added at payment</span>
            </div>
            {euRules && (
              <div className="mt-3">
                {!inAppPayment && <BindingOrderNote button={buyLabel} />}
              </div>
            )}
          </div>
        </section>
      )}
    </SheetSection>
  );
}

/* ─── Activity ────────────────────────────────────────────────────────────── */

interface ActivityLine {
  key: string;
  kind: string;
  count: number;
  total: number;
}

interface ActivityDay {
  day: string;
  label: string;
  lines: ActivityLine[];
  net: number;
}

/** What a line of history means, as a sentence ("Illustrated 8 pages"). */
function describe(line: ActivityLine): string {
  const n = line.count;
  switch (line.kind) {
    case "Page art":
      return `Illustrated ${n} page${n === 1 ? "" : "s"}`;
    case "Cover art":
      return n === 1 ? "Painted a cover" : `Painted ${n} covers`;
    case "Character art":
      return n === 1 ? "Drew a character" : `Drew ${n} characters`;
    case "Generation":
      return n === 1 ? "Made a picture" : `Made ${n} pictures`;
    case "Membership Sparks":
      return "Monthly membership Sparks";
    case "Welcome Sparks":
      return "Welcome gift";
    case "Top-up purchase":
      return n === 1 ? "Bought a Spark pack" : `Bought ${n} Spark packs`;
    default:
      return n > 1 ? `${line.kind} × ${n}` : line.kind;
  }
}

function lineIcon(line: ActivityLine) {
  if (line.total >= 0) return { icon: <Sparkles className="size-4" />, tone: "bg-magic-50 text-magic-600" };
  if (line.kind === "Page art") return { icon: <ImageIcon className="size-4" />, tone: "bg-brand-50 text-brand-600" };
  if (line.kind === "Cover art") return { icon: <BookOpen className="size-4" />, tone: "bg-accent-50 text-accent-700" };
  if (line.kind === "Character art") return { icon: <UserRound className="size-4" />, tone: "bg-info-50 text-info-700" };
  return { icon: <ImageIcon className="size-4" />, tone: "bg-ink-50 text-ink-500" };
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ms: number): string {
  const today = new Date();
  const d = new Date(ms);
  if (dayKey(ms) === dayKey(today.getTime())) return "Today";
  if (dayKey(ms) === dayKey(today.getTime() - 86_400_000)) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

/** The ledger as days, each a few plain lines: same kind of thing, one line. */
function groupByDay(entries: SparksLedgerEntry[]): ActivityDay[] {
  const days: ActivityDay[] = [];
  for (const e of entries) {
    const key = e.at > 0 ? dayKey(e.at) : "unknown";
    let day = days[days.length - 1];
    if (!day || day.day !== key) {
      day = { day: key, label: e.at > 0 ? dayLabel(e.at) : "Earlier", lines: [], net: 0 };
      days.push(day);
    }
    const kind = labelFor(e.type, e.reason, e.title);
    const sign = Math.sign(e.amount) || 1;
    const line = day.lines.find((l) => l.kind === kind && (Math.sign(l.total) || 1) === sign);
    if (line) {
      line.count += 1;
      line.total += e.amount;
    } else {
      day.lines.push({ key: `${key}-${kind}-${sign}`, kind, count: 1, total: e.amount });
    }
    day.net += e.amount;
  }
  return days;
}

const DAYS_SHOWN = 4;

function Activity({ ledger, older }: { ledger: SparksLedgerEntry[]; older: SparksLedgerEntry[] }) {
  const [more, setMore] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const olderDone = useSparksStore((s) => s.olderDone);
  const loadingOlder = useSparksStore((s) => s.loadingOlder);
  const loadOlder = useSparksStore((s) => s.loadOlder);
  const days = groupByDay([...ledger, ...older]);
  const shown = more ? days : days.slice(0, DAYS_SHOWN);

  // This month, at a glance.
  const now = new Date();
  const thisMonth = ledger.filter((e) => {
    const d = new Date(e.at);
    return e.at > 0 && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  const added = thisMonth.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const used = thisMonth.filter((e) => e.amount < 0).reduce((s, e) => s - e.amount, 0);

  useGSAP(
    () => {
      if (!more || prefersReducedMotion()) return;
      gsap.from("[data-day-extra]", { y: 12, autoAlpha: 0, duration: 0.45, ease: "power2.out", stagger: 0.05 });
    },
    { scope: listRef, dependencies: [more] },
  );

  return (
    <SheetSection title="History" aside={days.length > 0 ? "Where your Sparks went, day by day" : undefined}>
      {days.length === 0 ? (
        <p className="font-hand text-xl text-ink-500">Your Spark history will appear here.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-magic-50 px-4 py-3">
              <p className="text-xs font-semibold text-magic-700">Added this month</p>
              <p className="mt-0.5 font-editorial text-2xl font-semibold text-magic-900 tabular-nums">+{added.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl bg-paper-200 px-4 py-3">
              <p className="text-xs font-semibold text-ink-600">Used this month</p>
              <p className="mt-0.5 font-editorial text-2xl font-semibold text-ink-900 tabular-nums">−{used.toLocaleString()}</p>
            </div>
          </div>

          <ol ref={listRef} className="mt-6 space-y-6">
            {shown.map((day, i) => (
              <li key={day.day} data-day-extra={i >= DAYS_SHOWN ? "" : undefined}>
                <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-ink-200 pb-2">
                  <p className="font-editorial text-base font-semibold text-ink-900">{day.label}</p>
                  <p className={cn("text-xs font-semibold tabular-nums", day.net >= 0 ? "text-magic-700" : "text-ink-500")}>
                    {day.net >= 0 ? "+" : "−"}
                    {Math.abs(day.net).toLocaleString()} that day
                  </p>
                </div>
                <ul className="mt-1">
                  {day.lines.map((line) => {
                    const { icon, tone } = lineIcon(line);
                    return (
                      <li key={line.key} className="flex items-center gap-3 py-2">
                        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", tone)}>{icon}</span>
                        <span className="min-w-0 flex-1 truncate text-sm text-ink-800">{describe(line)}</span>
                        <span
                          className={cn(
                            "text-sm tabular-nums",
                            line.total >= 0 ? "font-semibold text-magic-700" : "font-medium text-ink-600",
                          )}
                        >
                          {line.total >= 0 ? "+" : "−"}
                          {Math.abs(line.total).toLocaleString()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
          {days.length > DAYS_SHOWN && (
            <button
              type="button"
              onClick={() => setMore((v) => !v)}
              className="mt-5 rounded-md text-sm font-semibold text-brand-700 outline-none hover:text-brand-800 focus-visible:ring-2 focus-visible:ring-brand-400/40"
            >
              {more ? "Show less" : `Show ${days.length - DAYS_SHOWN} earlier day${days.length - DAYS_SHOWN === 1 ? "" : "s"}`}
            </button>
          )}
          {(more || days.length <= DAYS_SHOWN) && !olderDone && (
            <div className="mt-3">
              <Button
                variant="ghost"
                size="sm"
                loading={loadingOlder}
                onClick={() => {
                  setMore(true);
                  void loadOlder();
                }}
              >
                Show older history
              </Button>
            </div>
          )}
        </>
      )}
    </SheetSection>
  );
}
