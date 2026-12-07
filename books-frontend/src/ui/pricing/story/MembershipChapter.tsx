"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { BillingInterval, PublicPlan } from "../../../core/config/plans";
import { GSAP_BREAKPOINTS, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { formatMoney } from "../format";
import { bulletsForPlan, currencyFor } from "../plans";
import { RollingPrice } from "./RollingPrice";

/**
 * Memberships, set like a page of a book rather than a row of boxes: each plan
 * is a column divided by a hairline, its price in large serif numerals that
 * roll when the billing period changes, and a pencilled note in the margin
 * saying what the period means in plain money. The storefront's pick gets a
 * hand-drawn ring round its price.
 *
 * The yearly saving is computed from the real prices, never a hard-coded
 * "save 20%", so the page can't promise a discount the plans don't give.
 */
export function MembershipChapter({
  plans,
  currency,
}: {
  plans: PublicPlan[];
  currency: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [interval, setInterval] = useState<BillingInterval>("month");

  const sorted = useMemo(
    () => [...plans].filter((p) => p.status === "active").sort((a, b) => a.sortOrder - b.sortOrder),
    [plans],
  );
  const hasAnnual = sorted.some((p) => Boolean(p.prices[currencyFor(p, currency)]?.year));
  const bestSaving = Math.max(0, ...sorted.map((p) => yearlySaving(p, currencyFor(p, currency))));

  // Sliding pill behind the active billing option.
  const monthRef = useRef<HTMLButtonElement>(null);
  const yearRef = useRef<HTMLButtonElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const placePill = (animate: boolean) => {
    const target = interval === "month" ? monthRef.current : yearRef.current;
    const pill = pillRef.current;
    if (!target || !pill) return;
    const vars = { x: target.offsetLeft, width: target.offsetWidth };
    if (animate && !prefersReducedMotion()) gsap.to(pill, { ...vars, duration: 0.5, ease: "back.out(1.4)" });
    else gsap.set(pill, vars);
  };
  const placed = useRef(false);
  useLayoutEffect(() => {
    placePill(placed.current);
    placed.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interval, hasAnnual]);

  // Entrance: columns rise in turn; the featured ring draws itself.
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const mm = gsap.matchMedia();
      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        gsap.from(el.querySelectorAll("[data-plan]"), {
          autoAlpha: 0,
          y: 40,
          duration: 0.9,
          stagger: 0.12,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 75%", once: true },
        });
        gsap.from(el.querySelectorAll("[data-plan-rule]"), {
          scaleY: 0,
          duration: 1,
          stagger: 0.12,
          ease: "power3.inOut",
          scrollTrigger: { trigger: el, start: "top 75%", once: true },
        });
      });
      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        el.querySelectorAll("[data-plan]").forEach((plan) =>
          gsap.from(plan, {
            autoAlpha: 0,
            y: 24,
            duration: 0.7,
            ease: "power2.out",
            scrollTrigger: { trigger: plan, start: "top 90%", once: true },
          }),
        );
      });
      mm.add(`${GSAP_BREAKPOINTS.desktop}, ${GSAP_BREAKPOINTS.mobile}`, () => {
        const ring = el.querySelector("[data-ring]");
        if (ring) {
          gsap.from(ring, {
            drawSVG: "0%",
            duration: 1.2,
            delay: 0.5,
            ease: "power2.inOut",
            scrollTrigger: { trigger: ring, start: "top 85%", once: true },
          });
        }
      });
    },
    { scope: root },
  );

  // Redraw the ring when the period changes, so the eye follows to the new price.
  const firstInterval = useRef(true);
  useGSAP(
    () => {
      if (firstInterval.current) {
        firstInterval.current = false;
        return;
      }
      const ring = root.current?.querySelector("[data-ring]");
      if (ring && !prefersReducedMotion()) {
        gsap.fromTo(ring, { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.9, ease: "power2.inOut" });
      }
    },
    { scope: root, dependencies: [interval] },
  );

  if (sorted.length === 0) return null;

  return (
    <div ref={root}>
      {hasAnnual && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <div
            role="radiogroup"
            aria-label="Billing period"
            className="relative inline-flex rounded-full bg-paper-200 p-1.5 ring-1 ring-inset ring-paper-400"
          >
            <span
              ref={pillRef}
              aria-hidden
              className="absolute inset-y-1.5 left-0 rounded-full bg-white shadow-soft"
            />
            {(["month", "year"] as const).map((value) => (
              <button
                key={value}
                ref={value === "month" ? monthRef : yearRef}
                type="button"
                role="radio"
                aria-checked={interval === value}
                onClick={() => setInterval(value)}
                className={cn(
                  "relative rounded-full px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                  interval === value ? "text-ink-900" : "text-ink-500 hover:text-ink-800",
                )}
              >
                {value === "month" ? "Monthly" : "Yearly"}
              </button>
            ))}
          </div>
          {bestSaving > 0 && (
            <span className="font-hand -rotate-2 text-xl text-brand-600">
              ← yearly saves up to {bestSaving}%
            </span>
          )}
        </div>
      )}

      <div
        className={cn(
          "mt-14 grid gap-y-14",
          sorted.length >= 3 ? "lg:grid-cols-3" : sorted.length === 2 ? "mx-auto max-w-4xl md:grid-cols-2" : "mx-auto max-w-md",
        )}
      >
        {sorted.map((plan, i) => {
          const curr = currencyFor(plan, currency);
          const point = plan.prices[curr]?.[interval] ?? plan.prices[curr]?.month;
          const shownInterval: BillingInterval = plan.prices[curr]?.[interval] ? interval : "month";
          const featured = plan.badges.length > 0 && !plan.isFree;
          const bullets = bulletsForPlan(plan);
          const note = marginNote(plan, curr, shownInterval);

          return (
            <article
              key={plan.id}
              data-plan
              className={cn("relative flex flex-col px-2 sm:px-8", i > 0 && "lg:pl-10")}
            >
              {i > 0 && (
                <span
                  aria-hidden
                  data-plan-rule
                  className="editorial-rule absolute inset-y-0 left-0 hidden w-px origin-top lg:block"
                  style={{ height: "100%" }}
                />
              )}
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">
                {plan.badges[0] ?? (plan.isFree ? "Always free" : "Membership")}
              </p>
              <h3 className="text-editorial-h3 mt-2 font-semibold text-ink-900">{plan.name}</h3>
              {plan.tagline && <p className="mt-1.5 text-[15px] leading-relaxed text-ink-600">{plan.tagline}</p>}

              <div className="relative mt-7 inline-flex w-fit items-baseline gap-1.5">
                {featured && (
                  <svg
                    aria-hidden
                    viewBox="0 0 220 90"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute -left-9 -top-5 h-[calc(100%+2.5rem)] w-[calc(100%+4.5rem)] overflow-visible text-brand-500"
                  >
                    <path
                      data-ring
                      d="M30 18 C 80 2, 170 4, 205 30 C 226 50, 190 82, 110 84 C 40 86, 6 68, 10 44 C 13 26, 46 12, 96 9"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
                {plan.isFree || !point ? (
                  <span className="font-editorial text-5xl font-semibold tracking-tight text-ink-900">Free</span>
                ) : (
                  <>
                    <RollingPrice
                      value={point.amount}
                      currency={curr}
                      className="font-editorial text-5xl font-semibold tracking-tight text-ink-900"
                    />
                    <span className="text-[15px] font-medium text-ink-500">/{shownInterval === "month" ? "month" : "year"}</span>
                  </>
                )}
              </div>
              <p className="font-hand mt-3 min-h-[1.75rem] text-xl leading-snug text-brand-700">{note}</p>

              <ul className="mt-6 space-y-3 border-t border-paper-400 pt-6">
                {bullets.map((b) => (
                  <li key={b} className="flex items-start gap-3 text-[15px] leading-relaxed text-ink-700">
                    <StarBullet className="mt-1 size-3.5 shrink-0 text-accent-500" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-auto pt-8">
                <Link
                  href={plan.isFree ? "/studio" : `/studio?plan=${encodeURIComponent(plan.id)}&interval=${shownInterval}`}
                  className={cn(
                    "group inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-semibold transition",
                    featured
                      ? "bg-brand-600 text-white shadow-soft hover:bg-brand-700"
                      : "text-ink-900 ring-1 ring-inset ring-ink-300 hover:bg-white hover:ring-ink-400",
                  )}
                >
                  {plan.isFree ? "Start for free" : `Join ${plan.name}`}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mx-auto mt-14 max-w-2xl text-center text-[15px] leading-relaxed text-ink-500">
        No commitment: switch or cancel any time in your account. A membership never orders or ships a book on its own.
      </p>
    </div>
  );
}

/** Percent saved by paying yearly instead of twelve months, from the real prices. */
function yearlySaving(plan: PublicPlan, currency: string): number {
  const month = plan.prices[currency]?.month?.amount;
  const year = plan.prices[currency]?.year?.amount;
  if (!month || !year) return 0;
  const pct = Math.round((1 - year / (month * 12)) * 100);
  return pct > 0 ? pct : 0;
}

/** The pencilled margin note under a price: what the period means in money. */
function marginNote(plan: PublicPlan, currency: string, interval: BillingInterval): string {
  if (plan.isFree) return "no card, no catch";
  const month = plan.prices[currency]?.month?.amount;
  const year = plan.prices[currency]?.year?.amount;
  if (interval === "year" && year) return `just ${formatMoney(Math.round((year / 12) * 100) / 100, currency)} a month`;
  if (interval === "month" && year && month) {
    const saving = yearlySaving(plan, currency);
    return saving > 0 ? `or ${formatMoney(year, currency)} a year (save ${saving}%)` : "";
  }
  return "";
}

function StarBullet({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className}>
      <path
        d="M8 0.8 L9.6 6.4 L15.2 8 L9.6 9.6 L8 15.2 L6.4 9.6 L0.8 8 L6.4 6.4 Z"
        fill="currentColor"
      />
    </svg>
  );
}
