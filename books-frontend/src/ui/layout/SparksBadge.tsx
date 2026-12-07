"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Gift,
  ImageIcon,
  Loader2,
  Sparkles,
  Ticket,
  UserRound,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Modal } from "../components/Modal";
import { Button } from "../components/Button";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useSparksStore } from "../../state/sparksStore";
import { useSparksUiStore } from "../../state/sparksUiStore";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { useConsentStore } from "../../state/consentStore";
import {
  CheckoutPriceChangedError,
  buySparkGift,
  buySparkPack,
  claimSparkGift,
  listMyGifts,
  type SparkGiftSummary,
} from "../../platform/payments";
import { fetchReferralOverview, type ReferralOverview } from "../../platform/referrals";
import { packTotalSparks, type SparksLedgerEntry } from "../../core/config/sparks";
import { fmtMoney } from "../admin/tabs/products/parts";
import { PackCouponBox } from "../checkout/PackCouponBox";
import { fromMinorUnits, type DigitalQuoteView } from "../../core/billing/printQuote";
import { useImageActionRange } from "./SparkCost";
import { OffersBlock } from "./OffersBlock";
import { CouponsBlock } from "./CouponsBlock";

/** The four-point star the wallet draws its Sparks with. */
function SparkGlyph({ className, ...rest }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} {...rest}>
      <path d="M12 1.5l2.2 7.3 7.3 2.2-7.3 2.2L12 20.5l-2.2-7.3L2.5 11l7.3-2.2z" />
    </svg>
  );
}

const fmtCount = (n: number) => Math.round(n).toLocaleString();

/** "2.4¢" — what one Spark costs in a pack, in the currency's small unit. */
function perSpark(price: number, total: number, currency: string): string | null {
  if (total <= 0) return null;
  const minor = (price / total) * 100;
  switch (currency) {
    case "USD":
      return `${minor.toFixed(1)}¢`;
    case "GBP":
      return `${minor.toFixed(1)}p`;
    case "EUR":
      return `${minor.toFixed(1)} ct`;
    default:
      return null;
  }
}

/**
 * The Sparks wallet dialog: buyable top-up packs, gifts and the full ledger.
 * The balance itself lives in the account dock (`AccountDock` / `SparksMenu`).
 * The open state lives in a store so an out-of-Sparks AI call (HTTP 402) can
 * pop it automatically and pre-suggest a pack. Only mounted when the economy
 * is on.
 *
 * One choice, one button: the buyer picks a pack tile and says whether it is
 * for them or a gift, and a single call to action states exactly what will be
 * charged. Motion (GSAP) is decoration only and is skipped under
 * `prefers-reduced-motion`.
 */
export function SparksBadge(_props: { /** Kept for call sites; the pill now lives in `AccountDock`. */ walletOnly?: boolean } = {}) {
  const router = useRouter();
  const balance = useSparksStore((s) => s.balance);
  const balanceLoading = useSparksStore((s) => s.loading);
  const ledger = useSparksStore((s) => s.ledger);
  const sparks = useAppConfigStore((s) => s.sparks);
  const baseCurrency = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  const walletOpen = useSparksUiStore((s) => s.walletOpen);
  const needed = useSparksUiStore((s) => s.needed);
  const openWallet = useSparksUiStore((s) => s.openWallet);
  const closeWallet = useSparksUiStore((s) => s.closeWallet);
  const hasPaidPlans = useAppConfigStore((s) =>
    s.plans.plans.some((p) => p.status === "active" && !p.isFree && Object.keys(p.prices).length > 0),
  );
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [asGift, setAsGift] = useState(false);
  // The quote the selected pack's code produced. A code is quoted against the
  // price it will come off, and the packs are priced far enough apart that a
  // minimum spend qualifies on one and not the next — so picking another pack
  // drops it. The quote covers a gift too: a gift is the same pack purchase,
  // granted to somebody else. No code, no quote: the server prices the pack as
  // it's bought.
  const [quote, setQuote] = useState<DigitalQuoteView | null>(null);
  const [couponReset, setCouponReset] = useState(0);

  // Each opening starts from the pack the moment calls for (a shortfall's
  // suggestion), bought for yourself.
  useEffect(() => {
    if (!walletOpen) return;
    setChosen(null);
    setAsGift(false);
    setBusy(false);
  }, [walletOpen]);

  // Welcome moment: the first time a guest's starter grant lands, pop the
  // wallet once so they learn they have Sparks to spend (and what's next on
  // the ladder). Waiting for balance > 0 means the modal always shows the
  // granted amount, never an empty zero. One ask at a time: it also waits for
  // the cookie prompt to be answered.
  const consentOpen = useConsentStore((s) => s.open);
  useEffect(() => {
    if (accessLevel !== "guest" || balance <= 0 || consentOpen) return;
    try {
      if (localStorage.getItem("sparksWelcomeShown")) return;
      localStorage.setItem("sparksWelcomeShown", "1");
    } catch {
      return; // storage unavailable — skip rather than nag on every visit
    }
    openWallet();
  }, [accessLevel, balance, consentOpen, openWallet]);

  const packs = sparks.packs.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const priceOf = (pack: (typeof packs)[number]) => {
    const raw = pack.prices[baseCurrency];
    return typeof raw === "number" && raw > 0 ? raw : null;
  };

  // "Running low" = can't afford one more page render at the chosen tier; "out"
  // = at/below zero. Uses the upper bound of the tier estimate to be safe.
  // Skip the amber "low" treatment while the first balance snapshot is in
  // flight so a real balance doesn't flash as zero.
  const pageRange = useImageActionRange("pageIllustration");
  const pageEstimate = pageRange?.maxSparks ?? 0;
  const outOf = !balanceLoading && balance <= 0;
  const runningLow = !balanceLoading && !outOf && pageEstimate > 0 && balance < pageEstimate;

  // When opened due to a shortfall, suggest the smallest pack that covers it.
  const suggestedPackId =
    needed != null
      ? (packs.find((p) => packTotalSparks(p) >= needed) ?? packs[packs.length - 1])?.id ?? null
      : null;
  // Otherwise start on the middle of the range — the usual pick.
  const defaultPackId = suggestedPackId ?? packs[Math.min(1, packs.length - 1)]?.id ?? null;
  const selected = packs.find((p) => p.id === chosen) ?? packs.find((p) => p.id === defaultPackId) ?? null;

  // The cheapest Spark on offer earns the "Best value" tag, when there is a
  // real choice and one pack clearly wins.
  const perSparkValues = packs.map((p) => {
    const price = priceOf(p);
    return price === null ? Infinity : price / Math.max(1, packTotalSparks(p));
  });
  const cheapest = Math.min(...perSparkValues);
  const bestValueId =
    packs.length > 1 && Number.isFinite(cheapest) && perSparkValues.filter((v) => v === cheapest).length === 1
      ? packs[perSparkValues.indexOf(cheapest)].id
      : null;

  const selectedPrice = selected ? priceOf(selected) : null;
  // What the button says is what is charged: the quote's total when there is
  // one, the list price otherwise.
  const shownPrice = quote ? fromMinorUnits(quote.lines.totalMinor, quote.lines.currency) : selectedPrice;
  const selectedTotal = selected ? packTotalSparks(selected) : 0;

  const forgetQuote = () => {
    setQuote(null);
    setCouponReset((n) => n + 1);
  };

  const checkout = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const { url } = asGift
        ? await buySparkGift({
            packId: selected.id,
            currency: baseCurrency,
            couponCode: quote?.discount?.code ?? undefined,
            quoteId: quote?.quoteId,
          })
        : await buySparkPack(
            selected.id,
            baseCurrency,
            quote?.discount?.code ?? undefined,
            undefined,
            undefined,
            quote?.quoteId,
          );
      window.location.href = url;
    } catch (err) {
      if (err instanceof CheckoutPriceChangedError) forgetQuote();
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
      setBusy(false);
    }
  };

  // ── Motion ────────────────────────────────────────────────────────────────
  const bodyRef = useRef<HTMLDivElement>(null);
  const ctaLabelRef = useRef<HTMLSpanElement>(null);
  const segPillRef = useRef<HTMLSpanElement>(null);

  // Opening: sections rise in one after another, the pack tiles spring up.
  const { contextSafe } = useGSAP(
    () => {
      if (!walletOpen || prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from("[data-wallet-reveal]", { y: 14, autoAlpha: 0, duration: 0.5, stagger: 0.06 }, 0.08);
      tl.from(
        "[data-wallet-tile]",
        { y: 18, scale: 0.92, autoAlpha: 0, duration: 0.6, ease: "back.out(1.7)", stagger: 0.07, clearProps: "transform" },
        0.22,
      );
    },
    { scope: bodyRef, dependencies: [walletOpen], revertOnUpdate: true },
  );

  // The call to action's label rolls in like an odometer whenever what it
  // says changes; the "For me / As a gift" pill glides to its side.
  useGSAP(
    () => {
      const pill = segPillRef.current;
      if (pill) {
        if (prefersReducedMotion()) gsap.set(pill, { xPercent: asGift ? 100 : 0 });
        else gsap.to(pill, { xPercent: asGift ? 100 : 0, duration: 0.45, ease: "power3.out" });
      }
      const label = ctaLabelRef.current;
      if (label && !prefersReducedMotion()) {
        gsap.fromTo(label, { yPercent: 70, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.35, ease: "power3.out" });
      }
    },
    { scope: bodyRef, dependencies: [walletOpen, asGift, selected?.id, shownPrice] },
  );

  // Picking a tile squashes it and springs it back; its stars spin into place.
  const pickPack = contextSafe((packId: string, el: HTMLElement) => {
    if (packId !== selected?.id) {
      setChosen(packId);
      if (quote) forgetQuote();
    }
    if (prefersReducedMotion()) return;
    gsap.fromTo(el, { scale: 0.94 }, { scale: 1, duration: 0.7, ease: "elastic.out(1, 0.45)", clearProps: "transform" });
    gsap.fromTo(
      el.querySelectorAll("[data-wallet-star]"),
      { rotate: -40, scale: 0.4 },
      { rotate: 0, scale: 1, duration: 0.5, ease: "back.out(3)", stagger: 0.05 },
    );
  });

  const statusNote =
    needed != null
      ? `You need ${needed.toLocaleString()} more Spark${needed === 1 ? "" : "s"} to finish that — top up below.`
      : outOf
        ? "You're out of Sparks — top up to keep illustrating."
        : runningLow
          ? "Running low — not quite enough for another page."
          : null;

  const canBuy = accessLevel === "full" && packs.length > 0 && selected !== null;

  return (
    <>
      <Modal
        open={walletOpen}
        onClose={closeWallet}
        title="Your Sparks"
        icon={<Sparkles />}
        iconTone="magic"
        size="max-w-md"
      >
        <div ref={bodyRef} className="space-y-5 pb-1">
          <BalanceHero
            balance={balance}
            loading={balanceLoading}
            pagesLeft={pageEstimate > 0 && balance > 0 ? Math.floor(balance / pageEstimate) : null}
            note={statusNote}
          />

          {/* Guests / unverified users can't buy — their next Sparks come from
              the remaining ladder rungs, so pitch those instead of packs. */}
          {accessLevel === "guest" && (
            <div data-wallet-reveal className="space-y-3 rounded-3xl bg-white p-4 text-center ring-1 ring-inset ring-ink-100">
              <p className="text-sm text-ink-600">
                Create a free account to keep your book safe
                {sparks.grants.signupBonusSparks > 0 && (
                  <>
                    {" "}
                    and get <span className="font-semibold text-brand-700">+{sparks.grants.signupBonusSparks} ✦</span> instantly
                  </>
                )}
                {sparks.grants.verifyBonusSparks > 0 && (
                  <> — plus +{sparks.grants.verifyBonusSparks} ✦ when you verify your email</>
                )}
                .
              </p>
              <Button
                onClick={() => {
                  closeWallet();
                  openAuthDialog();
                }}
              >
                Create free account
              </Button>
            </div>
          )}
          {accessLevel === "unverified" && sparks.grants.verifyBonusSparks > 0 && (
            <div data-wallet-reveal className="rounded-3xl bg-white p-4 text-center ring-1 ring-inset ring-ink-100">
              <p className="text-sm text-ink-600">
                Verify your email to unlock{" "}
                <span className="font-semibold text-brand-700">+{sparks.grants.verifyBonusSparks} ✦</span> and the full studio.
              </p>
            </div>
          )}

          {/* Above the packs, not below them: a discount already earned, or an
              offer that pays out on a top-up, is part of the decision to buy one.
              Renders nothing when there's nothing running. */}
          {accessLevel === "full" && <OffersBlock open={walletOpen} />}
          {/* Coupons sit beside offers for the same reason: a discount the
              customer is holding is only worth granting if they know about it
              before they decide. */}
          {accessLevel === "full" && <CouponsBlock open={walletOpen} />}

          {canBuy && selected && (
            <section aria-label="Add Sparks" className="space-y-4">
              {/* For me / as a gift — one purchase, two recipients. */}
              <div
                data-wallet-reveal
                role="radiogroup"
                aria-label="Who are the Sparks for?"
                className="relative grid grid-cols-2 rounded-full bg-ink-100 p-1"
              >
                <span
                  ref={segPillRef}
                  aria-hidden="true"
                  className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white shadow-[0_1px_3px_rgba(20,22,58,0.12)]"
                />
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
                        "relative z-10 flex h-10 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-brand-400",
                        on ? "text-ink-900" : "text-ink-500 hover:text-ink-700",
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
                className={cn("grid gap-2.5 pt-2", packs.length >= 3 ? "grid-cols-3" : packs.length === 2 ? "grid-cols-2" : "grid-cols-1")}
              >
                {packs.map((pack, i) => {
                  const total = packTotalSparks(pack);
                  const price = priceOf(pack);
                  const on = pack.id === selected.id;
                  const tag = pack.id === suggestedPackId ? "Suggested" : pack.id === bestValueId ? "Best value" : null;
                  const starSizes = [[14], [13, 19], [11, 20, 13]][Math.min(i, 2)];
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={`${total.toLocaleString()} Sparks${price !== null ? `, ${fmtMoney(price, baseCurrency)}` : ""}`}
                      data-wallet-tile
                      disabled={price === null}
                      onClick={(e) => pickPack(pack.id, e.currentTarget)}
                      className={cn(
                        "relative flex flex-col items-center rounded-[1.25rem] bg-white px-1.5 pb-3.5 pt-4 transition-[box-shadow,translate] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:opacity-50",
                        on
                          ? "-translate-y-0.5 shadow-[inset_0_0_0_2px_var(--color-brand-500),0_14px_30px_-14px_rgba(224,79,46,0.45)]"
                          : "shadow-[inset_0_0_0_1px_var(--color-ink-200)] hover:shadow-[inset_0_0_0_1px_var(--color-ink-300),0_8px_20px_-14px_rgba(20,22,58,0.35)]",
                      )}
                    >
                      {tag && (
                        <span
                          className={cn(
                            "absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                            tag === "Suggested" ? "bg-brand-600 text-white" : "bg-ink-900 text-white",
                          )}
                        >
                          {tag}
                        </span>
                      )}
                      <span className="flex h-6 items-end gap-px text-accent-500">
                        {starSizes.map((s, k) => (
                          <SparkGlyph key={k} data-wallet-star="" style={{ width: s, height: s }} />
                        ))}
                      </span>
                      <span className="mt-1.5 font-display text-[1.75rem] font-semibold leading-none text-ink-900 tabular-nums">
                        {total.toLocaleString()}
                      </span>
                      <span className="text-xs text-ink-500">Sparks</span>
                      <span className="flex min-h-5 items-center">
                        {pack.bonusSparks > 0 && (
                          <span className="rounded-md bg-accent-100 px-1.5 py-0.5 text-[11px] font-semibold text-accent-800">
                            +{pack.bonusSparks.toLocaleString()} free
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 text-[15px] font-semibold text-ink-800">
                        {price !== null ? fmtMoney(price, baseCurrency) : "—"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div data-wallet-reveal className="space-y-2.5">
                {(pageEstimate > 0 || selectedPrice !== null) && (
                  <p className="text-center text-[13px] text-ink-500">
                    {[
                      pageEstimate > 0 ? `≈ ${Math.floor(selectedTotal / pageEstimate).toLocaleString()} pages of art` : null,
                      selectedPrice !== null && perSpark(selectedPrice, selectedTotal, baseCurrency)
                        ? `${perSpark(selectedPrice, selectedTotal, baseCurrency)} per Spark`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void checkout()}
                  disabled={busy || selectedPrice === null}
                  className="flex h-14 w-full items-center justify-center gap-2.5 overflow-hidden rounded-[1.125rem] bg-brand-600 font-display text-lg font-semibold text-white shadow-[0_10px_24px_-10px_rgba(224,79,46,0.7)] transition hover:bg-brand-700 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="size-5 animate-spin" /> : asGift ? <Gift className="size-5" /> : <SparkGlyph className="size-5" />}
                  <span ref={ctaLabelRef} className="inline-block">
                    {asGift ? "Gift" : "Add"} {selectedTotal.toLocaleString()} Sparks
                    {shownPrice !== null && <> · {fmtMoney(shownPrice, baseCurrency)}</>}
                  </span>
                </button>
                {asGift && (
                  <p className="text-center text-xs text-ink-500">You&apos;ll get a claim code to share with them.</p>
                )}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {selectedPrice !== null && (
                      <PackCouponBox
                        key={selected.id}
                        packId={selected.id}
                        currency={baseCurrency}
                        resetKey={couponReset}
                        onQuote={setQuote}
                      />
                    )}
                  </div>
                  <span className="shrink-0 pt-px text-xs text-ink-500">Tax added at payment</span>
                </div>
              </div>
            </section>
          )}

          {accessLevel === "full" && <GiftsAndInvites open={walletOpen} />}

          {ledger.length > 0 && <RecentActivity ledger={ledger} />}

          {accessLevel === "full" && hasPaidPlans && (
            <button
              data-wallet-reveal
              type="button"
              onClick={() => {
                closeWallet();
                router.push("/account/membership");
              }}
              className="mx-auto block text-[13px] text-ink-500 underline decoration-ink-300 underline-offset-[3px] transition hover:text-ink-800"
            >
              Make lots of books? A monthly plan is usually cheaper
            </button>
          )}
        </div>
      </Modal>
    </>
  );
}

/**
 * The balance card: the number counts up as the wallet opens and whenever
 * Sparks land (a redeemed gift, a top-up), with a burst of stars; it simply
 * updates when Sparks are spent. Small stars around it twinkle.
 */
function BalanceHero({
  balance,
  loading,
  pagesLeft,
  note,
}: {
  balance: number;
  loading: boolean;
  pagesLeft: number | null;
  note: string | null;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const tween = useRef<gsap.core.Tween | null>(null);
  const [initial] = useState(() => fmtCount(balance));

  // Twinkle, forever, each star on its own rhythm.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.utils.toArray<HTMLElement>("[data-wallet-twinkle]").forEach((star) => {
        gsap.to(star, {
          scale: gsap.utils.random(0.45, 0.7),
          rotate: gsap.utils.random(-45, 45),
          autoAlpha: gsap.utils.random(0.35, 0.6),
          duration: gsap.utils.random(0.9, 1.8),
          delay: gsap.utils.random(0, 1.2),
          ease: "sine.inOut",
          repeat: -1,
          yoyo: true,
        });
      });
    },
    { scope: rootRef },
  );

  useGSAP(
    () => {
      const el = numberRef.current;
      if (!el || loading) return;
      const first = shown.current === null;
      const from = shown.current ?? 0;
      tween.current?.kill();
      if (balance === from || prefersReducedMotion() || (!first && balance < from)) {
        shown.current = balance;
        el.textContent = fmtCount(balance);
        return;
      }
      const counter = { n: from };
      tween.current = gsap.to(counter, {
        n: balance,
        duration: first ? 1.1 : Math.min(1.4, 0.5 + Math.abs(balance - from) / 500),
        delay: first ? 0.15 : 0,
        ease: "power3.out",
        onUpdate: () => {
          shown.current = counter.n;
          el.textContent = fmtCount(counter.n);
        },
        onComplete: () => {
          shown.current = balance;
          el.textContent = fmtCount(balance);
        },
      });
      if (!first) {
        // Sparks arrived while the wallet is open: a burst and a little pop.
        gsap.fromTo(
          "[data-wallet-burst]",
          { x: 0, y: 0, scale: 0, autoAlpha: 1, rotate: 0 },
          {
            x: () => gsap.utils.random(-110, 110),
            y: () => gsap.utils.random(-70, 40),
            rotate: () => gsap.utils.random(-180, 180),
            scale: () => gsap.utils.random(0.6, 1.3),
            autoAlpha: 0,
            duration: 1,
            ease: "power3.out",
            stagger: 0.015,
          },
        );
        gsap.fromTo(el, { scale: 1.1 }, { scale: 1, duration: 0.8, ease: "elastic.out(1, 0.4)" });
      }
    },
    { scope: rootRef, dependencies: [balance, loading] },
  );

  return (
    <div
      ref={rootRef}
      data-wallet-reveal
      className="relative flex flex-col items-center overflow-hidden rounded-3xl bg-brand-50 px-6 pb-5 pt-6 text-center"
    >
      <SparkGlyph data-wallet-twinkle="" className="absolute left-8 top-7 size-4.5 text-accent-300" />
      <SparkGlyph data-wallet-twinkle="" className="absolute right-11 top-6 size-3 text-brand-300" />
      <SparkGlyph data-wallet-twinkle="" className="absolute bottom-11 right-7 size-3.5 text-accent-300" />
      <SparkGlyph data-wallet-twinkle="" className="absolute bottom-8 left-12 size-2.5 text-brand-300" />

      <span className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-700">Balance</span>
      <div className="relative flex items-center gap-2.5">
        <SparkGlyph className="size-8 text-accent-500" />
        <span
          ref={numberRef}
          aria-live="polite"
          className="inline-block font-display text-[3.25rem] font-semibold leading-[1.05] tracking-tight text-ink-900 tabular-nums"
        >
          {initial}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2">
          {Array.from({ length: 12 }, (_, k) => (
            <SparkGlyph
              key={k}
              data-wallet-burst=""
              className={cn("invisible absolute size-3 opacity-0", k % 3 === 0 ? "text-brand-400" : "text-accent-400")}
            />
          ))}
        </span>
      </div>
      {pagesLeft !== null && (
        <p className="mt-0.5 font-display text-base font-medium text-brand-600">
          enough for about {pagesLeft.toLocaleString()} page{pagesLeft === 1 ? "" : "s"} of art
        </p>
      )}
      <p className="mt-1 text-[13px] text-ink-500">Pictures use Sparks. Writing is always free.</p>
      {note && (
        <p role="status" className="mt-3 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-accent-800">
          {note}
        </p>
      )}
    </div>
  );
}

interface ActivityGroup {
  id: string;
  label: string;
  count: number;
  total: number;
}

/** Back-to-back entries of the same kind read as one line: "Page art × 8  −48". */
function groupLedger(entries: SparksLedgerEntry[]): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  for (const e of entries) {
    const label = labelFor(e.type, e.reason);
    const last = groups[groups.length - 1];
    if (last && last.label === label && Math.sign(last.total) === Math.sign(e.amount)) {
      last.count += 1;
      last.total += e.amount;
    } else {
      groups.push({ id: e.id, label, count: 1, total: e.amount });
    }
  }
  return groups;
}

function activityIcon(group: ActivityGroup) {
  if (group.total >= 0) return { icon: <Sparkles className="size-4" />, tone: "bg-magic-50 text-magic-600" };
  if (group.label === "Page art") return { icon: <ImageIcon className="size-4" />, tone: "bg-brand-50 text-brand-600" };
  if (group.label === "Cover art") return { icon: <BookOpen className="size-4" />, tone: "bg-accent-50 text-accent-700" };
  if (group.label === "Character art") return { icon: <UserRound className="size-4" />, tone: "bg-magic-50 text-magic-600" };
  return { icon: <SparkGlyph className="size-3.5" />, tone: "bg-ink-50 text-ink-500" };
}

const ACTIVITY_PREVIEW = 4;

function RecentActivity({ ledger }: { ledger: SparksLedgerEntry[] }) {
  const [all, setAll] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const groups = groupLedger(ledger.slice(0, 60));
  const visible = all ? groups : groups.slice(0, ACTIVITY_PREVIEW);

  // Rows that appear on "See all" slide in one after another.
  useGSAP(
    () => {
      if (!all || prefersReducedMotion()) return;
      gsap.from("[data-activity-extra]", { y: 8, autoAlpha: 0, duration: 0.35, ease: "power2.out", stagger: 0.03 });
    },
    { scope: listRef, dependencies: [all] },
  );

  return (
    <section data-wallet-reveal aria-label="Recent activity" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="font-display text-base font-semibold text-ink-900">Recent activity</h3>
        {groups.length > ACTIVITY_PREVIEW && (
          <button
            type="button"
            onClick={() => setAll((v) => !v)}
            className="text-[13px] font-medium text-brand-700 underline-offset-[3px] hover:underline"
          >
            {all ? "Show less" : "See all"}
          </button>
        )}
      </div>
      <ul
        ref={listRef}
        className={cn(
          "divide-y divide-ink-100 rounded-[1.125rem] bg-white ring-1 ring-inset ring-ink-100",
          all && "max-h-72 overflow-y-auto",
        )}
      >
        {visible.map((g, k) => {
          const { icon, tone } = activityIcon(g);
          return (
            <li
              key={g.id}
              data-activity-extra={k >= ACTIVITY_PREVIEW ? "" : undefined}
              className="flex items-center gap-3 px-4 py-2.5"
            >
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]", tone)}>{icon}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-800">
                {g.label}
                {g.count > 1 && <span className="text-ink-500"> × {g.count}</span>}
              </span>
              <span
                className={cn(
                  "text-sm tabular-nums",
                  g.total >= 0 ? "font-semibold text-magic-700" : "font-medium text-ink-600",
                )}
              >
                {g.total >= 0 ? "+" : "−"}
                {Math.abs(g.total).toLocaleString()}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The wallet's "gifts & invites" block: an entry point into the invite screen
 * carrying the live offer, any invite rewards still waiting to be used, a gift
 * code redeemer (folded away until asked for), and the claim codes of gifts you
 * bought. Loaded lazily when the wallet opens; failures degrade to just the
 * redeemer.
 */
function GiftsAndInvites({ open }: { open: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [referral, setReferral] = useState<ReferralOverview | null>(null);
  const [gifts, setGifts] = useState<SparkGiftSummary[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const closeWallet = useSparksUiStore((s) => s.closeWallet);
  const formRef = useRef<HTMLFormElement>(null);
  const openInvite = () => {
    closeWallet();
    router.push("/account/invites");
  };

  useEffect(() => {
    if (!open) return;
    setRedeemOpen(false);
    let cancelled = false;
    setLoadingExtras(true);
    Promise.all([
      fetchReferralOverview().catch(() => null),
      listMyGifts().catch(() => [] as SparkGiftSummary[]),
    ])
      .then(([overview, giftList]) => {
        if (cancelled) return;
        setReferral(overview);
        setGifts(giftList);
      })
      .finally(() => {
        if (!cancelled) setLoadingExtras(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // The redeem field unfolds instead of popping in.
  useGSAP(
    () => {
      const form = formRef.current;
      if (!redeemOpen || !form || prefersReducedMotion()) return;
      gsap.from(form, { height: 0, autoAlpha: 0, duration: 0.35, ease: "power3.out", clearProps: "height" });
    },
    { dependencies: [redeemOpen] },
  );

  // Discounts earned by inviting apply themselves at checkout, so the only thing
  // worth surfacing here is that they EXIST and when they lapse.
  const usableRewards = (referral?.rewards ?? []).filter(
    (r) => r.status === "granted" && !r.used && r.expiresAt !== null,
  );
  const pendingRewards = (referral?.rewards ?? []).filter((r) => r.status === "pending").slice(0, 3);

  const claim = async () => {
    if (!code.trim()) return;
    setClaiming(true);
    try {
      const sparks = await claimSparkGift(code);
      toast.success(`Gift redeemed — ${sparks.toLocaleString()} Sparks added!`);
      setCode("");
      setRedeemOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not claim this gift.");
    } finally {
      setClaiming(false);
    }
  };

  const rowClass =
    "flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-ink-50/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400";

  return (
    <section data-wallet-reveal aria-label="Gifts and invites" className="space-y-3">
      <div className="divide-y divide-ink-100 overflow-hidden rounded-[1.125rem] bg-white ring-1 ring-inset ring-ink-100">
        {referral?.enabled && (
          <button type="button" onClick={openInvite} className={rowClass}>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[0.875rem] bg-accent-50 text-accent-700">
              <Users className="size-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold text-ink-800">Invite a friend</span>
              {(referral.teaser || referral.headline) && (
                <span className="text-[13px] text-ink-500">{referral.teaser || referral.headline}</span>
              )}
            </span>
            <ChevronRight className="size-4.5 shrink-0 text-ink-400" />
          </button>
        )}

        <div>
          <button
            type="button"
            aria-expanded={redeemOpen}
            onClick={() => setRedeemOpen((v) => !v)}
            className={rowClass}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[0.875rem] bg-magic-50 text-magic-600">
              <Ticket className="size-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold text-ink-800">Redeem a gift code</span>
              <span className="text-[13px] text-ink-500">Got Sparks from someone? Add them here.</span>
            </span>
            <ChevronDown className={cn("size-4.5 shrink-0 text-ink-400 transition-transform", redeemOpen && "rotate-180")} />
          </button>
          {redeemOpen && (
            <form
              ref={formRef}
              className="flex gap-2 overflow-hidden px-4 pb-4"
              onSubmit={(e) => {
                e.preventDefault();
                void claim();
              }}
            >
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX-XXXX"
                aria-label="Gift code"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="h-11 min-w-0 flex-1 rounded-2xl bg-ink-50 px-4 font-mono text-[15px] tracking-[0.08em] text-ink-900 ring-1 ring-inset ring-ink-200 transition placeholder:text-ink-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
              <button
                type="submit"
                disabled={!code.trim() || claiming}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-ink-900 px-4 text-sm font-semibold text-white transition hover:bg-ink-800 disabled:opacity-40"
              >
                {claiming && <Loader2 className="size-4 animate-spin" />}
                Redeem
              </button>
            </form>
          )}
        </div>
      </div>

      {loadingExtras ? (
        <div className="flex items-center justify-center gap-2 py-1 text-xs text-ink-500">
          <Loader2 className="size-3.5 animate-spin" /> Loading gifts & invites…
        </div>
      ) : (
        (usableRewards.length > 0 || pendingRewards.length > 0) && (
          <div className="space-y-1.5">
            {usableRewards.map((r) => (
              <div key={r.id} className="rounded-2xl bg-success-50 px-4 py-2.5 text-xs text-success-800">
                <span className="font-semibold">{r.summary}</span>
                {r.expiresAt ? (
                  <span className="text-success-700"> · use by {new Date(r.expiresAt).toLocaleDateString()}</span>
                ) : null}
                <span className="block text-success-700">Applies automatically at checkout.</span>
              </div>
            ))}
            {pendingRewards.map((r) => (
              <div key={r.id} className="rounded-2xl bg-ink-50 px-4 py-2.5 text-xs text-ink-600">
                <span className="font-medium text-ink-800">+{r.summary}</span> pending — unlocks {r.unlocks}
              </div>
            ))}
          </div>
        )
      )}

      {/* Gifts this user bought */}
      {!loadingExtras && gifts.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-display text-base font-semibold text-ink-900">Gifts you bought</h3>
          <ul className="divide-y divide-ink-100 rounded-[1.125rem] bg-white ring-1 ring-inset ring-ink-100">
            {gifts.map((g) => (
              <li key={g.code} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="flex min-w-0 items-center gap-2 text-sm text-ink-700">
                  <Gift className="size-4 shrink-0 text-brand-600" />
                  {g.sparks.toLocaleString()} Sparks
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      g.status === "claimed" ? "bg-success-50 text-success-700" : "bg-accent-50 text-accent-800",
                    )}
                  >
                    {g.status === "claimed" ? "Redeemed" : "Not redeemed yet"}
                  </span>
                </span>
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-xs font-semibold text-ink-700 transition hover:bg-ink-50 hover:text-brand-700"
                  title="Copy the claim code"
                  onClick={() =>
                    void navigator.clipboard.writeText(g.code).then(
                      () => toast.success("Gift code copied!"),
                      () => toast.error("Could not copy."),
                    )
                  }
                >
                  {g.code} <Copy className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function labelFor(type: string, reason: string): string {
  switch (type) {
    case "grant":
      return reason.startsWith("subscription")
        ? "Subscription Sparks"
        : reason === "starter"
          ? "Welcome Sparks"
          : reason === "signup bonus"
            ? "Signup bonus"
            : reason === "verify bonus"
              ? "Verification bonus"
              : reason.startsWith("referral")
                ? "Referral reward"
                : "Sparks granted";
    case "purchase":
      return reason === "gift" ? "Gift redeemed" : "Top-up purchase";
    case "refund":
      return "Refund";
    case "spend":
      return spendLabel(reason);
    default:
      return reason || "Adjustment";
  }
}

function spendLabel(reason: string): string {
  if (reason.includes("anchor")) return "Character art";
  if (reason.toLowerCase().includes("cover")) return "Cover art";
  if (reason.toLowerCase().includes("page") || reason.toLowerCase().includes("illustration")) return "Page art";
  return "Generation";
}
