"use client";

import "@fontsource/fraunces/600.css";
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Check, Lock, X } from "lucide-react";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useConsentStore } from "../../state/consentStore";
import {
  COOKIE_CATEGORIES,
  OPTIONAL_COOKIE_CATEGORIES,
  type CookieCategory,
  type CookieConfig,
} from "../../core/config/cookieConfig";

/**
 * First-party cookie consent banner — "a bookmark for privacy".
 *
 * The banner is a page of cream paper resting on a little stack of pages, with
 * a brand-colored silk bookmark ribbon tucked over its top edge. The ribbon
 * carries an embossed cookie medallion that takes a bite (crumbs and all) once
 * the page has settled. All choreography is GSAP; with
 * `prefers-reduced-motion: reduce` everything renders in its final state.
 *
 * Compliance notes (unchanged from the previous banner, keep them true):
 *  - Accept all and Reject are always the SAME size and both one click — only
 *    color/weight differ. Differing button *size* between accept/reject is a
 *    named "Hindering" pattern in EDPB guidance, so it's never varied here.
 *  - The decision is persisted the moment a button is pressed (the store
 *    closes immediately); the exit animation only plays afterwards, so it can
 *    never delay or block the choice.
 *  - Customize opens per-category "chapters"; necessary is shown locked-on.
 *  - Copy + labels come from the admin cookie config.
 */

type Exit = "accept" | "other";

const CHAPTER_NUMERALS = ["I", "II", "III", "IV", "V"];

export function CookieBanner({
  config,
  privacyUrl,
  cookiePolicyUrl,
}: {
  config: CookieConfig;
  privacyUrl?: string;
  cookiePolicyUrl?: string;
}) {
  const open = useConsentStore((s) => s.open);
  const decided = useConsentStore((s) => s.decided);
  const acceptAll = useConsentStore((s) => s.acceptAll);
  const rejectAll = useConsentStore((s) => s.rejectAll);
  const decide = useConsentStore((s) => s.decide);
  const close = useConsentStore((s) => s.close);
  const storedAnalytics = useConsentStore((s) => s.analytics);
  const storedMarketing = useConsentStore((s) => s.marketing);

  // Stay mounted while the exit animation plays after the store has closed.
  const [present, setPresent] = useState(open);
  const [customizing, setCustomizing] = useState(false);
  const [choice, setChoice] = useState({ analytics: storedAnalytics, marketing: storedMarketing });
  const exitKind = useRef<Exit>("other");
  // The uninvited prompt sits UNDER dialogs, the header and its menu (all z-50),
  // so it never covers their buttons. Opened on purpose ("Cookie settings",
  // which can live inside one of those), it goes on top.
  const [onTop, setOnTop] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const enterTl = useRef<gsap.core.Timeline | null>(null);
  const sway = useRef<gsap.core.Tween | null>(null);

  const uid = useId().replace(/:/g, "");
  const titleId = `cb-title-${uid}`;
  const bodyId = `cb-body-${uid}`;

  // (Re)opening: show the page and re-sync the toggles with what's stored, so
  // "Cookie settings" from the footer reflects the visitor's current choice.
  useEffect(() => {
    if (!open) return;
    setPresent(true);
    setOnTop(decided);
    setCustomizing(false);
    setChoice({ analytics: storedAnalytics, marketing: storedMarketing });
    exitKind.current = "other";
    // Only on open transitions — not when the stored values change mid-session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Escape dismisses only when a decision already exists (same rule as Close).
  useEffect(() => {
    if (!open || !decided) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, decided, close]);

  // ---- Enter / exit choreography ------------------------------------------
  useGSAP(
    () => {
      if (!present || !root.current) return;
      const q = gsap.utils.selector(root);
      const reduce = prefersReducedMotion();

      if (open) {
        // Reopened from the footer by the visitor: take focus so keyboard users
        // land in the dialog. On a first visit we never steal focus.
        if (decided) card.current?.focus({ preventScroll: true });
        if (reduce) {
          gsap.set(q(".cb-bite"), { attr: { r: (_: number, el: Element) => Number(el.getAttribute("data-r")) } });
          return;
        }

        sway.current?.kill();
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        enterTl.current = tl;
        tl.fromTo(
          card.current,
          { y: 48, rotateX: 14, autoAlpha: 0, transformPerspective: 900, transformOrigin: "50% 100%" },
          { y: 0, rotateX: 0, autoAlpha: 1, duration: 0.8 },
        )
          .fromTo(
            q(".cb-page"),
            { y: 0, autoAlpha: 0 },
            { y: (i: number) => (i + 1) * 5, autoAlpha: 1, duration: 0.55, stagger: 0.08 },
            "-=0.45",
          )
          .fromTo(
            q(".cb-ribbon-band"),
            { scaleY: 0 },
            { scaleY: 1, transformOrigin: "50% 0%", duration: 1, ease: "elastic.out(1, 0.55)" },
            "-=0.55",
          )
          .fromTo(
            q(".cb-medal"),
            { scale: 0, rotate: -140 },
            { scale: 1, rotate: 0, duration: 0.7, ease: "back.out(2.2)" },
            "-=0.7",
          )
          .fromTo(
            q(".cb-word"),
            { yPercent: 115, rotate: 4 },
            { yPercent: 0, rotate: 0, duration: 0.65, stagger: 0.06 },
            "-=0.75",
          )
          .fromTo(
            q(".cb-ink"),
            { strokeDashoffset: 1 },
            { strokeDashoffset: 0, duration: 0.6, ease: "power2.inOut" },
            "-=0.25",
          )
          .fromTo(q(".cb-body"), { y: 10, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5 }, "-=0.7")
          .fromTo(
            q(".cb-divider"),
            { scaleY: 0 },
            { scaleY: 1, transformOrigin: "50% 50%", duration: 0.6 },
            "<",
          )
          .fromTo(
            q(".cb-action"),
            { y: 14, autoAlpha: 0 },
            { y: 0, autoAlpha: 1, duration: 0.5, stagger: 0.07 },
            "<0.05",
          )
          // The chomp: the bite opens in two quick snaps, crumbs tumble off.
          .to(q(".cb-bite"), {
            attr: { r: (_: number, el: Element) => Number(el.getAttribute("data-r")) },
            duration: 0.16,
            ease: "back.out(3)",
            stagger: 0.09,
          })
          .fromTo(
            q(".cb-medal-face"),
            { rotate: 0 },
            { rotate: 8, duration: 0.08, yoyo: true, repeat: 3, ease: "sine.inOut" },
            "<",
          )
          .fromTo(
            q(".cb-crumb-drop"),
            { x: 0, y: 0, autoAlpha: 1, rotate: 0 },
            {
              x: (i: number) => [6, 14, 2][i] ?? 8,
              y: (i: number) => [46, 38, 56][i] ?? 44,
              rotate: (i: number) => [140, -90, 220][i] ?? 90,
              autoAlpha: 0,
              duration: 0.9,
              ease: "power2.in",
              stagger: 0.06,
            },
            "<0.05",
          )
          .fromTo(
            q(".cb-sheen"),
            { left: "-50%" },
            { left: "130%", duration: 1, ease: "power2.inOut" },
            "<0.1",
          )
          // Once the page has settled, a soft halo breathes out of Accept twice.
          .fromTo(
            q(".cb-halo"),
            { scale: 1, autoAlpha: 0.55 },
            { scale: 1.18, autoAlpha: 0, duration: 1.1, ease: "power2.out", stagger: 0.35 },
            "-=0.4",
          )
          .add(() => {
            // A slow, barely-there sway — silk hanging from a page.
            sway.current = gsap.to(q(".cb-ribbon"), {
              rotate: 1.4,
              transformOrigin: "50% 0%",
              duration: 3.2,
              ease: "sine.inOut",
              yoyo: true,
              repeat: -1,
            });
          });
        return;
      }

      // Closed by the store (decision saved) → play the exit, then unmount.
      enterTl.current?.kill();
      sway.current?.kill();
      if (reduce) {
        setPresent(false);
        return;
      }
      const tl = gsap.timeline({ onComplete: () => setPresent(false) });
      gsap.set(card.current, { pointerEvents: "none" });
      if (exitKind.current === "accept") {
        tl.fromTo(
          q(".cb-crumb-burst"),
          { x: 0, y: 0, scale: 1, autoAlpha: 1 },
          {
            x: (i: number, _: Element, all: Element[]) => Math.cos((i / all.length) * Math.PI * 2) * gsap.utils.random(34, 58),
            y: (i: number, _: Element, all: Element[]) => Math.sin((i / all.length) * Math.PI * 2) * gsap.utils.random(34, 58),
            rotate: () => gsap.utils.random(-200, 200),
            scale: 0.4,
            autoAlpha: 0,
            duration: 0.7,
            ease: "power3.out",
          },
        ).to(q(".cb-medal"), { scale: 1.25, duration: 0.18, ease: "power2.out" }, 0);
      }
      tl.to(q(".cb-medal"), { scale: 0, rotate: 120, duration: 0.32, ease: "back.in(2)" }, exitKind.current === "accept" ? 0.18 : 0)
        .to(q(".cb-ribbon-band"), { scaleY: 0, transformOrigin: "50% 0%", duration: 0.38, ease: "power3.in" }, "<0.08")
        .to(q(".cb-page"), { y: 0, autoAlpha: 0, duration: 0.25, stagger: -0.05 }, "<")
        .to(card.current, { y: 36, rotateX: -10, autoAlpha: 0, duration: 0.42, ease: "power2.in" }, "-=0.2");
    },
    { dependencies: [open, present], scope: root },
  );

  // Customize: the page unfolds into "chapters", dealt in like index cards.
  useGSAP(
    () => {
      if (!customizing || prefersReducedMotion()) return;
      const q = gsap.utils.selector(root);
      gsap
        .timeline({ defaults: { ease: "power3.out" } })
        .fromTo(q(".cb-panel"), { height: 0, autoAlpha: 0 }, { height: "auto", autoAlpha: 1, duration: 0.55 })
        .fromTo(
          q(".cb-chapter"),
          { y: 22, rotate: (i: number) => [-4, 3, -2][i] ?? 0, autoAlpha: 0 },
          { y: 0, rotate: 0, autoAlpha: 1, duration: 0.6, stagger: 0.08, ease: "back.out(1.6)" },
          "-=0.35",
        );
    },
    { dependencies: [customizing], scope: root },
  );

  if (!present) return null;

  const policyUrl = cookiePolicyUrl || privacyUrl;
  const labels = config.buttonLabels;
  const words = config.title.trim().split(/\s+/);

  const onAccept = () => {
    exitKind.current = "accept";
    acceptAll();
  };
  const onReject = () => {
    exitKind.current = "other";
    rejectAll();
  };
  const onSave = () => {
    exitKind.current = choice.analytics || choice.marketing ? "accept" : "other";
    decide(choice);
  };

  return (
    <div
      ref={root}
      className={cn(
        // Named so a page turn (`lib/pageTransition.ts`) leaves it in place
        // instead of cross-fading it with itself.
        "pointer-events-none fixed inset-x-0 bottom-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-8 sm:px-6 sm:pb-8 [view-transition-name:cookie-banner]",
        onTop ? "z-[100]" : "z-[45]",
      )}
    >
      <section
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className="cb-card pointer-events-auto relative mx-auto max-w-[58rem] rounded-3xl outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
      >
        {/* The little stack of pages underneath. */}
        <span aria-hidden className="cb-page cb-page-1 absolute inset-x-3 top-0 bottom-0 -z-10 rounded-3xl" />
        <span aria-hidden className="cb-page cb-page-2 absolute inset-x-6 top-0 bottom-0 -z-20 rounded-3xl" />

        <div className="cb-paper relative max-h-[calc(100dvh-3.5rem)] overflow-y-auto overflow-x-hidden overscroll-contain rounded-3xl">
          {/* Printer's margin rule + soft corner light. */}
          <span aria-hidden className="cb-margin pointer-events-none absolute inset-y-0 left-[5.75rem] hidden w-px sm:block" />
          <span aria-hidden className="cb-glow pointer-events-none absolute -right-24 -top-24 size-64 rounded-full" />

          {decided && open && (
            <button
              type="button"
              onClick={close}
              aria-label={labels.close}
              title={labels.close}
              className="absolute right-3 top-3 z-10 inline-flex size-8 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
            >
              <X className="size-4" />
            </button>
          )}

          <div className="relative grid gap-3 p-4 sm:gap-5 sm:py-6 sm:pl-[7.75rem] sm:pr-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-8">
            {/* Copy */}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="font-editorial text-lg font-semibold leading-[1.15] tracking-[-0.01em] text-ink-900 sm:text-[1.85rem]"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' } as CSSProperties}
              >
                {words.map((w, i) => {
                  const last = i === words.length - 1;
                  return (
                    <Fragment key={i}>
                      <span className="relative inline-block">
                        <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
                          <span className="cb-word inline-block will-change-transform">{w}</span>
                        </span>
                        {last && (
                          // Hand-inked flourish under the last word.
                          <svg
                            aria-hidden
                            viewBox="0 0 120 10"
                            preserveAspectRatio="none"
                            className="pointer-events-none absolute -bottom-0.5 -left-[0.06em] h-2.5 w-[calc(100%+0.12em)] overflow-visible"
                          >
                            <path
                              className="cb-ink"
                              d="M2 6.5 C 22 3, 44 8.6, 66 5.4 S 104 3.4, 118 5.8"
                              pathLength={1}
                              fill="none"
                              stroke="var(--color-brand-500)"
                              strokeWidth={2.4}
                              strokeLinecap="round"
                              strokeDasharray={1}
                              strokeDashoffset={0}
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        )}
                      </span>
                      {!last && " "}
                    </Fragment>
                  );
                })}
              </h2>
              <p id={bodyId} className="cb-body mt-1 max-w-[34rem] text-[0.8125rem] leading-snug sm:mt-2.5 sm:text-[0.9rem] sm:leading-relaxed text-ink-600">
                {config.body}{" "}
                {policyUrl && (
                  <a
                    href={policyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="whitespace-nowrap font-medium text-brand-600 underline decoration-brand-300 decoration-[1.5px] underline-offset-[5px] transition-colors hover:text-brand-700 hover:decoration-brand-600"
                  >
                    {labels.learnMore}
                  </a>
                )}
              </p>
            </div>

            {/* Actions */}
            <div className="relative flex min-w-0 items-stretch md:pl-8">
              <span aria-hidden className="cb-divider absolute inset-y-1 left-0 hidden w-px md:block" />
              <div className="grid w-full grid-cols-2 gap-x-2.5 gap-y-1 sm:gap-2.5 md:w-[21rem]">
                {/* The two mandatory, equal-weight actions: same size, one click each. */}
                {/* Accept gets the focus through color + one gentle halo — never through
                    size: its cell is exactly as big as Reject's. */}
                <div className="cb-action relative grid">
                  <span aria-hidden className="cb-halo" />
                  <span aria-hidden className="cb-halo" />
                  <button type="button" onClick={onAccept} className="cb-btn cb-btn-accept">
                    <span aria-hidden className="cb-sheen" />
                    <span className="relative">{labels.acceptAll}</span>
                  </button>
                </div>
                <button type="button" onClick={onReject} className="cb-action cb-btn cb-btn-reject">
                  {labels.rejectAll}
                </button>
                {/* Optional third path — adds a choice, never stands in for Reject. */}
                {customizing ? (
                  <button type="button" onClick={onSave} className="cb-action cb-btn cb-btn-save col-span-2">
                    <Check className="size-4" />
                    {labels.save}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCustomizing(true)}
                    aria-expanded={false}
                    className="cb-action cb-btn-link col-span-2 justify-self-center"
                  >
                    {labels.customize}
                  </button>
                )}
              </div>
            </div>

            {customizing && (
              <div className="cb-panel overflow-hidden md:col-span-2">
                <div className="grid gap-3 pt-1 sm:grid-cols-3">
                  {COOKIE_CATEGORIES.map((cat, i) => (
                    <Chapter
                      key={cat}
                      numeral={CHAPTER_NUMERALS[i] ?? String(i + 1)}
                      label={config.categoryLabels[cat]}
                      text={config.categoryText[cat]}
                      locked={cat === "necessary"}
                      checked={cat === "necessary" ? true : choice[cat as OptionalCat]}
                      onToggle={
                        cat === "necessary"
                          ? undefined
                          : () => setChoice((c) => ({ ...c, [cat]: !c[cat as OptionalCat] }))
                      }
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <Bookmark uid={uid} />
      </section>

      <style>{BANNER_CSS}</style>
    </div>
  );
}

type OptionalCat = (typeof OPTIONAL_COOKIE_CATEGORIES)[number];

/** One consent category, styled as an index card. The whole card is the switch. */
function Chapter({
  numeral,
  label,
  text,
  checked,
  locked,
  onToggle,
}: {
  numeral: string;
  label: string;
  text: string;
  checked: boolean;
  locked?: boolean;
  onToggle?: () => void;
}) {
  const inner = (
    <>
      <span className="flex items-center justify-between gap-3">
        <span className="flex items-baseline gap-2">
          <span className="font-editorial text-sm italic text-brand-600">{numeral}.</span>
          <span className="text-sm font-semibold text-ink-900">{label}</span>
        </span>
        {locked ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-500">
            <Lock className="size-3" />
            On
          </span>
        ) : (
          <span aria-hidden className={cn("cb-switch", checked && "is-on")}>
            <span className="cb-switch-knob">
              <Check className="size-2.5" strokeWidth={4} />
            </span>
          </span>
        )}
      </span>
      <span className="mt-1.5 block text-left text-xs leading-relaxed text-ink-500">{text}</span>
    </>
  );

  if (locked || !onToggle) {
    return <div className="cb-chapter cb-chapter-card is-locked">{inner}</div>;
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={cn("cb-chapter cb-chapter-card", checked && "is-on")}
    >
      {inner}
    </button>
  );
}

/** The silk ribbon with its embossed, bitten cookie medallion. */
function Bookmark({ uid }: { uid: string }) {
  const maskId = `cb-bite-${uid}`;
  return (
    <div aria-hidden className="cb-ribbon pointer-events-none absolute -bottom-5 -top-3 left-8 hidden w-[3.75rem] sm:block">
      <div className="cb-ribbon-band absolute inset-0">
        <span className="cb-ribbon-stitch absolute inset-y-0 left-1.5 right-1.5" />
        <span className="cb-ribbon-fold absolute inset-x-0 top-0 h-3" />
      </div>

      <div className="cb-medal absolute left-1/2 top-[4.4rem] -ml-[1.5rem] size-12">
        <div className="cb-medal-face relative size-full">
          <svg viewBox="0 0 48 48" className="size-full overflow-visible">
            <defs>
              <mask id={maskId}>
                <rect x="-4" y="-4" width="56" height="56" fill="white" />
                <circle className="cb-bite" cx="41" cy="9" r="0" data-r="8.5" fill="black" />
                <circle className="cb-bite" cx="45" cy="18" r="0" data-r="6" fill="black" />
              </mask>
              <radialGradient id={`${maskId}-g`} cx="38%" cy="32%" r="75%">
                <stop offset="0%" stopColor="var(--color-accent-200)" />
                <stop offset="60%" stopColor="var(--color-accent-300)" />
                <stop offset="100%" stopColor="var(--color-accent-500)" />
              </radialGradient>
            </defs>
            <g mask={`url(#${maskId})`}>
              <circle cx="24" cy="24" r="20" fill={`url(#${maskId}-g)`} />
              <circle cx="24" cy="24" r="20" fill="none" stroke="var(--color-accent-600)" strokeOpacity="0.55" strokeWidth="1.6" />
              <circle cx="24" cy="24" r="16.5" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="1.5 2.5" />
              {[
                [17, 17, 2.6],
                [27, 22, 2.2],
                [16, 29, 2.3],
                [26, 32, 2.8],
                [33, 28, 1.8],
                [22, 23, 1.4],
              ].map(([cx, cy, r], i) => (
                <circle key={i} cx={cx} cy={cy} r={r} fill="var(--color-accent-800)" fillOpacity="0.8" />
              ))}
            </g>
          </svg>
          {/* Crumbs: three fall off after the bite; a ring bursts on Accept. */}
          {[0, 1, 2].map((i) => (
            <span key={`d${i}`} className="cb-crumb cb-crumb-drop" style={{ right: `${2 + i * 3}px`, top: `${6 + i * 4}px` }} />
          ))}
          {Array.from({ length: 9 }, (_, i) => (
            <span key={`b${i}`} className="cb-crumb cb-crumb-burst" style={{ left: "50%", top: "50%" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Scoped styles. Everything color-related reads the live `brand-*` / `accent-*`
 * / `ink-*` tokens, so admin branding re-themes the ribbon and buttons.
 */
const BANNER_CSS = `
.cb-card { transform-style: preserve-3d; }
.cb-paper {
  background:
    radial-gradient(120% 140% at 0% 0%, #fffdf9 0%, #fdf8f1 55%, #f9f1e6 100%);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.95),
    inset 0 0 0 1px color-mix(in srgb, var(--color-accent-700) 9%, transparent),
    0 1px 2px color-mix(in srgb, var(--color-ink-900) 6%, transparent),
    0 26px 60px -28px color-mix(in srgb, var(--color-brand-700) 38%, transparent);
}
.cb-paper::before {
  /* Paper grain. */
  content: ""; position: absolute; inset: 0; pointer-events: none; opacity: .35; mix-blend-mode: multiply;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .55  0 0 0 0 .45  0 0 0 0 .32  0 0 0 .09 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
}
.cb-page { background: #f6eee2; box-shadow: 0 10px 24px -14px color-mix(in srgb, var(--color-ink-900) 25%, transparent), inset 0 0 0 1px color-mix(in srgb, var(--color-accent-700) 10%, transparent); }
.cb-page-2 { background: #efe5d6; }
.cb-margin { background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color-brand-400) 30%, transparent) 20%, color-mix(in srgb, var(--color-brand-400) 30%, transparent) 80%, transparent); }
.cb-glow { background: radial-gradient(circle, color-mix(in srgb, var(--color-accent-200) 55%, transparent), transparent 70%); }
.cb-divider { background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color-brand-500) 55%, transparent) 25%, color-mix(in srgb, var(--color-brand-500) 55%, transparent) 75%, transparent); }

/* Ribbon */
.cb-ribbon { filter: drop-shadow(0 8px 10px color-mix(in srgb, var(--color-brand-900) 28%, transparent)) drop-shadow(0 1px 1px color-mix(in srgb, var(--color-brand-900) 30%, transparent)); }
.cb-ribbon-band {
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 16px), 0 100%);
  background:
    linear-gradient(90deg, rgba(0,0,0,.14), rgba(255,255,255,.14) 22%, rgba(255,255,255,0) 45%, rgba(0,0,0,.08) 78%, rgba(0,0,0,.2)),
    repeating-linear-gradient(90deg, rgba(255,255,255,.05) 0 1px, transparent 1px 3px),
    linear-gradient(180deg, var(--color-brand-500), var(--color-brand-600));
}
.cb-ribbon-stitch {
  border-left: 1.5px dashed rgba(255,255,255,.42); border-right: 1.5px dashed rgba(255,255,255,.42);
  -webkit-mask: linear-gradient(to bottom, transparent 10px, #000 16px, #000 calc(100% - 30px), transparent calc(100% - 22px));
          mask: linear-gradient(to bottom, transparent 10px, #000 16px, #000 calc(100% - 30px), transparent calc(100% - 22px));
}
.cb-ribbon-fold { background: linear-gradient(180deg, color-mix(in srgb, var(--color-brand-900) 55%, transparent), transparent); }
.cb-medal { filter: drop-shadow(0 2px 2px color-mix(in srgb, var(--color-brand-900) 45%, transparent)); }
.cb-crumb { position: absolute; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 1px; background: var(--color-accent-400); opacity: 0; visibility: hidden; }
.cb-crumb:nth-child(even) { background: var(--color-accent-700); width: 3px; height: 3px; }

/* Buttons */
.cb-btn {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: .4rem;
  min-height: 2.75rem; padding: .55rem 1rem; border-radius: 9999px; overflow: hidden;
  font-size: .925rem; font-weight: 600; line-height: 1.1; text-align: center;
  transition: transform .18s cubic-bezier(.2,.8,.2,1), box-shadow .2s, background-color .2s, border-color .2s, color .2s;
}
.cb-btn:active { transform: translateY(1px) scale(.985); }
.cb-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--color-canvas), 0 0 0 5px var(--color-brand-400); }
.cb-btn-accept {
  color: var(--color-brand-foreground);
  background: linear-gradient(180deg, var(--color-brand-600), var(--color-brand-700));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.28), inset 0 -2px 0 color-mix(in srgb, var(--color-brand-800) 35%, transparent), 0 8px 18px -8px color-mix(in srgb, var(--color-brand-600) 75%, transparent);
}
.cb-btn-accept:hover { transform: translateY(-1px); box-shadow: inset 0 1px 0 rgba(255,255,255,.28), inset 0 -2px 0 color-mix(in srgb, var(--color-brand-800) 35%, transparent), 0 12px 22px -8px color-mix(in srgb, var(--color-brand-600) 85%, transparent); }
.cb-sheen { position: absolute; top: -20%; bottom: -20%; left: -50%; width: 40%; transform: skewX(-20deg); background: linear-gradient(90deg, transparent, rgba(255,255,255,.45), transparent); pointer-events: none; }
/* Reject: a real, clearly legible button (text well above WCAG AA) — just calmer than Accept. */
.cb-btn-reject { color: var(--color-ink-700); background: rgba(255,255,255,.55); border: 1.5px solid var(--color-ink-300); font-weight: 600; }
.cb-btn-reject:hover { transform: translateY(-1px); background: #fff; border-color: var(--color-ink-500); color: var(--color-ink-900); }
.cb-halo { position: absolute; inset: 0; border-radius: 9999px; pointer-events: none; opacity: 0; visibility: hidden; box-shadow: 0 0 0 2px var(--color-brand-400), 0 0 18px 2px color-mix(in srgb, var(--color-brand-400) 55%, transparent); }
.cb-btn-link { display: inline-flex; align-items: center; min-height: 2.25rem; padding: .25rem .75rem; border-radius: 9999px; font-size: .825rem; font-weight: 600; color: var(--color-ink-500); text-decoration: underline; text-decoration-color: var(--color-ink-300); text-underline-offset: 4px; transition: color .2s, text-decoration-color .2s; }
.cb-btn-link:hover { color: var(--color-ink-800); text-decoration-color: var(--color-ink-500); }
.cb-btn-link:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--color-brand-400); }
.cb-btn-soft { color: var(--color-ink-700); background: color-mix(in srgb, var(--color-ink-200) 60%, #fff); border: 1px solid color-mix(in srgb, var(--color-ink-300) 60%, transparent); font-weight: 600; min-height: 2.5rem; }
.cb-btn-soft:hover { background: var(--color-ink-200); color: var(--color-ink-900); }
.cb-btn-save { color: var(--color-brand-700); background: var(--color-brand-50); border: 1.5px solid var(--color-brand-300); min-height: 2.5rem; }
.cb-btn-save:hover { background: var(--color-brand-100); border-color: var(--color-brand-400); }

/* Chapters (customize) */
.cb-chapter-card {
  display: flex; flex-direction: column; justify-content: flex-start; width: 100%; text-align: left; border-radius: 1rem; padding: .85rem .95rem;
  background: rgba(255,255,255,.72);
  border: 1px solid color-mix(in srgb, var(--color-accent-700) 14%, transparent);
  box-shadow: 0 1px 0 rgba(255,255,255,.9) inset, 0 6px 14px -10px color-mix(in srgb, var(--color-ink-900) 30%, transparent);
  transition: border-color .2s, background-color .2s, transform .2s cubic-bezier(.2,.8,.2,1);
}
button.cb-chapter-card:hover { transform: translateY(-2px); background: #fff; }
button.cb-chapter-card:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--color-brand-400); }
.cb-chapter-card.is-on { border-color: color-mix(in srgb, var(--color-brand-400) 70%, transparent); background: color-mix(in srgb, var(--color-brand-50) 75%, #fff); }
.cb-chapter-card.is-locked { background: rgba(255,255,255,.45); }
.cb-switch { position: relative; flex: none; width: 2.4rem; height: 1.4rem; border-radius: 9999px; background: var(--color-ink-200); box-shadow: inset 0 1px 2px color-mix(in srgb, var(--color-ink-900) 18%, transparent); transition: background-color .25s; }
.cb-switch.is-on { background: var(--color-brand-500); }
.cb-switch-knob { position: absolute; top: .15rem; left: .15rem; display: inline-flex; align-items: center; justify-content: center; width: 1.1rem; height: 1.1rem; border-radius: 9999px; background: #fff; color: transparent; box-shadow: 0 1px 3px color-mix(in srgb, var(--color-ink-900) 30%, transparent); transition: transform .35s cubic-bezier(.34,1.56,.64,1), color .2s; }
.cb-switch.is-on .cb-switch-knob { transform: translateX(1rem); color: var(--color-brand-600); }

@media (prefers-reduced-motion: reduce) {
  .cb-btn, .cb-chapter-card, .cb-switch, .cb-switch-knob { transition: none; }
}
`;
