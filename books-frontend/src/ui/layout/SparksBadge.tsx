"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, Plus, ArrowDownRight, ArrowUpRight, Gift, Copy, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "../components/Modal";
import { Popover } from "../components/Popover";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Skeleton } from "../components/Skeleton";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { cn } from "../lib/cn";
import { dockItem, dockItemOpen } from "./chrome";
import { useSparksStore } from "../../state/sparksStore";
import { useSparksUiStore } from "../../state/sparksUiStore";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import {
  CheckoutPriceChangedError,
  buySparkGift,
  buySparkPack,
  claimSparkGift,
  listMyGifts,
  type SparkGiftSummary,
} from "../../platform/payments";
import { fetchReferralOverview, type ReferralOverview } from "../../platform/referrals";
import { packTotalSparks } from "../../core/config/sparks";
import { fmtMoney } from "../admin/tabs/products/parts";
import { PackCouponBox } from "../checkout/PackCouponBox";
import { fromMinorUnits, type DigitalQuoteView } from "../../core/billing/printQuote";
import { useImageActionRange } from "./SparkCost";
import { OffersBlock } from "./OffersBlock";
import { CouponsBlock } from "./CouponsBlock";

/**
 * The Spark balance pill in the top bar. Shows the live balance and opens a
 * lightweight wallet: buyable top-up packs + recent ledger activity. The wallet
 * open-state lives in a store so an out-of-Sparks AI call (HTTP 402) can pop it
 * automatically and pre-suggest a pack. Only rendered when the economy is on.
 */
export function SparksBadge({
  walletOnly = false,
  docked = false,
}: {
  /** Mount just the wallet dialog, not the pill — for screens (the guide) that hide the pill but still open the wallet. */
  walletOnly?: boolean;
  /** Rendered as the Sparks item of the app bar's dock (see `AccountDock`). */
  docked?: boolean;
} = {}) {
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
  const [busy, setBusy] = useState<string | null>(null);
  // The quote a pack's code produced, kept per pack, because a code is quoted
  // against the price it will come off, and the packs are priced far enough apart
  // that a minimum spend qualifies on one and not the next. The row's quote covers
  // its gift button too: a gift is the same pack purchase, granted to somebody
  // else. A pack with no code has no entry — the server prices it as it's bought.
  const [quotes, setQuotes] = useState<Record<string, DigitalQuoteView | null>>({});
  const [resets, setResets] = useState<Record<string, number>>({});
  const staleQuote = (packId: string) => {
    setQuotes((prev) => ({ ...prev, [packId]: null }));
    setResets((prev) => ({ ...prev, [packId]: (prev[packId] ?? 0) + 1 }));
  };

  // Glint the ✦ when Sparks ARRIVE — the little "fairy dust" moment. Spends
  // deliberately pass unannounced: animating every deduction turns the pill
  // into a meter the user watches drain, which makes a creative tool feel like
  // a taxi. Running out is still surfaced, by the amber state below, at the
  // point where it actually affects them.
  const prevBalance = useRef<number | null>(null);
  const [glintKey, setGlintKey] = useState(0);
  useEffect(() => {
    if (prevBalance.current !== null && balance > prevBalance.current) {
      setGlintKey((k) => k + 1);
    }
    prevBalance.current = balance;
  }, [balance]);

  // Welcome moment: the first time a guest's starter grant lands, pop the
  // wallet once so they learn they have Sparks to spend (and what's next on
  // the ladder). Waiting for balance > 0 means the modal always shows the
  // granted amount, never an empty zero.
  useEffect(() => {
    if (accessLevel !== "guest" || balance <= 0) return;
    try {
      if (localStorage.getItem("sparksWelcomeShown")) return;
      localStorage.setItem("sparksWelcomeShown", "1");
    } catch {
      return; // storage unavailable — skip rather than nag on every visit
    }
    openWallet();
  }, [accessLevel, balance, openWallet]);

  const packs = sparks.packs.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);

  // "Running low" = can't afford one more page render at the chosen tier; "out"
  // = at/below zero. Uses the upper bound of the tier estimate to be safe.
  // Skip the amber "low" treatment while the first balance snapshot is in
  // flight so a real balance doesn't flash as zero.
  const pageRange = useImageActionRange("pageIllustration");
  const pageEstimate = pageRange?.maxSparks ?? 0;
  const outOf = !balanceLoading && balance <= 0;
  const runningLow = !balanceLoading && !outOf && pageEstimate > 0 && balance < pageEstimate;
  const low = outOf || runningLow;

  // When opened due to a shortfall, suggest the smallest pack that covers it.
  const suggestedPackId =
    needed != null
      ? (packs.find((p) => packTotalSparks(p) >= needed) ?? packs[packs.length - 1])?.id ?? null
      : null;

  const buy = async (packId: string) => {
    setBusy(packId);
    try {
      const quote = quotes[packId] ?? null;
      const { url } = await buySparkPack(
        packId,
        baseCurrency,
        quote?.discount?.code ?? undefined,
        undefined,
        undefined,
        quote?.quoteId,
      );
      window.location.href = url;
    } catch (err) {
      if (err instanceof CheckoutPriceChangedError) staleQuote(packId);
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
      setBusy(null);
    }
  };

  const buyGift = async (packId: string) => {
    setBusy(`gift-${packId}`);
    try {
      const quote = quotes[packId] ?? null;
      const { url } = await buySparkGift({
        packId,
        currency: baseCurrency,
        couponCode: quote?.discount?.code ?? undefined,
        quoteId: quote?.quoteId,
      });
      window.location.href = url;
    } catch (err) {
      if (err instanceof CheckoutPriceChangedError) staleQuote(packId);
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
      setBusy(null);
    }
  };

  return (
    <>
      {!walletOnly && (
      <Popover
        align="end"
        panelClassName="w-72 p-0 overflow-hidden"
        trigger={(open) =>
        docked ? (
          <span
            className={cn(
              dockItem,
              open && dockItemOpen,
              low && "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100",
            )}
            title={low ? "Your Sparks are running low" : "Your Sparks"}
          >
            <span className="sr-only">Sparks balance:</span>
            <Sparkles
              key={glintKey}
              aria-hidden
              className={cn("size-4", low ? "text-amber-600" : "text-magic-500", glintKey > 0 && "animate-glint")}
            />
            {balanceLoading ? (
              <Skeleton className="h-4 w-7" rounded="full" />
            ) : (
              <AnimatedNumber value={balance} className="tabular-nums" />
            )}
          </span>
        ) : (
        <span
          // Quiet by default, loud only when it matters: the balance stays a
          // neutral, low-contrast pill until it can't cover the next render.
          className={`inline-flex h-8 items-center gap-1.5 rounded-full pl-2.5 pr-1.5 font-display text-[13.5px] ring-1 ring-inset transition ${
            low
              ? "bg-amber-50 font-semibold text-amber-700 ring-amber-200 group-hover:bg-amber-100"
              : "bg-transparent font-medium text-ink-600 ring-ink-900/12 group-hover:bg-ink-900/[0.04] group-hover:text-ink-900"
          }`}
          title="Your Sparks"
        >
          <span className="sr-only">Sparks balance:</span>
          <Sparkles
            key={glintKey}
            className={`size-4 ${low ? "" : "text-magic-500"} ${glintKey > 0 ? "animate-glint" : ""}`}
          />
          {balanceLoading ? (
            <Skeleton className="h-4 w-8" rounded="full" />
          ) : (
            <AnimatedNumber value={balance} className="tabular-nums" />
          )}
          <span
            aria-hidden
            className={`ml-0.5 inline-flex size-4 items-center justify-center rounded-full transition ${
              low
                ? "bg-amber-200/80 text-amber-800 group-hover:bg-amber-300/80"
                : "bg-ink-900/[0.06] text-ink-600 group-hover:bg-brand-600 group-hover:text-white"
            }`}
          >
            <Plus className="size-3" />
          </span>
        </span>
        )
        }
      >
        {(close) => (
          <>
            <div className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Sparks balance</p>
                  <p className="mt-1 flex items-center gap-2 font-display text-2xl font-bold tabular-nums text-ink-900">
                    <Sparkles className="size-5 text-magic-500" />
                    {balanceLoading ? "—" : balance.toLocaleString()}
                  </p>
                </div>
                <Button
                  size="sm"
                  leftIcon={<Plus className="size-3.5" />}
                  onClick={() => {
                    close();
                    openWallet();
                  }}
                >
                  Top up
                </Button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-500">
                Sparks power image generation. Story and text steps stay free.
              </p>
              {outOf && <p className="mt-2 text-xs font-medium text-amber-700">Top up to keep illustrating.</p>}
              {runningLow && <p className="mt-2 text-xs font-medium text-amber-700">Running low for another page.</p>}
            </div>
            <Link
              href="/account/sparks"
              onClick={close}
              className="flex items-center justify-center gap-1.5 border-t border-ink-100 bg-ink-50/70 px-4 py-2.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-50"
            >
              Wallet &amp; activity
              <span aria-hidden>→</span>
            </Link>
          </>
        )}
      </Popover>
      )}

      <Modal open={walletOpen} onClose={closeWallet} title="Your Sparks" size="max-w-md">
        <div className="space-y-4">
          <div className="bg-magic rounded-xl p-4 text-center ring-1 ring-inset ring-magic-300/50">
            <div className="flex items-center justify-center gap-2 text-3xl font-bold text-magic-700">
              <Sparkles className="size-6" />
              {balance.toLocaleString()}
            </div>
            <p className="mt-1 text-xs text-ink-500">
              Sparks pay for image generation. Text and story steps are always free.
            </p>
            {needed != null ? (
              <p className="mt-2 text-xs font-medium text-amber-700">
                You need {needed.toLocaleString()} more Spark{needed === 1 ? "" : "s"} to finish that —
                top up below.
              </p>
            ) : outOf ? (
              <p className="mt-2 text-xs font-medium text-amber-700">
                You&apos;re out of Sparks — top up to keep illustrating.
              </p>
            ) : runningLow ? (
              <p className="mt-2 text-xs font-medium text-amber-700">
                Running low — not quite enough for another page.
              </p>
            ) : null}
          </div>

          {/* Guests / unverified users can't buy — their next Sparks come from
              the remaining ladder rungs, so pitch those instead of packs. */}
          {accessLevel === "guest" && (
            <div className="space-y-2 rounded-xl bg-brand-50 p-3 text-center">
              <p className="text-xs text-ink-600">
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
                size="sm"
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
            <div className="rounded-xl bg-brand-50 p-3 text-center">
              <p className="text-xs text-ink-600">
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

          {accessLevel === "full" && packs.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Top up</div>
              {packs.map((pack) => {
                const raw = pack.prices[baseCurrency];
                const price = typeof raw === "number" && raw > 0 ? raw : null;
                const packQuote = quotes[pack.id] ?? null;
                // What the button says is what is charged: the quote's total when
                // there is one, the list price otherwise.
                const shown = packQuote
                  ? fromMinorUnits(packQuote.lines.totalMinor, packQuote.lines.currency)
                  : price;
                const total = packTotalSparks(pack);
                const suggested = pack.id === suggestedPackId;
                return (
                  <div
                    key={pack.id}
                    className={`rounded-lg bg-white p-2.5 ring-1 ring-inset transition ${
                      suggested ? "ring-2 ring-brand-400" : "ring-ink-100"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-semibold text-ink-800">
                          {total.toLocaleString()} Sparks
                          {pack.bonusSparks > 0 && (
                            <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              +{pack.bonusSparks} bonus
                            </span>
                          )}
                          {suggested && (
                            <span className="ml-1.5 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-700">
                              suggested
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-ink-400">{pack.label}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Buy this pack as a gift — you'll get a claim code to share."
                          leftIcon={<Gift className="size-3.5" />}
                          loading={busy === `gift-${pack.id}`}
                          disabled={price === null}
                          onClick={() => buyGift(pack.id)}
                        />
                        <Button
                          size="sm"
                          variant={suggested ? "primary" : "secondary"}
                          leftIcon={<Plus className="size-3.5" />}
                          loading={busy === pack.id}
                          disabled={price === null}
                          onClick={() => buy(pack.id)}
                        >
                          {shown !== null ? fmtMoney(shown, baseCurrency) : "—"}
                        </Button>
                      </div>
                    </div>
                    {price !== null && (
                      <PackCouponBox
                        className="mt-2"
                        packId={pack.id}
                        currency={baseCurrency}
                        resetKey={resets[pack.id] ?? 0}
                        onQuote={(next) => setQuotes((prev) => ({ ...prev, [pack.id]: next }))}
                      />
                    )}
                  </div>
                );
              })}
              <p className="text-[11px] text-ink-400">Sales tax, if any, is added at payment.</p>
            </div>
          )}

          {accessLevel === "full" && <GiftsAndInvites open={walletOpen} />}

          {accessLevel === "full" && hasPaidPlans && (
            <button
              type="button"
              onClick={() => {
                closeWallet();
                router.push("/account/membership");
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-50 py-2 text-xs font-medium text-brand-700 transition hover:bg-brand-100"
            >
              <Sparkles className="size-3.5" />
              Get monthly Sparks with a plan — usually cheaper
            </button>
          )}

          {ledger.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Recent activity</div>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {ledger.slice(0, 20).map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 text-ink-500">
                      {e.amount >= 0 ? (
                        <ArrowDownRight className="size-3.5 text-emerald-500" />
                      ) : (
                        <ArrowUpRight className="size-3.5 text-ink-400" />
                      )}
                      {labelFor(e.type, e.reason)}
                    </span>
                    <span className={e.amount >= 0 ? "font-medium text-emerald-600" : "text-ink-500"}>
                      {e.amount >= 0 ? "+" : ""}
                      {e.amount.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

/**
 * The wallet's "gifts & invites" block: redeem a gift code, an entry point into
 * the invite screen carrying the live offer, any invite rewards still waiting to
 * be used, and the claim codes of gifts you bought. Loaded lazily when the wallet
 * opens; failures degrade to just the redeemer.
 */
function GiftsAndInvites({ open }: { open: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [referral, setReferral] = useState<ReferralOverview | null>(null);
  const [gifts, setGifts] = useState<SparkGiftSummary[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const closeWallet = useSparksUiStore((s) => s.closeWallet);
  const openInvite = () => {
    closeWallet();
    router.push("/account/invites");
  };

  useEffect(() => {
    if (!open) return;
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

  // Discounts earned by inviting apply themselves at checkout, so the only thing
  // worth surfacing here is that they EXIST and when they lapse.
  const usableRewards = (referral?.rewards ?? []).filter(
    (r) => r.status === "granted" && !r.used && r.expiresAt !== null,
  );

  const claim = async () => {
    if (!code.trim()) return;
    setClaiming(true);
    try {
      const sparks = await claimSparkGift(code);
      toast.success(`Gift redeemed — ${sparks.toLocaleString()} Sparks added!`);
      setCode("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not claim this gift.");
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Redeem a gift code */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">
          Have a gift code?
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void claim();
          }}
        >
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX"
            className="font-mono"
          />
          <Button type="submit" size="sm" variant="secondary" loading={claiming} disabled={!code.trim()}>
            Redeem
          </Button>
        </form>
      </div>

      {loadingExtras ? (
        <div className="flex items-center justify-center gap-2 py-3 text-xs text-ink-400">
          <Loader2 className="size-3.5 animate-spin" /> Loading gifts & invites…
        </div>
      ) : (
        <>
          {/* Referral program */}
          {referral?.enabled && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={openInvite}
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-left text-xs text-emerald-800 transition hover:bg-emerald-100"
              >
                <span className="flex items-center gap-1.5">
                  <Users className="size-3.5 shrink-0" />
                  {referral.teaser || referral.headline || "Invite a friend"}
                </span>
                <span className="shrink-0 font-semibold">Invite →</span>
              </button>
              {usableRewards.length > 0 && (
                <div className="space-y-1">
                  {usableRewards.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg bg-emerald-50/60 px-3 py-1.5 text-[11px] text-emerald-800"
                    >
                      <span className="font-semibold">{r.summary}</span>
                      {r.expiresAt ? (
                        <span className="text-emerald-700/80">
                          {" "}
                          · use by {new Date(r.expiresAt).toLocaleDateString()}
                        </span>
                      ) : null}
                      <span className="block text-emerald-700/70">Applies automatically at checkout.</span>
                    </div>
                  ))}
                </div>
              )}
              {(referral.rewards ?? [])
                .filter((r) => r.status === "pending")
                .slice(0, 3)
                .map((r) => (
                  <div key={r.id} className="rounded-lg bg-ink-50/70 px-3 py-1.5 text-[11px] text-ink-500">
                    <span className="font-medium text-ink-700">+{r.summary}</span> pending — unlocks{" "}
                    {r.unlocks}
                  </div>
                ))}
            </div>
          )}
        </>
      )}

      {/* Gifts this user bought */}
      {!loadingExtras && gifts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">
            Gifts you bought
          </div>
          {gifts.map((g) => (
            <div
              key={g.code}
              className="flex items-center justify-between gap-2 rounded-lg bg-ink-50/60 px-3 py-1.5 text-xs"
            >
              <span className="text-ink-600">
                {g.sparks.toLocaleString()} ✦ · {g.status === "claimed" ? "redeemed" : "not redeemed yet"}
              </span>
              <button
                type="button"
                className="flex items-center gap-1 font-mono font-semibold text-ink-700 hover:text-brand-700"
                title="Copy the claim code"
                onClick={() =>
                  void navigator.clipboard.writeText(g.code).then(
                    () => toast.success("Gift code copied!"),
                    () => toast.error("Could not copy."),
                  )
                }
              >
                {g.code} <Copy className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function labelFor(type: string, reason: string): string {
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
