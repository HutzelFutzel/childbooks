/**
 * Digital-edition (ebook) purchase flow. Fully admin-configurable via
 * `PricingSettings.ebook` (enabled, per-currency price, print-bundle discount).
 *
 * Flow: fetch the server-authoritative quote (price + any print-owner discount
 * + ownership) → have the server render the book to a screen-quality PDF →
 * `/checkout/ebook` → redirect to Stripe. The download unlocks only after the
 * payment webhook confirms funds. Already-owned books show a download button
 * instead — plus, when the fingerprint suggests the design has moved on since
 * that copy was made, a free "update to your latest design" action that
 * re-renders and swaps in a fresh PDF at no charge.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Download, Loader2, ShieldCheck, Tablet } from "lucide-react";
import { pageTrimForConfig } from "../../core/book";
import { renderFingerprint } from "../../core/print/fingerprint";
import { fetchRenderAvailability, renderBook } from "../../platform/renders";
import { COVER_FRONT_ID, type BookDesign, type Project } from "../../core/types";
import { useAppConfigStore } from "../../state/appConfigStore";
import {
  CheckoutPriceChangedError,
  fetchEbookQuote,
  startEbookCheckout,
  type EbookQuote,
} from "../../platform/payments";
import { fromMinorUnits } from "../../core/billing/printQuote";
import { fetchDownloadLink } from "../../platform/downloads";
import { QuoteCouponField } from "./QuoteCouponField";
import { OfferPreviewNote } from "./OfferPreviewNote";
import { useCheckoutUiStore } from "../../state/checkoutUiStore";
import { bookSaveProblem, flushProjectSaves } from "../../state/projectsStore";
import { Button } from "../components/Button";
import { BookMockup } from "../components/BookMockup";
import { Card, CardBody } from "../components/Card";
import { CoverStage, FlatCover, PricePulse, TearLine } from "./CheckoutDecor";
import type { DesignPage } from "../design/designInit";
import { notify } from "../lib/notify";
import { DIGITAL_WAIVER_TEXT_VERSION } from "../../core/config/consumerLaw";
import { useShipCountry } from "../hooks/useShipCountry";
import { useLegalT } from "../i18n/legalT";
import { BindingOrderNote, DigitalWaiverCheckbox, useEuConsumerRules } from "./ConsumerLawNotices";

type Phase = "quote" | "ready" | "rendering" | "redirecting";

export function EbookCheckout({
  onBack,
  project,
  design,
  cover,
  initialQuote = null,
  onBusyChange,
}: {
  onBack: () => void;
  project: Project;
  /** Only for the fingerprint now — the server renders from the saved book. */
  design: BookDesign;
  cover?: DesignPage;
  /**
   * A quote the caller already fetched (e.g. the order screen, so its "Get the
   * ebook" card can read "Download your ebook" before this dialog ever opens).
   * Seeds state so an owner doesn't see a "Checking the price…" flash for a
   * fact already known. A fresh quote is still fetched in the background —
   * price and ownership are server-authoritative and this is about to either
   * charge money or grant a download, so the seed is a head start, not the
   * final word.
   */
  initialQuote?: EbookQuote | null;
  /** Told when buying starts and stops, so the surrounding stage holds Back still. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const baseCurrency = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  const openConfirmation = useCheckoutUiStore((s) => s.openConfirmation);
  // The PDF is rendered at the book's own trim (minus the print bleed), so the
  // digital edition is the same book in the same shape — worth saying, since the
  // size was chosen for a printed object.
  const trim = pageTrimForConfig(project.config);
  const [phase, setPhase] = useState<Phase>(initialQuote ? "ready" : "quote");
  const [status, setStatus] = useState("");
  const [quote, setQuote] = useState<EbookQuote | null>(initialQuote);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  // The code the customer asked us to try. Only ever a REQUEST: it goes to the
  // server with the quote request, and whether it applied — and for how much — is
  // whatever the quote says. Nothing about a discount is worked out here.
  const codeRef = useRef("");
  const [codeVersion, setCodeVersion] = useState(0);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  // Bumped to fetch a fresh quote when the one being paid was refused as stale.
  const [refresh, setRefresh] = useState(0);
  const [pricing, setPricing] = useState(false);
  // Something to pay for at all: not owned, not covered by the plan, not free.
  const payable = Boolean(quote && quote.enabled && !quote.owned && !quote.included && quote.price > 0);
  const { t: legalT, locale: legalLocale } = useLegalT();
  // § 356(5) BGB: an EU buyer must expressly agree to immediate delivery and
  // acknowledge losing the right of withdrawal before paying for the ebook.
  // The server enforces the same rule; when it knows better (`waiver_required`)
  // the box appears even if this browser's guess said otherwise.
  const { detected: detectedCountry } = useShipCountry();
  const euRules = useEuConsumerRules(detectedCountry);
  const [serverWantsWaiver, setServerWantsWaiver] = useState(false);
  const waiverNeeded = payable && (euRules || serverWantsWaiver);
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [waiverNudge, setWaiverNudge] = useState(false);
  const buyLabel = legalT("checkout.legal.buyNow");
  const priceQuote = quote?.priceQuote ?? null;
  // What is charged is the server's quote — the browser adds and subtracts nothing.
  const due = priceQuote ? fromMinorUnits(priceQuote.lines.totalMinor, priceQuote.lines.currency) : (quote?.price ?? 0);
  // Until the quote is in, the list price is a guess about what will be charged.
  const priceReady = !payable || (priceQuote != null && !pricing);
  // Bumped when the customer leaves (Back, or the dialog unmounting). `buy()`
  // is a chain of awaits ending in a redirect to payment; without this, going
  // back mid-render still carried on and sent them to Stripe from a screen
  // they'd already left.
  const runRef = useRef(0);
  useEffect(
    () => () => {
      runRef.current += 1;
    },
    [],
  );
  const fingerprint = useMemo(() => renderFingerprint(project, design), [project, design]);
  // Whether the owned copy might be behind the current design. Unknown for
  // entitlements delivered before we tracked this (`ownedFingerprint` null) —
  // treated as "maybe stale" rather than hidden, since offering a free,
  // no-op refresh is harmless and the alternative is an ebook that can never
  // be told apart from a design that moved on since it was made.
  const mayBeStale = Boolean(quote?.owned) && quote?.ownedFingerprint !== fingerprint;

  // Owned ebooks are fetched through the gated, logged download endpoint (the
  // raw file URL is never exposed), so each download is authorized + recorded.
  async function downloadOwned() {
    const win = window.open("", "_blank");
    setDownloading(true);
    try {
      const url = await fetchDownloadLink(project.id);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      notify.error(err);
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    // A seeded quote already answers the question this phase exists to
    // answer ("owned, included, or priced at X?") — skip straight to "ready"
    // instead of flashing a spinner over an answer the caller already has.
    setQuote((prev) => (codeVersion > 0 || refresh > 0 ? prev : (initialQuote ?? null)));
    setPhase((prev) => (codeVersion > 0 || refresh > 0 ? prev : initialQuote ? "ready" : "quote"));
    setError(null);
    setPricing(true);
    let cancelled = false;
    void fetchEbookQuote(project.id, baseCurrency, codeRef.current || undefined)
      .then((q) => {
        if (cancelled) return;
        setQuote(q);
        setPhase("ready");
        setPricing(false);
        // A code the server didn't apply is dropped, so it isn't re-sent (and
        // counted against the guessing limit) with every later quote.
        setCodeMessage(q.priceQuote?.couponRejection?.message ?? null);
        codeRef.current = q.priceQuote?.discount?.code ?? "";
      })
      .catch((err) => {
        if (cancelled) return;
        // Only surface the error if there was nothing to fall back on — a
        // seeded quote means the background refresh merely failed to
        // *improve* on an answer that's still good enough to act on.
        if (!initialQuote) {
          setError(err instanceof Error ? err.message : "We couldn't price the ebook.");
        }
        setPhase("ready");
        setPricing(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, baseCurrency, initialQuote, codeVersion, refresh]);

  /**
   * A book that hasn't changed since it was last rendered doesn't need to be
   * rendered again — the backend still has the exact PDF. Worth the round trip:
   * it's the difference between a minute of rasterizing and an instant buy, and
   * the second copy is byte-identical to the first.
   */
  async function buy() {
    if (waiverNeeded && !waiverAccepted) {
      setWaiverNudge(true);
      return;
    }
    const run = ++runRef.current;
    setError(null);
    setPhase("rendering");
    setStatus("Preparing your book…");
    try {
      // The server renders the SAVED book, so the last edit has to be on disk
      // before it looks — otherwise it renders the version before this one.
      await flushProjectSaves();
      const unsaved = bookSaveProblem(project.id);
      if (unsaved) throw new Error(unsaved);
      const availability = await fetchRenderAvailability(fingerprint);
      if (!availability.ebook) {
        await renderBook({
          fingerprint,
          projectId: project.id,
          documents: [{ kind: "ebook" }],
          onProgress: (step) => {
            if (runRef.current === run) setStatus(step);
          },
        });
      }
      if (runRef.current !== run) return;
      await checkout(run);
    } catch (err) {
      if (runRef.current !== run) return;
      setPhase("ready");
      setError(err instanceof Error ? err.message : "We couldn't prepare your book.");
    }
  }

  async function checkout(run: number) {
    try {
      const included = quote?.included ?? false;
      const owned = quote?.owned ?? false;
      const free = included || owned;
      setPhase("redirecting");
      setStatus(owned ? "Updating your ebook…" : free ? "Adding it to your library…" : "Opening secure payment…");
      const result = await startEbookCheckout({
        projectId: project.id,
        title: project.title,
        currency: quote?.currency ?? baseCurrency,
        fingerprint,
        // The quote being paid, and the code it applied. A free grant has neither.
        quoteId: free ? undefined : priceQuote?.quoteId,
        couponCode: free ? undefined : (priceQuote?.discount?.code ?? undefined),
        digitalWaiver:
          !free && waiverAccepted
            ? { accepted: true, textVersion: DIGITAL_WAIVER_TEXT_VERSION, locale: legalLocale }
            : undefined,
      });
      if (runRef.current !== run) return;
      if ("granted" in result) {
        // Included with the plan, or a free refresh of an ebook already
        // owned — either way there's no Stripe redirect to bring the
        // confirmation up. Open it directly: the download is the whole
        // product, and it belongs on a screen with a button, not in a toast.
        setQuote((q) => (q ? { ...q, owned: true, ownedFingerprint: fingerprint } : q));
        setPhase("ready");
        onBack();
        openConfirmation({ kind: "ebook", projectId: project.id });
        return;
      }
      window.location.href = result.url;
    } catch (err) {
      if (runRef.current !== run) return;
      setPhase("ready");
      setError(err instanceof Error ? err.message : "We couldn't start checkout.");
      // The price the customer approved no longer holds: show the new one before
      // anything is charged.
      if (err instanceof CheckoutPriceChangedError) setRefresh((n) => n + 1);
      if (err instanceof Error && (err as { code?: string }).code === "waiver_required") {
        setServerWantsWaiver(true);
        setWaiverNudge(true);
      }
    }
  }

  const busy = phase === "rendering" || phase === "redirecting";
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const aspect = cover?.aspect ?? trim.widthIn / trim.heightIn;
  const coverDesign = design.pages[COVER_FRONT_ID];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6 lg:pt-10">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <div data-reveal>
            <Card className="overflow-hidden rounded-[28px]">
              {/* The printed book steps back, the screen steps forward: the same
                  story, made portable. */}
              <CoverStage className="px-5 pb-10 pt-10 sm:pb-12">
                <div className="relative mx-auto flex w-fit items-end justify-center">
                  <div className="absolute -left-32 bottom-0 hidden sm:block" style={{ transform: "scale(0.85) rotate(-5deg)" }}>
                    <BookMockup
                      blobId={cover?.blobId}
                      title={project.title}
                      pageDesign={coverDesign}
                      aspect={aspect}
                      width={120}
                      variant="flat"
                    />
                  </div>
                  <div className="relative rounded-[26px] bg-ink-900 p-2.5 shadow-lifted ring-1 ring-ink-700">
                    <span aria-hidden className="absolute left-1/2 top-1 size-1 -translate-x-1/2 rounded-full bg-ink-600" />
                    <div className="overflow-hidden rounded-[18px]">
                      <FlatCover
                        blobId={cover?.blobId}
                        pageDesign={coverDesign}
                        aspect={aspect}
                        width={aspect >= 1 ? 230 : 172}
                        title={project.title}
                      />
                    </div>
                  </div>
                  <span className="absolute -right-6 -top-4 rotate-6 rounded-full bg-white px-3 py-1 font-hand text-lg font-semibold text-brand-600 shadow-soft ring-1 ring-brand-100">
                    {quote?.owned ? "it's yours!" : "PDF"}
                  </span>
                </div>
              </CoverStage>
              <CardBody className="p-5 sm:p-7">
                <h2 className="font-editorial text-2xl font-semibold tracking-tight text-ink-900 sm:text-[1.7rem]">
                  {quote?.owned ? "Ready whenever you are" : "The same story, made portable"}
                </h2>
                <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-600">
                  Your complete {trim.widthIn} × {trim.heightIn} in book, prepared as a crisp PDF for
                  tablets, phones and computers.
                </p>
                <ul className="mt-5 grid gap-2.5 sm:grid-cols-3">
                  {[
                    { icon: <BookOpen className="size-4" />, text: "Every illustrated page, in reading order" },
                    { icon: <Tablet className="size-4" />, text: "One file for any device" },
                    { icon: <Download className="size-4" />, text: "Download again anytime" },
                  ].map((item) => (
                    <li
                      key={item.text}
                      className="flex items-start gap-2.5 rounded-2xl bg-paper-100 px-3 py-2.5 text-[13px] leading-snug text-ink-700 ring-1 ring-inset ring-paper-300"
                    >
                      <span className="mt-0.5 text-brand-600">{item.icon}</span>
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>

                {quote?.owned && mayBeStale && (
                  <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-accent-200 bg-accent-50/70 px-4 py-3.5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-800">Your design has changed</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-500">
                        Refresh the PDF with your latest edits at no extra cost.
                      </p>
                    </div>
                    <Button variant="secondary" loading={busy} onClick={() => void buy()}>
                      Update digital edition
                    </Button>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>

          {/* How buying it works, said once, in three beats. */}
          {!quote?.owned && (
            <div data-reveal>
              <ol className="grid gap-3 sm:grid-cols-3">
                {[
                  {
                    title: quote?.included ? "Add it" : "Pay securely",
                    text: quote?.included ? "It's part of your plan — no payment." : "Stripe handles the payment; tax is shown first.",
                  },
                  { title: "We prepare it", text: "Your book is turned into a PDF — usually about a minute." },
                  { title: "Read anywhere", text: "Download right away, and again anytime from Downloads." },
                ].map((step, i) => (
                  <li key={step.title} className="rounded-[22px] bg-white/70 p-4 ring-1 ring-ink-100 backdrop-blur">
                    <span className="font-editorial text-sm font-semibold italic text-brand-600">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <p className="mt-1 font-display text-[15px] font-semibold text-ink-900">{step.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-6" data-reveal>
          <Card className="overflow-hidden rounded-[28px] shadow-lifted">
            <CardBody className="space-y-5 p-5">
              <div className="text-center">
                <p className="font-hand text-lg font-semibold leading-none text-brand-600">your order</p>
                <p className="mt-1 truncate font-editorial text-xl font-semibold text-ink-900">
                  {project.title || "Your storybook"}
                </p>
                <p className="mt-1 text-xs text-ink-500">Digital edition · High-quality PDF</p>
              </div>

              <TearLine className="!my-0" />

              <div>
                {phase === "quote" ? (
                  <div className="flex items-center gap-2 text-sm text-ink-500">
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> Checking availability…
                  </div>
                ) : quote ? (
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold text-ink-800">{quote.owned ? "Your copy" : "Total"}</span>
                    <span className="text-right">
                      {!quote.owned && priceReady && due < quote.listPrice && (
                        <span className="mr-2 text-xs text-ink-400 line-through">
                          {money(quote.listPrice, quote.currency)}
                        </span>
                      )}
                      <PricePulse value={quote.owned || quote.included || !priceReady ? -1 : due}>
                        <span className="font-editorial text-2xl font-semibold text-ink-900">
                          {quote.owned
                            ? "Purchased"
                            : quote.included
                              ? "Included"
                              : priceReady
                                ? money(due, quote.currency)
                                : "…"}
                        </span>
                      </PricePulse>
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-danger-600">{error ?? "Price unavailable."}</p>
                )}
              </div>

              {/* Every discount is a share of the same price above, one row each. */}
              {payable && priceReady && priceQuote && priceQuote.lines.discounts.some((d) => d.amountMinor > 0) && (
                <div className="space-y-1 text-xs text-ink-600">
                  <div className="flex items-center justify-between">
                    <span>Price</span>
                    <span>{money(fromMinorUnits(priceQuote.lines.listItemsMinor, priceQuote.lines.currency), quote?.currency ?? priceQuote.lines.currency)}</span>
                  </div>
                  {priceQuote.lines.discounts
                    .filter((d) => d.amountMinor > 0)
                    .map((d, i) => (
                      <div key={`${i}-${d.source}`} className="flex items-center justify-between text-success-700">
                        <span>
                          {d.label}
                          {d.percentOff > 0 ? ` (${d.percentOff}%)` : ""}
                        </span>
                        <span>−{money(fromMinorUnits(d.amountMinor, priceQuote.lines.currency), quote?.currency ?? priceQuote.lines.currency)}</span>
                      </div>
                    ))}
                </div>
              )}

              {quote?.included && quote.planName && (
                <p className="text-xs leading-relaxed text-success-700">
                  Included with your {quote.planName} plan.
                </p>
              )}
              {quote && !quote.included && quote.planName && !(priceReady && priceQuote) && (
                <p className="text-xs leading-relaxed text-success-700">
                  Your {quote.planName} member price is applied.
                </p>
              )}
              {quote && quote.discountPct > 0 && !(priceReady && priceQuote) && (
                <p className="text-xs leading-relaxed text-success-700">
                  Includes your {quote.discountPct}% printed-book owner discount.
                </p>
              )}

              {/* Nothing to discount when it's already owned or included in the
                  plan — a code box next to a €0 total is an invitation to waste
                  a single-use code. */}
              {payable && (
                <QuoteCouponField
                  applied={
                    priceQuote?.discount?.code
                      ? {
                          code: priceQuote.discount.code,
                          summary: priceQuote.discount.summary,
                          amountMinor: priceQuote.discount.amountMinor,
                          notes: priceQuote.discount.notes,
                        }
                      : null
                  }
                  rejection={codeMessage}
                  currency={quote?.currency ?? baseCurrency}
                  pending={pricing}
                  onApply={(code) => {
                    codeRef.current = code;
                    setCodeMessage(null);
                    setCodeVersion((v) => v + 1);
                  }}
                  onRemove={() => {
                    codeRef.current = "";
                    setCodeMessage(null);
                    setCodeVersion((v) => v + 1);
                  }}
                />
              )}
              {payable && priceQuote && (
                <p className="text-[11px] text-ink-400">Sales tax, if any, is added at payment.</p>
              )}

              {quote && quote.enabled && !quote.owned && !quote.included && (
                <OfferPreviewNote
                  itemType="ebook"
                  amount={due}
                  productId="ebook"
                  projectId={project.id}
                />
              )}

              {busy && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 rounded-2xl bg-brand-50 px-3.5 py-3 text-sm text-brand-700 ring-1 ring-inset ring-brand-100"
                >
                  <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" /> {status}
                </div>
              )}
              {error && quote && <p className="text-xs leading-relaxed text-danger-600">{error}</p>}

              {waiverNeeded && !quote?.owned && (
                <DigitalWaiverCheckbox
                  checked={waiverAccepted}
                  onChange={(v) => {
                    setWaiverAccepted(v);
                    if (v) setWaiverNudge(false);
                  }}
                  showRequired={waiverNudge}
                />
              )}

              {quote?.owned ? (
                <Button
                  className="w-full"
                  size="lg"
                  leftIcon={<Download className="size-4" />}
                  loading={downloading}
                  onClick={() => void downloadOwned()}
                >
                  Download your ebook
                </Button>
              ) : quote?.enabled ? (
                <Button
                  className="w-full"
                  size="lg"
                  loading={busy}
                  disabled={!priceReady || (waiverNeeded && !waiverAccepted && !busy)}
                  onClick={() => void buy()}
                >
                  {busy
                    ? "Preparing your ebook…"
                    : quote.included
                      ? "Add to Downloads"
                      : priceReady
                        ? legalT("checkout.legal.buyNowPrice", { price: money(due, quote.currency) })
                        : "Updating price…"}
                </Button>
              ) : (
                <Button className="w-full" size="lg" disabled>
                  Currently unavailable
                </Button>
              )}

              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-400">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
                {quote?.owned
                  ? "This ebook is already in your account."
                  : quote?.included
                    ? "No payment is needed."
                    : "Stripe securely handles payment. Your download unlocks right after purchase."}
              </p>
              {payable && <BindingOrderNote button={buyLabel} />}
            </CardBody>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
