"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import type { PublicPlan } from "../../../core/config/plans";
import type { PricingSettings, PublicProduct } from "../../../core/config/products";
import {
  publicMarketsFor,
  publicShippingMethodsFor,
  publicUnitPrice,
  simulatePublicOrder,
} from "../../../core/config/productMath";
import { normalizeVariantPolicy, simplifiedPrintVariant } from "../../../core/config/variants";
import { countryLabel } from "../../../core/analytics/markets";
import { bindingNoun } from "../../../core/fulfillment";
import type { ShippingMethod } from "../../../core/fulfillment/types";
import { GSAP_BREAKPOINTS, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { formatMoney, trimLabel } from "../format";
import { BracketSlider, type SliderBracket } from "./BracketSlider";
import { InlineChoice } from "./InlineChoice";
import { RollingPrice } from "./RollingPrice";
import { StoryBook } from "./StoryBook";

/** Fallback labels for shipping speeds a product hasn't renamed. */
const SHIPPING_LABEL: Record<ShippingMethod, string> = {
  Budget: "Budget",
  Standard: "Standard",
  StandardPlus: "Standard Plus",
  Express: "Express",
  Overnight: "Overnight",
};

const HARD_BINDINGS = new Set(["casewrap", "linen-wrap"]);

/**
 * The print-price calculator, written as a sentence:
 *
 *   "I'd like a *hardcover*, *8.5 × 8.5″*, with *32 pages* — *1 copy*, sent to *Germany*."
 *
 * with the answer printed underneath and the book itself drawn beside it,
 * growing as pages are added. Only choices that change the price are offered:
 * size, binding, length, copies and destination (plus delivery speed and
 * currency in the small print). Cover finish, cloth colour and foil are free
 * choices made at checkout, so asking for them here would only slow the answer.
 *
 * Every figure comes from {@link simulatePublicOrder} over the public catalog —
 * the same tables checkout charges from — so the sentence is a quote, not an
 * estimate; only shipping is labelled as the measured rate it is. The initial
 * render is a complete, real quote, so the server HTML carries a price.
 */
export function PrintSentence({
  products,
  settings,
  plans,
  currency: initialCurrency,
  planId,
}: {
  products: PublicProduct[];
  settings: PricingSettings;
  plans: PublicPlan[];
  /** Currency the page was rendered in (from `?currency=`). */
  currency: string;
  /** A returning member's own plan (from `?plan=`), to quote their real price. */
  planId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);

  const [sku, setSku] = useState(() => defaultSku(products));
  const product = useMemo(() => products.find((p) => p.sku === sku) ?? products[0], [products, sku]);
  const [currency, setCurrency] = useState(initialCurrency);
  const [country, setCountry] = useState(() =>
    product ? preferredCountry(publicMarketsFor(product), initialCurrency, []) : "",
  );
  const [copies, setCopies] = useState(1);
  const [pages, setPages] = useState(() => (product ? defaultPages(product) : 24));
  // Chosen up front (not in an effect) so the server-rendered quote already
  // includes delivery rather than "plus delivery".
  const [method, setMethod] = useState<ShippingMethod | "">(() =>
    product ? (publicShippingMethodsFor(product, country)[0] ?? "") : "",
  );

  const currencies = useMemo(
    () => (product?.supportedCurrencies?.length ? product.supportedCurrencies : settings.currencies),
    [product, settings.currencies],
  );
  const countries = useMemo(() => (product ? publicMarketsFor(product) : []), [product]);
  const methods = useMemo(
    () => (product ? publicShippingMethodsFor(product, country) : []),
    [product, country],
  );
  // The format's own default print spec. Finish, cloth and foil don't move the
  // price, so the quote simply uses what the format ships with.
  const variant = useMemo(
    () =>
      product
        ? (simplifiedPrintVariant(
            normalizeVariantPolicy(product.variants, product.defaultVariant),
            product.defaultVariant,
          ) ?? null)
        : null,
    [product],
  );

  // Each selection is bounded by the product; re-anchor rather than reset, so
  // switching binding keeps the length and destination whenever it still can.
  useEffect(() => {
    if (!currencies.includes(currency)) setCurrency(currencies[0] ?? "USD");
  }, [currencies, currency]);
  useEffect(() => {
    if (countries.length > 0 && !countries.includes(country)) {
      setCountry(preferredCountry(countries, currency, browserRegions()));
    }
  }, [countries, country, currency]);
  // After hydration, guess the reader's own country from their browser
  // languages ("de-AT" → Austria), so the first quote already includes the
  // delivery they would actually pay. The server can't know it, and guessing
  // there would make the HTML differ per visitor.
  useEffect(() => {
    const guess = preferredCountry(countries, currency, browserRegions());
    if (guess) setCountry(guess);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (methods.length > 0 && !methods.includes(method as ShippingMethod)) setMethod(methods[0]);
  }, [methods, method]);
  useEffect(() => {
    if (!product) return;
    setPages((current) => snapPages(product, current));
  }, [product]);

  const maxCopies = product?.conditions.copies.max ?? 100;
  const copyChoices = useMemo(() => copyOptions(maxCopies), [maxCopies]);

  const scenario = {
    currency,
    pages,
    copies,
    variant: variant ?? undefined,
    destinationCountry: country || undefined,
    shippingMethod: (method as ShippingMethod) || undefined,
  };
  const quote = product && variant ? simulatePublicOrder(product, settings, { ...scenario, variant, planId }) : null;

  // The best member price for this exact order, when the reader isn't one already.
  const memberOffer = useMemo(() => {
    if (!product || !variant || planId) return null;
    return (
      plans
        .filter((p) => !p.isFree && p.status === "active" && (product.planPrintDiscountPct[p.id] ?? 0) > 0)
        .map((p) => ({
          plan: p,
          pct: product.planPrintDiscountPct[p.id] ?? 0,
          quote: simulatePublicOrder(product, settings, { ...scenario, variant, planId: p.id }),
        }))
        .sort((a, b) => b.pct - a.pct)[0] ?? null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, variant, plans, settings, currency, pages, copies, country, method, planId]);

  const brackets = useMemo<SliderBracket[]>(() => {
    if (!product || !variant) return [];
    const { min, max } = product.conditions.pages;
    const tiers = (product.priceTiers ?? [])
      .filter((t) => t.maxPages >= min && t.minPages <= max)
      .sort((a, b) => a.minPages - b.minPages)
      .map((t) => ({ minPages: Math.max(min, t.minPages), maxPages: Math.min(max, t.maxPages) }));
    const ranges = tiers.length > 0 ? tiers : [{ minPages: min, maxPages: max }];
    return ranges.map((r) => ({
      ...r,
      price: publicUnitPrice(product, settings, { currency, pages: r.minPages, variant }),
    }));
  }, [product, variant, settings, currency]);
  const bracketIndex = Math.max(
    0,
    brackets.findIndex((b) => pages >= b.minPages && pages <= b.maxPages),
  );

  const maxPagesOverall = useMemo(() => Math.max(...products.map((p) => p.conditions.pages.max)), [products]);

  // ---- Options ---------------------------------------------------------------

  const trims = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of products) {
      const key = trimKey(p.spec.pageTrim);
      if (!seen.has(key)) {
        const shape = p.spec.orientation ? `${p.spec.orientation} ` : "";
        seen.set(key, `${shape}${trimLabel(p.spec.pageTrim)}`);
      }
    }
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [products]);
  const currentTrim = product ? trimKey(product.spec.pageTrim) : "";
  const bindingsForTrim = products.filter((p) => trimKey(p.spec.pageTrim) === currentTrim);
  const bindingOptions = bindingsForTrim.map((p) => ({ value: p.sku, label: bindingNoun(p.spec.binding) }));

  const chooseTrim = (key: string) => {
    const matching = products.filter((p) => trimKey(p.spec.pageTrim) === key);
    const same = matching.find((p) => p.spec.binding === product?.spec.binding);
    const target = same ?? matching[0];
    if (target) setSku(target.sku);
  };

  /** Re-price the server-rendered tables too: the page reads `?currency=`. */
  const chooseCurrency = (next: string) => {
    setCurrency(next);
    const query = new URLSearchParams();
    if (next !== settings.baseCurrency) query.set("currency", next);
    if (planId) query.set("plan", planId);
    const qs = query.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  };

  // ---- Motion ------------------------------------------------------------------

  // Twinkling stars and the panel's entrance.
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const mm = gsap.matchMedia();
      mm.add(`${GSAP_BREAKPOINTS.desktop}, ${GSAP_BREAKPOINTS.mobile}`, () => {
        el.querySelectorAll<SVGElement>("[data-star]").forEach((star) => {
          gsap.to(star, {
            opacity: gsap.utils.random(0.15, 0.5),
            duration: gsap.utils.random(1.4, 3.2),
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            delay: gsap.utils.random(0, 2),
          });
        });
        const tl = gsap.timeline({
          scrollTrigger: { trigger: el, start: "top 78%", once: true },
          defaults: { ease: "power3.out" },
        });
        tl.from(el.querySelectorAll("[data-sentence-part]"), {
          autoAlpha: 0,
          y: 22,
          duration: 0.7,
          stagger: 0.08,
        })
          .from(el.querySelector("[data-book-stage]"), { autoAlpha: 0, y: 40, rotate: 4, duration: 1 }, 0.15)
          .from(el.querySelectorAll("[data-answer]"), { autoAlpha: 0, y: 18, duration: 0.6, stagger: 0.08 }, 0.45);
      });
    },
    { scope: root },
  );

  // The hint under the slider changes wording as the reader moves; ease it in.
  const hint = product ? bracketHint(pages, brackets, bracketIndex, product.conditions.pages.max, currency) : "";
  const hintRef = useRef<HTMLParagraphElement>(null);
  useGSAP(
    () => {
      if (!hintRef.current || prefersReducedMotion()) return;
      gsap.fromTo(hintRef.current, { autoAlpha: 0.2, x: -6 }, { autoAlpha: 1, x: 0, duration: 0.4, ease: "power2.out" });
    },
    { dependencies: [bracketIndex, hint.startsWith("Up to")] },
  );

  if (!product || !quote) {
    return (
      <p className="rounded-3xl border border-ink-200 bg-white p-8 text-center text-ink-600">
        Our print catalog is being updated. Please check back shortly.
      </p>
    );
  }

  const binding = bindingNoun(product.spec.binding);
  const total = quote.total ?? quote.items;
  const shippingLabel = (m: ShippingMethod) =>
    product.shipping.methods.find((x) => x.method === m)?.label || SHIPPING_LABEL[m] || m;
  const aspect = product.spec.pageTrim.width / Math.max(0.01, product.spec.pageTrim.height);

  return (
    <div
      ref={root}
      className="relative isolate overflow-hidden rounded-[2rem] bg-[radial-gradient(120%_90%_at_80%_0%,#3b2a7a_0%,#1d2050_45%,#14163a_100%)] px-6 py-12 text-white shadow-lifted sm:px-10 sm:py-14 lg:px-14 lg:py-16"
    >
      <StarField />
      {/* Warm lamplight behind the book */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 top-1/3 -z-10 size-[30rem] rounded-full bg-accent-400/20 blur-3xl lg:right-[8%]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-[1.5rem] ring-1 ring-white/10 sm:inset-4" />

      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-10">
        {/* The sentence + slider */}
        <div className="order-2 lg:order-1">
          <p data-sentence-part className="font-hand text-2xl text-accent-200">
            Tell us about your book…
          </p>
          <p
            data-sentence-part
            className="font-editorial mt-3 text-[clamp(1.6rem,2.2vw+0.9rem,2.6rem)] leading-[1.45] text-white/90"
          >
            I’d like {article(binding)}{" "}
            <InlineChoice label="Binding" value={product.sku} options={bindingOptions} onChange={setSku} />
            {trims.length > 1 ? (
              <>
                , <InlineChoice label="Size" value={currentTrim} options={trims} onChange={chooseTrim} />
              </>
            ) : null}
            , with{" "}
            <a
              href="#pages-slider"
              className="inline-choice"
              onClick={(e) => {
                e.preventDefault();
                root.current?.querySelector<HTMLInputElement>("#pages-slider input")?.focus();
              }}
            >
              {pages} pages
            </a>{" "}
            —{" "}
            <InlineChoice
              label="Copies"
              value={copies}
              options={copyChoices.map((n) => ({ value: n, label: n === 1 ? "1 copy" : `${n} copies` }))}
              onChange={setCopies}
            />
            {countries.length > 0 ? (
              <>
                , sent to{" "}
                <InlineChoice
                  label="Deliver to"
                  value={country}
                  options={countries.map((c) => ({ value: c, label: countryLabel(c) }))}
                  onChange={setCountry}
                />
              </>
            ) : null}
            .
          </p>

          <div id="pages-slider" data-sentence-part className="mt-10">
            <div className="flex items-baseline justify-between gap-4">
              <p className="font-hand text-2xl text-accent-200">Turn the pages</p>
              <p className="text-xs text-white/50">price per copy</p>
            </div>
            <BracketSlider
              className="mt-1"
              min={product.conditions.pages.min}
              max={product.conditions.pages.max}
              step={product.conditions.pages.step}
              value={pages}
              onChange={setPages}
              brackets={brackets}
              currency={currency}
            />
            <p ref={hintRef} className="mt-4 min-h-[1.5em] text-[15px] leading-relaxed text-white/75">
              {hint}
            </p>
          </div>

          <p data-sentence-part className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-white/60">
            {methods.length > 0 && (
              <span>
                Delivery speed:{" "}
                <InlineChoice
                  label="Delivery speed"
                  value={(method || methods[0]) as ShippingMethod}
                  options={methods.map((m) => ({ value: m, label: shippingLabel(m) }))}
                  onChange={(m) => setMethod(m)}
                />
              </span>
            )}
            {currencies.length > 1 && (
              <span>
                Prices in{" "}
                <InlineChoice
                  label="Currency"
                  value={currency}
                  options={currencies.map((c) => ({ value: c, label: c }))}
                  onChange={chooseCurrency}
                />
              </span>
            )}
          </p>

          {/* On a phone the answer sits above the sentence; the call to action
              waits until the reader has finished it. */}
          <div className="mt-10 lg:hidden">
            <StartCta />
          </div>
        </div>

        {/* The book + the answer */}
        <div className="order-1 flex flex-col items-center text-center lg:order-2">
          <div data-book-stage className="w-full">
            <StoryBook
              className="h-[300px] sm:h-[340px]"
              pages={pages}
              maxPages={maxPagesOverall}
              hard={HARD_BINDINGS.has(product.spec.binding)}
              aspect={aspect}
              copies={copies}
              bracket={bracketIndex}
            />
          </div>

          <div className="mt-12 w-full max-w-sm">
            <p data-answer className="font-hand text-2xl text-accent-200">
              That’s
            </p>
            <p data-answer className="font-editorial text-[clamp(3rem,4vw+1.5rem,4.5rem)] font-semibold leading-none tracking-tight">
              <RollingPrice value={total} currency={currency} aria-live="off" />
            </p>
            <p data-answer className="mt-3 text-sm leading-relaxed text-white/65">
              {quote.copies} × {formatMoney(quote.unitPrice, currency)}
              {quote.shipping == null
                ? quote.shippingNote === "unavailable"
                  ? " · delivery not available to this address"
                  : " · plus delivery, quoted at checkout"
                : quote.shipping === 0
                  ? " · free delivery"
                  : ` + ${formatMoney(quote.shipping, currency)} delivery${country ? ` to ${countryLabel(country)}` : ""}`}
              <br />
              {quote.taxBehavior === "inclusive" ? "Includes VAT where it applies." : "Sales tax, where it applies, is added at checkout."}
            </p>
            {/* One calm sentence for screen readers instead of every rolling frame */}
            <p className="sr-only" aria-live="polite">
              {`Total ${formatMoney(total, currency)} for ${quote.copies} ${quote.copies === 1 ? "copy" : "copies"} of a ${pages}-page ${binding}.`}
            </p>

            {quote.discountPct > 0 ? (
              <p data-answer className="font-hand mt-4 text-xl text-success-300">
                Your {quote.discountPct}% member discount is already in.
              </p>
            ) : memberOffer ? (
              <p data-answer className="font-hand mt-4 rotate-[-1.5deg] text-xl leading-snug text-accent-200">
                or{" "}
                <span className="font-sans text-base font-semibold not-italic text-white">
                  {formatMoney(memberOffer.quote.total ?? memberOffer.quote.items, currency)}
                </span>{" "}
                with{" "}
                <a href="#memberships" className="underline decoration-brand-400 decoration-wavy underline-offset-4 hover:text-white">
                  {memberOffer.plan.name}
                </a>{" "}
                ({memberOffer.pct}% off)
              </p>
            ) : null}

            <div data-answer className="hidden lg:block">
              <StartCta />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StartCta() {
  return (
    <>
      <Link
        href="/studio"
        className="group mt-7 inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-500 px-6 py-3.5 text-[15px] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(249,106,77,0.8)] transition-colors hover:bg-brand-400"
      >
        Start writing this book
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
      </Link>
      <p className="mt-3 text-center text-xs text-white/50">Free to create. You only pay when you order a print.</p>
    </>
  );
}

/** A few dozen fixed stars; twinkled by the parent's GSAP context. */
function StarField() {
  const stars = useMemo(() => {
    // Deterministic, so server and client draw the same sky.
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    return Array.from({ length: 46 }, () => ({ x: rand() * 100, y: rand() * 100, r: 0.6 + rand() * 1.3, o: 0.35 + rand() * 0.55 }));
  }, []);
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 -z-10 h-full w-full" preserveAspectRatio="none">
      {stars.map((s, i) => (
        <circle
          key={i}
          data-star
          cx={`${s.x}%`}
          cy={`${s.y}%`}
          r={s.r}
          fill={i % 7 === 0 ? "#ffe08a" : "#ffffff"}
          opacity={s.o}
        />
      ))}
    </svg>
  );
}

/** What the slider means right now, in words. */
function bracketHint(
  pages: number,
  brackets: SliderBracket[],
  index: number,
  maxPages: number,
  currency: string,
): string {
  const current = brackets[index];
  const next = brackets[index + 1];
  if (!current) return "";
  if (pages < current.maxPages) {
    const extra = current.maxPages - pages;
    return `Up to ${current.maxPages} pages costs the same — ${extra} more ${extra === 1 ? "page" : "pages"} at no extra cost.`;
  }
  if (next) {
    const diff = next.price - current.price;
    return diff > 0
      ? `The next bracket starts at ${next.minPages} pages (+\u2060${formatMoney(diff, currency)}\u00a0per copy).`
      : `The next bracket starts at ${next.minPages} pages.`;
  }
  return pages >= maxPages ? "That’s the longest book this format can print." : "";
}

/** Home country for a currency, used when the browser gives no better hint. */
const CURRENCY_HOME: Record<string, string> = { EUR: "DE", GBP: "GB", USD: "US", CAD: "CA", AUD: "AU", CHF: "CH" };

/** The destination to quote first: the browser's region, else the currency's home, else the first market. */
function preferredCountry(countries: string[], currency: string, regions: string[]): string {
  for (const region of regions) if (countries.includes(region)) return region;
  const home = CURRENCY_HOME[currency];
  if (home && countries.includes(home)) return home;
  return countries[0] ?? "";
}

function browserRegions(): string[] {
  if (typeof navigator === "undefined") return [];
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  return tags
    .map((tag) => tag.split("-")[1]?.toUpperCase())
    .filter((region): region is string => Boolean(region && /^[A-Z]{2}$/.test(region)));
}

/** Start on the hardcover where there is one: it's the book most people picture. */
function defaultSku(products: PublicProduct[]): string {
  return (products.find((p) => p.spec.binding === "casewrap") ?? products[0])?.sku ?? "";
}

/** A typical picture book (32 pages) if the format allows it, else its shortest. */
function defaultPages(product: PublicProduct): number {
  return snapPages(product, 32);
}

function snapPages(product: PublicProduct, value: number): number {
  const { min, max, step } = product.conditions.pages;
  const clamped = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((clamped - min) / Math.max(1, step)) * Math.max(1, step);
  return Math.min(max, Math.max(min, snapped));
}

/**
 * Copy counts to offer: a short ladder, because shipping rates are fitted over
 * ordinary quantities and a pallet-sized order would be an unverified quote.
 */
function copyOptions(max: number): number[] {
  return [1, 2, 3, 4, 5, 10, 15, 20, 25].filter((n) => n <= max);
}

function trimKey(trim: { width: number; height: number; unit?: string }): string {
  return `${trim.width}x${trim.height}${trim.unit ?? "in"}`;
}

function article(noun: string): string {
  return /^[aeiou]/i.test(noun) ? "an" : "a";
}

