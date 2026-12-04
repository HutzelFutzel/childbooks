"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { packTotalSparks } from "../../core/config/sparks";
import { CheckoutPriceChangedError, buySparkPack } from "../../platform/payments";
import { fromMinorUnits, type DigitalQuoteView } from "../../core/billing/printQuote";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { useSparksStore } from "../../state/sparksStore";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { Button } from "../components/Button";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { PackCouponBox } from "../checkout/PackCouponBox";
import { OffersBlock } from "../layout/OffersBlock";
import { CouponsBlock } from "../layout/CouponsBlock";
import { fmtMoney } from "../admin/tabs/products/parts";

export function SparksAccountContent() {
  const balance = useSparksStore((s) => s.balance);
  const loading = useSparksStore((s) => s.loading);
  const ledger = useSparksStore((s) => s.ledger);
  const sparks = useAppConfigStore((s) => s.sparks);
  const currency = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const [busy, setBusy] = useState<string | null>(null);

  const packs = sparks.packs
    .filter((pack) => pack.active)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  // Per pack, because a code is quoted against the price it will come off:
  // packs are priced far apart, so a code with a minimum spend qualifies on the
  // big one and not the small one, and one shared box would quote the wrong
  // saving for every row but the one it was typed under. A pack with no code has
  // no entry: it is priced by the server the moment it is bought.
  const [quotes, setQuotes] = useState<Record<string, DigitalQuoteView | null>>({});
  const [resets, setResets] = useState<Record<string, number>>({});

  const buy = async (packId: string) => {
    setBusy(packId);
    const quote = quotes[packId] ?? null;
    try {
      const { url } = await buySparkPack(
        packId,
        currency,
        quote?.discount?.code ?? undefined,
        undefined,
        undefined,
        quote?.quoteId,
      );
      window.location.href = url;
    } catch (error) {
      if (error instanceof CheckoutPriceChangedError) {
        // The price that was shown no longer holds; drop it so the next one is fresh.
        setQuotes((prev) => ({ ...prev, [packId]: null }));
        setResets((prev) => ({ ...prev, [packId]: (prev[packId] ?? 0) + 1 }));
      }
      toast.error(error instanceof Error ? error.message : "Could not start checkout.");
      setBusy(null);
    }
  };

  return (
    <div className="space-y-10">
      <BalanceCard balance={balance} loading={loading} showMembership={accessLevel === "full"} />

      <OffersBlock open />
      <CouponsBlock open />

      <section id="top-up" className="scroll-mt-24">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="font-editorial text-[1.4rem] font-semibold tracking-[-0.01em] text-ink-900">Top up</h2>
          <p className="text-sm text-ink-500">One-time packs never expire.</p>
        </div>

        {accessLevel !== "full" ? (
          <p className="mt-4 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            Verify your account to purchase Sparks.
          </p>
        ) : packs.length === 0 ? (
          <p className="mt-4 text-sm text-ink-500">No top-up packs are available right now.</p>
        ) : (
          <>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {packs.map((pack) => {
                const raw = pack.prices[currency];
                const price = typeof raw === "number" && raw > 0 ? raw : null;
                const quote = quotes[pack.id] ?? null;
                // What the button says is what is charged: the quote's total when
                // there is one, the list price otherwise.
                const shown = quote ? fromMinorUnits(quote.lines.totalMinor, quote.lines.currency) : price;
                return (
                  <div
                    key={pack.id}
                    data-pack
                    className="group flex flex-col rounded-[6px_20px_20px_6px] border border-ink-200/80 border-l-[6px] border-l-magic-300 bg-white p-5 transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-0.5 hover:border-l-magic-500 hover:shadow-soft"
                  >
                    <p className="flex flex-wrap items-baseline gap-x-2 font-editorial text-[1.75rem] leading-none font-semibold tracking-[-0.01em] text-ink-900">
                      {packTotalSparks(pack).toLocaleString()}
                      <span className="font-sans text-sm font-medium tracking-normal text-ink-500">Sparks</span>
                    </p>
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-500">
                      {pack.label}
                      {pack.bonusSparks > 0 && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          +{pack.bonusSparks.toLocaleString()} bonus
                        </span>
                      )}
                    </p>
                    {price !== null && (
                      <PackCouponBox
                        className="mt-3"
                        packId={pack.id}
                        currency={currency}
                        resetKey={resets[pack.id] ?? 0}
                        onQuote={(next) => setQuotes((prev) => ({ ...prev, [pack.id]: next }))}
                      />
                    )}
                    <div className="mt-auto pt-5">
                      <Button
                        className="w-full"
                        variant="secondary"
                        leftIcon={busy === pack.id ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                        disabled={busy !== null || price === null}
                        onClick={() => void buy(pack.id)}
                      >
                        {shown !== null ? fmtMoney(shown, currency) : "Unavailable"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-ink-500">Sales tax, if any, is added at payment.</p>
          </>
        )}
      </section>

      <section>
        <h2 className="font-editorial text-[1.4rem] font-semibold tracking-[-0.01em] text-ink-900">Activity</h2>
        {ledger.length === 0 ? (
          <p className="mt-3 font-hand text-xl text-ink-500">Your Spark activity will appear here.</p>
        ) : (
          <ol className="mt-3">
            {ledger.slice(0, 50).map((entry) => {
              const earned = entry.amount >= 0;
              return (
                <li
                  key={entry.id}
                  className="flex items-center gap-3.5 border-b border-dashed border-ink-200 py-3.5 text-sm last:border-b-0"
                >
                  <span
                    className={
                      earned
                        ? "flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"
                        : "flex size-8 shrink-0 items-center justify-center rounded-full bg-magic-50 text-magic-600"
                    }
                  >
                    {earned ? <ArrowDownLeft className="size-4" /> : <Sparkles className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink-800">
                      {sparkActivityLabel(entry.type, entry.reason)}
                    </span>
                    {entry.at > 0 && <span className="block text-xs text-ink-500">{formatWhen(entry.at)}</span>}
                  </span>
                  <span
                    className={
                      earned
                        ? "font-semibold text-emerald-700 tabular-nums"
                        : "font-medium text-ink-600 tabular-nums"
                    }
                  >
                    {earned ? "+" : "\u2212"}
                    {Math.abs(entry.amount).toLocaleString()}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}

/**
 * The balance, set on deep indigo with a slow-breathing violet glow (violet is
 * reserved for Sparks and generation) and a few sparks drifting up through it.
 */
function BalanceCard({
  balance,
  loading,
  showMembership,
}: {
  balance: number;
  loading: boolean;
  showMembership: boolean;
}) {
  const cardRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.to("[data-glow]", {
        scale: 1.15,
        opacity: 0.85,
        duration: 3.2,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
        stagger: 1.4,
      });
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
      className="relative isolate overflow-hidden rounded-[28px] bg-ink-900 px-6 py-7 text-white sm:px-9 sm:py-9"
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
      {[
        "right-[18%] bottom-8 size-3.5",
        "right-[30%] bottom-4 size-2.5",
        "right-[10%] bottom-14 size-2",
        "right-[24%] bottom-16 size-3",
      ].map((pos) => (
        <Sparkles key={pos} data-spark aria-hidden className={`invisible absolute -z-10 text-magic-200 ${pos}`} />
      ))}

      <p className="flex items-center gap-2 text-sm font-medium text-magic-200">
        <Sparkles className="size-4" />
        Spark balance
      </p>
      <p className="mt-4 font-editorial text-6xl leading-none font-bold tracking-[-0.02em] sm:text-7xl">
        {loading ? "\u2014" : <AnimatedNumber value={balance} />}
      </p>
      <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-200">
        Sparks power image generation. Writing, editing and story steps remain free.
      </p>
      <div className="mt-7 flex flex-wrap gap-2.5">
        <a
          href="#top-up"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink-900 transition hover:bg-magic-50 focus-visible:ring-2 focus-visible:ring-magic-300 focus-visible:outline-none"
        >
          <Plus className="size-4" />
          Top up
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

function formatWhen(at: number): string {
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

function sparkActivityLabel(type: string, reason: string): string {
  if (type === "grant") {
    if (reason.startsWith("subscription")) return "Membership Sparks";
    if (reason === "starter") return "Welcome Sparks";
    if (reason === "signup bonus") return "Signup bonus";
    if (reason === "verify bonus") return "Verification bonus";
    if (reason.startsWith("referral")) return "Referral reward";
    return "Sparks granted";
  }
  if (type === "purchase") return reason === "gift" ? "Gift redeemed" : "Top-up purchase";
  if (type === "refund") return "Refund";
  if (reason.includes("anchor")) return "Character art";
  if (reason.toLowerCase().includes("cover")) return "Cover art";
  if (reason.toLowerCase().includes("page") || reason.toLowerCase().includes("illustration")) return "Page art";
  return reason || "Generation";
}
