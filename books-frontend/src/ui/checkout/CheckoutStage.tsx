"use client";

/**
 * The checkout "shop counter": one stage for both things a finished book can be
 * bought as — the printed copy and the digital edition.
 *
 * It owns what the two screens share: the editorial header, the format switch
 * (so the ebook is a first-class choice up front, not a link under the pay
 * button), and the page-turn between the two. The screens themselves keep
 * every rule about pricing, rendering and payment; they only report whether
 * they're mid-payment, so the stage can hold Back and the switch still while a
 * redirect to Stripe is under way.
 *
 * Motion is GSAP throughout and quiet by default: one entrance, one page turn,
 * a cover that leans toward the pointer. `prefers-reduced-motion` gets the
 * final state straight away.
 */
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/600-italic.css";
import "@fontsource/caveat/600.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, Lock, MailCheck, Sparkles } from "lucide-react";
import type { BookDesign, Project } from "../../core/types";
import { fetchEbookQuote, type EbookQuote } from "../../platform/payments";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useEbookCurrency } from "../hooks/useBuyerCurrency";
import { Button } from "../components/Button";
import type { DesignPage } from "../design/designInit";
import { useCheckoutT } from "../i18n/checkoutT";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { formatMoney } from "./CheckoutKit";
import { DrawnCheck } from "./CheckoutDecor";
import { EbookCheckout } from "./EbookDialog";
import { OrderCheckout } from "./OrderDialog";
import { AccountGate } from "./AccountGate";
import { useAuthStore } from "../../state/authStore";

export type CheckoutFormat = "print" | "ebook";

/**
 * Whether this visitor can buy the digital edition here, and if not, why —
 * so the choice is still shown, with what unlocks it, instead of vanishing.
 */
export type EbookAccess = "available" | "guest" | "unverified" | "off";

const FORMATS: CheckoutFormat[] = ["print", "ebook"];

export function CheckoutStage({
  project,
  pages,
  design,
  ebookAccess,
  onBack,
}: {
  project: Project;
  pages: DesignPage[];
  design: BookDesign;
  ebookAccess: EbookAccess;
  onBack: () => void;
}) {
  const scope = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // Ordering print needs a verified account (the server refuses anything else):
  // say so first, instead of an order form whose price never comes.
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const printAccess: "full" | "guest" | "unverified" =
    accessLevel === "guest" || accessLevel === "unverified" ? accessLevel : "full";
  // `format` answers the click at once (the switch moves); `shown` is what's on
  // the page, and changes halfway through the turn.
  const [format, setFormat] = useState<CheckoutFormat>("print");
  const [shown, setShown] = useState<CheckoutFormat>("print");
  const [busy, setBusy] = useState(false);
  const turning = useRef<gsap.core.Timeline | null>(null);
  const teaser = useEbookTeaser(project.id, ebookAccess === "available");
  const bundlePct = useAppConfigStore((s) => s.pricingSettings.ebook.printBundleDiscountPct);

  // A screen that was mid-payment and is swapped out (or left) is no longer busy.
  useEffect(() => setBusy(false), [shown]);

  const choose = useCallback(
    (next: CheckoutFormat) => {
      if (busy || next === format) return;
      if (next === "ebook" && ebookAccess !== "available") return;
      setFormat(next);
      const scroller = page.current?.closest<HTMLElement>("[data-checkout-scroller]");
      const el = page.current;
      turning.current?.kill();
      if (!el || prefersReducedMotion()) {
        scroller?.scrollTo({ top: 0 });
        setShown(next);
        return;
      }
      // Forward to the ebook turns the page left; back to print turns it right.
      const dir = FORMATS.indexOf(next) > FORMATS.indexOf(shown) ? 1 : -1;
      turning.current = gsap
        .timeline()
        .to(el, {
          rotationY: dir * -14,
          x: dir * -48,
          autoAlpha: 0,
          transformOrigin: dir > 0 ? "0% 50%" : "100% 50%",
          duration: 0.32,
          ease: "power2.in",
        })
        .add(() => {
          scroller?.scrollTo({ top: 0 });
          setShown(next);
        });
    },
    [busy, ebookAccess, format, shown],
  );

  // The new page swings in, then its sections settle one after another.
  const first = useRef(true);
  useGSAP(
    () => {
      const el = page.current;
      if (!el) return;
      const reveal = el.querySelectorAll("[data-reveal]");
      if (prefersReducedMotion()) {
        gsap.set([el, reveal], { clearProps: "all" });
        return;
      }
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      if (!first.current) {
        const dir = shown === "ebook" ? 1 : -1;
        tl.fromTo(
          el,
          { rotationY: dir * 12, x: dir * 56, autoAlpha: 0, transformOrigin: dir > 0 ? "100% 50%" : "0% 50%" },
          // Transforms are cleared at the end: a transformed ancestor would
          // re-anchor the screen's fixed pay bar and sticky summary to itself.
          { rotationY: 0, x: 0, autoAlpha: 1, duration: 0.6, clearProps: "transform,opacity,visibility" },
        );
      }
      tl.from(
        reveal,
        { y: 28, autoAlpha: 0, duration: 0.7, stagger: 0.08, clearProps: "transform,opacity,visibility" },
        first.current ? 0.15 : 0.12,
      );
      first.current = false;
    },
    { scope, dependencies: [shown] },
  );

  return (
    <div ref={scope} className="relative min-h-full overflow-x-clip bg-canvas">
      <StageBackdrop />
      <div className="relative">
        <StageHeader
          format={format}
          projectTitle={project.title}
          busy={busy}
          onBack={onBack}
          onChoose={choose}
          ebookAccess={ebookAccess}
          teaser={teaser}
          bundlePct={bundlePct}
        />
        <div style={{ perspective: 1600 }}>
          <div ref={page} className="will-change-transform">
            {shown === "ebook" ? (
              <EbookCheckout
                onBack={onBack}
                project={project}
                design={design}
                initialQuote={teaser}
                onBusyChange={setBusy}
              />
            ) : printAccess !== "full" ? (
              <AccountGate access={printAccess} />
            ) : (
              <OrderCheckout
                onBack={onBack}
                project={project}
                pages={pages}
                design={design}
                onBusyChange={setBusy}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The ebook's price for the switch, fetched once when the stage opens, so the
 * choice reads "€6.99" or "Yours" before it is made. The ebook screen is seeded
 * with it and refreshes it itself before anything is charged.
 */
function useEbookTeaser(projectId: string, enabled: boolean): EbookQuote | null {
  const currency = useEbookCurrency();
  const [quote, setQuote] = useState<EbookQuote | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchEbookQuote(projectId, currency)
      .then((q) => {
        if (!cancelled) setQuote(q);
      })
      .catch(() => {
        // The tile simply shows no price; the ebook screen reports errors itself.
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, currency, enabled]);
  return quote;
}

/* ------------------------------------------------------------------------- */
/* Header                                                                     */
/* ------------------------------------------------------------------------- */

/** Splits a headline around the book's title, which is set (and animated) on its own. */
const TITLE_MARK = "\u0000";

function StageHeader({
  format,
  projectTitle,
  busy,
  onBack,
  onChoose,
  ebookAccess,
  teaser,
  bundlePct,
}: {
  format: CheckoutFormat;
  projectTitle: string;
  busy: boolean;
  onBack: () => void;
  onChoose: (f: CheckoutFormat) => void;
  ebookAccess: EbookAccess;
  teaser: EbookQuote | null;
  bundlePct: number;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const t = useCheckoutT("stage");
  const bookTitle = projectTitle.trim() || t("untitled");
  const [lead = "", tail = ""] = t(format === "print" ? "headline.print" : "headline.ebook", {
    title: TITLE_MARK,
  }).split(TITLE_MARK);

  // The headline rises word by word, again on every switch.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const words = title.current?.querySelectorAll("[data-word]");
      if (!words?.length) return;
      gsap.from(words, { yPercent: 110, duration: 0.7, ease: "power4.out", stagger: 0.05 });
      gsap.from("[data-eyebrow]", { rotation: -12, scale: 0.6, autoAlpha: 0, duration: 0.8, ease: "back.out(2.2)" });
    },
    { scope: title, dependencies: [format], revertOnUpdate: true },
  );

  const showBundle = ebookAccess === "available" && bundlePct > 0 && !teaser?.owned && !teaser?.included;

  return (
    <header className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 lg:pt-8">
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="size-4" />}
          onClick={onBack}
          disabled={busy}
          className="-ml-2"
        >
          {t("backToBook")}
        </Button>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-xs font-medium text-ink-600 shadow-soft ring-1 ring-ink-100 backdrop-blur">
          <Lock className="size-3.5 text-brand-600" />
          {t("secure")}
        </span>
      </div>

      <div ref={title} className="mt-6 max-w-3xl lg:mt-8">
        <p
          data-eyebrow
          className="inline-block origin-left -rotate-2 font-hand text-2xl font-semibold leading-none text-brand-600 sm:text-[1.7rem]"
        >
          {t(format === "print" ? "eyebrow.print" : "eyebrow.ebook")}
        </p>
        <h1 className="mt-2 font-editorial text-[2.1rem] font-semibold leading-[1.08] tracking-tight text-ink-900 sm:text-5xl">
          {lead.trim() && (
            <>
              <Words text={lead.trim()} />{" "}
            </>
          )}
          <Words text={t("quotedTitle", { title: bookTitle })} className="italic text-brand-600" />
          {tail.trim() && (
            <>
              {" "}
              <Words text={tail.trim()} />
            </>
          )}
        </h1>
      </div>

      <FormatSwitch
        format={format}
        onChoose={onChoose}
        disabled={busy}
        ebookAccess={ebookAccess}
        teaser={teaser}
      />

      {showBundle && (
        <p className="mt-3 flex items-center gap-1.5 pl-1 font-hand text-xl leading-tight text-ink-500">
          <Sparkles className="size-4 text-accent-500" />
          {t("bundle", { pct: bundlePct })}
        </p>
      )}
    </header>
  );
}

/** Words that can rise individually without the line reflowing. */
function Words({ text, className }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((w, i) => (
        <span key={`${w}-${i}`}>
          {/* The mask is padded so italic overhangs and quote marks aren't clipped. */}
          <span className="-mx-[0.1em] -mb-[0.14em] inline-block overflow-hidden px-[0.1em] pb-[0.14em] align-bottom">
            <span data-word className={cn("inline-block", className)}>
              {w}
            </span>
          </span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------------- */
/* Format switch                                                              */
/* ------------------------------------------------------------------------- */

function FormatSwitch({
  format,
  onChoose,
  disabled,
  ebookAccess,
  teaser,
}: {
  format: CheckoutFormat;
  onChoose: (f: CheckoutFormat) => void;
  disabled: boolean;
  ebookAccess: EbookAccess;
  teaser: EbookQuote | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const t = useCheckoutT("stage");

  // The white "selected" card slides under whichever tile is chosen.
  const place = useCallback(
    (animate: boolean) => {
      const box = root.current;
      const target = box?.querySelector<HTMLElement>(`[data-format="${format}"]`);
      if (!box || !target || !pill.current) return;
      const props = {
        x: target.offsetLeft,
        y: target.offsetTop,
        width: target.offsetWidth,
        height: target.offsetHeight,
      };
      if (!animate || prefersReducedMotion()) gsap.set(pill.current, { ...props, autoAlpha: 1 });
      else gsap.to(pill.current, { ...props, autoAlpha: 1, duration: 0.55, ease: "expo.out" });
    },
    [format],
  );

  useLayoutEffect(() => {
    place(placed.current);
    placed.current = true;
    const box = root.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    return () => ro.disconnect();
  }, [place]);

  // The chosen tile's little picture gives a happy wobble.
  useGSAP(
    () => {
      if (prefersReducedMotion() || !placed.current) return;
      gsap.fromTo(
        `[data-format="${format}"] [data-art]`,
        { rotation: -10, scale: 0.86 },
        { rotation: 0, scale: 1, duration: 0.9, ease: "elastic.out(1, 0.4)" },
      );
    },
    { scope: root, dependencies: [format] },
  );

  if (ebookAccess === "off") return null;

  const ebookLocked = ebookAccess !== "available";
  const ebookChip = ebookLocked ? (
    <Chip tone="muted" icon={<MailCheck className="size-3" />}>
      {ebookAccess === "guest" ? t("unlockGuest") : t("unlockUnverified")}
    </Chip>
  ) : teaser?.owned ? (
    <Chip tone="success" icon={<Check className="size-3" strokeWidth={3} />}>
      {t("owned")}
    </Chip>
  ) : teaser?.included ? (
    <Chip tone="success">{t("included")}</Chip>
  ) : teaser && teaser.enabled && teaser.price > 0 ? (
    <Chip tone="brand">
      {teaser.price < teaser.listPrice && (
        <span className="mr-1 font-normal text-ink-400 line-through">{formatMoney(teaser.listPrice, teaser.currency)}</span>
      )}
      {formatMoney(teaser.price, teaser.currency)}
    </Chip>
  ) : (
    <Chip tone="muted">{t("instant")}</Chip>
  );

  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={t("switchLabel")}
      className="relative mt-7 grid max-w-3xl grid-cols-2 gap-2.5 rounded-3xl bg-paper-200/70 p-1.5 ring-1 ring-inset ring-paper-400 sm:gap-3"
    >
      <div
        ref={pill}
        aria-hidden
        className="invisible absolute left-0 top-0 rounded-3xl bg-white shadow-lifted ring-2 ring-brand-300"
      />
      <FormatTile
        value="print"
        active={format === "print"}
        disabled={disabled}
        onChoose={onChoose}
        art={<PrintArt />}
        title={t("printTitle")}
        chip={<Chip tone="accent">{t("printChip")}</Chip>}
      />
      <FormatTile
        value="ebook"
        active={format === "ebook"}
        disabled={disabled || ebookLocked}
        locked={ebookLocked}
        onChoose={onChoose}
        art={<EbookArt />}
        title={t("ebookTitle")}
        chip={ebookChip}
      />
    </div>
  );
}

function FormatTile({
  value,
  active,
  disabled,
  locked,
  onChoose,
  art,
  title,
  chip,
}: {
  value: CheckoutFormat;
  active: boolean;
  disabled: boolean;
  locked?: boolean;
  onChoose: (f: CheckoutFormat) => void;
  art: ReactNode;
  title: string;
  chip: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-format={value}
      disabled={disabled && !active}
      onClick={() => onChoose(value)}
      className={cn(
        "group relative z-10 flex min-w-0 flex-col gap-3 rounded-3xl p-3 text-left transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:flex-row sm:items-center sm:gap-4 sm:p-4",
        !active && !disabled && "hover:bg-white/55",
        locked && "cursor-not-allowed",
        disabled && !active && !locked && "cursor-wait",
      )}
    >
      <span
        data-art
        className={cn(
          "flex size-14 shrink-0 items-center justify-center rounded-2xl transition-colors duration-300 sm:size-16",
          active ? "bg-brand-50" : "bg-white/70",
          locked && "opacity-60 grayscale",
        )}
      >
        {art}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "font-display text-base font-semibold leading-tight transition-colors sm:text-lg",
              active ? "text-ink-900" : "text-ink-700",
            )}
          >
            {title}
          </span>
          {locked && <Lock className="size-3.5 text-ink-400" />}
        </span>
        <span className="mt-2 block">{chip}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          "absolute right-3 top-3 flex size-5 items-center justify-center rounded-full ring-2 transition-all duration-300 sm:static sm:size-6",
          active ? "bg-brand-500 ring-brand-500" : "bg-white ring-ink-200",
        )}
      >
        {active && <DrawnCheck className="size-3 text-white sm:size-3.5" />}
      </span>
    </button>
  );
}

function Chip({
  tone,
  icon,
  children,
}: {
  tone: "brand" | "accent" | "success" | "muted";
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold leading-5",
        tone === "brand" && "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100",
        tone === "accent" && "bg-accent-50 text-accent-800 ring-1 ring-inset ring-accent-100",
        tone === "success" && "bg-success-50 text-success-700 ring-1 ring-inset ring-success-100",
        tone === "muted" && "bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-100",
      )}
    >
      {icon}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/* ------------------------------------------------------------------------- */
/* Decoration                                                                 */
/* ------------------------------------------------------------------------- */

function StageBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] overflow-hidden">
      <div className="absolute -left-32 -top-40 size-[32rem] rounded-full bg-brand-200/35 blur-[110px]" />
      <div className="absolute -top-24 right-[-10rem] size-[30rem] rounded-full bg-accent-200/40 blur-[110px]" />
      <div className="absolute left-1/3 top-40 size-[22rem] rounded-full bg-magic-200/25 blur-[120px]" />
      <div className="bg-grid absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black_10%,transparent_80%)]" />
    </div>
  );
}

function PrintArt() {
  return (
    <svg viewBox="0 0 48 48" className="size-9 sm:size-10" aria-hidden>
      <rect x="9" y="8" width="26" height="33" rx="3.5" fill="var(--color-brand-500)" />
      <rect x="9" y="8" width="5" height="33" rx="2" fill="var(--color-brand-700)" />
      <rect x="35" y="11" width="3.5" height="27" rx="1.2" fill="var(--color-paper-400)" />
      <circle cx="25" cy="21" r="5" fill="var(--color-accent-300)" />
      <path d="M17 33c3-4 6-6 9-6s6 2 8 6" stroke="white" strokeWidth="2" fill="none" strokeLinecap="round" opacity=".85" />
    </svg>
  );
}

function EbookArt() {
  return (
    <svg viewBox="0 0 48 48" className="size-9 sm:size-10" aria-hidden>
      <rect x="10" y="5" width="28" height="38" rx="5" fill="var(--color-ink-800)" />
      <rect x="13" y="9" width="22" height="28" rx="2" fill="var(--color-brand-100)" />
      <circle cx="24" cy="18" r="4.5" fill="var(--color-accent-300)" />
      <path d="M15 32c3-4 6-6 9-6s6 2 9 6" stroke="var(--color-brand-500)" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="24" cy="40" r="1.3" fill="var(--color-ink-500)" />
    </svg>
  );
}
