"use client";

import { useRef } from "react";
import { ArrowRight, BookOpen } from "lucide-react";
import { EditableImage } from "./EditableImage";
import { EditableLink } from "./EditableLink";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import { PrintBookArt } from "./PrintBookArt";
import { useEditMode } from "./editMode";
import { useSiteImageUrl } from "./useSiteImage";
import { fillSlot, type SiteImagesMap, type SiteTextMap } from "./content";
import type { LandingPrintOffer, LandingPrintPricing, PrintFamilyId } from "./printOffers";
import { SITE_TEXT_SLOT_META, type SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImageSlot } from "@/core/config/siteImages";
import { formatMoney } from "../pricing/format";
import { useAppConfigStore } from "@/state/appConfigStore";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "./gsap";

/**
 * Default copy lives in `SITE_TEXT_SLOT_META` (what the dashboard shows), so the
 * page and the dashboard can never disagree about what "unedited" reads like.
 */
const def = (slot: SiteTextSlot): string => SITE_TEXT_SLOT_META[slot].defaultValue;

const FAMILY_SLOTS: Record<
  PrintFamilyId,
  { image: SiteImageSlot; title: SiteTextSlot; prefix: SiteTextSlot; body: SiteTextSlot }
> = {
  paperback: {
    image: "pricing.paperback",
    title: "pricing.paperback.title",
    prefix: "pricing.paperback.priceLabel",
    body: "pricing.paperback.body",
  },
  hardcover: {
    image: "pricing.hardcover",
    title: "pricing.hardcover.title",
    prefix: "pricing.hardcover.priceLabel",
    body: "pricing.hardcover.body",
  },
};

const EMPTY_PRINT: LandingPrintPricing = {
  currency: "USD",
  taxInclusive: false,
  print: [],
  memberPlanName: null,
  ebook: null,
};

/** An editable string whose default comes from the slot catalogue. */
function T({
  slot,
  text,
  as = "span",
  className,
  multiline,
}: {
  slot: SiteTextSlot;
  text: SiteTextMap;
  as?: "span" | "p" | "h2" | "h3";
  className?: string;
  multiline?: boolean;
}) {
  return (
    <EditableText
      slotId={slot}
      as={as}
      multiline={multiline}
      defaultValue={def(slot)}
      serverValue={text[slot]}
      className={className}
    />
  );
}

/**
 * Pricing — the print formats, priced from the live catalogue.
 *
 * Every number here is read from the products/pricing settings (never typed into
 * a text slot), so the landing page cannot disagree with checkout. With no print
 * products configured the section degrades to the pitch plus a link to the full
 * price list rather than inventing figures.
 */
export function Pricing({
  print = EMPTY_PRINT,
  images,
  text,
}: {
  print?: LandingPrintPricing;
  images: SiteImagesMap;
  text: SiteTextMap;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const offers = print.print;
  const storeText = useAppConfigStore((s) => s.siteContent.text);
  const copy = (slot: SiteTextSlot) => storeText[slot] ?? text[slot] ?? def(slot);

  const bestMemberPct = offers.reduce((max, o) => Math.max(max, o.memberDiscountPct), 0);
  const memberSaving =
    print.memberPlanName && bestMemberPct > 0
      ? fillSlot(copy("pricing.memberSaving"), { discount: String(bestMemberPct) })
      : null;

  const ebook = print.ebook;
  const ebookLine = ebook
    ? [
        fillSlot(copy("pricing.ebookBody"), { price: formatMoney(ebook.price, print.currency) }),
        ebook.printBundleDiscountPct > 0
          ? fillSlot(copy("pricing.ebookBundle"), { discount: String(ebook.printBundleDiscountPct) })
          : null,
      ]
        .filter(Boolean)
        .join(" ")
    : null;

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        if (rule) {
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          });
        }
        const copyEls = root.querySelectorAll("[data-pricing-copy]");
        if (copyEls.length) {
          gsap.from(copyEls, {
            autoAlpha: 0,
            y: 26,
            duration: 0.8,
            stagger: 0.1,
            ease: "power3.out",
            scrollTrigger: { trigger: copyEls[0], start: "top 85%", once: true },
          });
        }
        const cards = root.querySelectorAll("[data-price-card]");
        if (cards.length) {
          gsap.from(cards, {
            autoAlpha: 0,
            y: 48,
            duration: 0.9,
            stagger: 0.14,
            ease: "power3.out",
            scrollTrigger: { trigger: cards[0], start: "top 88%", once: true },
          });
        }
        const rest = root.querySelectorAll("[data-pricing-after]");
        rest.forEach((el) =>
          gsap.from(el, {
            autoAlpha: 0,
            y: 20,
            duration: 0.7,
            ease: "power3.out",
            scrollTrigger: { trigger: el, start: "top 94%", once: true },
          }),
        );
      });

      // Cards follow a fine pointer by a few degrees. Never for touch / keyboard
      // users, and the listeners are removed when the query stops matching.
      mm.add(`${GSAP_BREAKPOINTS.desktop} and (hover: hover)`, () => {
        const cleanups: Array<() => void> = [];
        root.querySelectorAll<HTMLElement>("[data-price-card]").forEach((card) => {
          const tilt = card.querySelector<HTMLElement>("[data-price-tilt]");
          if (!tilt) return;
          gsap.set(tilt, { transformPerspective: 900 });
          const rx = gsap.quickTo(tilt, "rotationX", { duration: 0.5, ease: "power3.out" });
          const ry = gsap.quickTo(tilt, "rotationY", { duration: 0.5, ease: "power3.out" });
          const move = (e: PointerEvent) => {
            const r = card.getBoundingClientRect();
            ry(((e.clientX - r.left) / r.width - 0.5) * 6);
            rx(-((e.clientY - r.top) / r.height - 0.5) * 5);
          };
          const leave = () => {
            rx(0);
            ry(0);
          };
          card.addEventListener("pointermove", move);
          card.addEventListener("pointerleave", leave);
          cleanups.push(() => {
            card.removeEventListener("pointermove", move);
            card.removeEventListener("pointerleave", leave);
          });
        });
        return () => cleanups.forEach((fn) => fn());
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        root
          .querySelectorAll("[data-pricing-copy], [data-price-card], [data-pricing-after]")
          .forEach((el) =>
            gsap.from(el, {
              autoAlpha: 0,
              y: 22,
              duration: 0.7,
              ease: "power2.out",
              scrollTrigger: { trigger: el, start: "top 92%", once: true },
            }),
          );
      });
    },
    { scope: sectionRef, dependencies: [offers.length, Boolean(ebook)], revertOnUpdate: true },
  );

  return (
    <section
      ref={sectionRef}
      id="pricing"
      aria-label="Pricing"
      className="bg-blush-band py-editorial-section relative scroll-mt-20 overflow-x-clip"
    >
      <div className="mx-auto max-w-6xl px-6">
        <SectionEyebrow>
          <T slot="pricing.eyebrow" text={text} />
        </SectionEyebrow>

        <div className="mt-10 grid gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Pitch */}
          <div className="lg:col-span-5">
            <div data-pricing-copy>
              <T
                slot="pricing.heading"
                text={text}
                as="h2"
                multiline
                className="text-editorial-h2 whitespace-pre-line font-bold text-ink-900"
              />
            </div>
            <div data-pricing-copy className="mt-5">
              <T
                slot="pricing.subhead"
                text={text}
                as="p"
                multiline
                className="text-editorial-body max-w-md whitespace-pre-line text-ink-700"
              />
            </div>
            <div data-pricing-copy className="mt-6">
              <EditableLink
                href="/print-pricing"
                className="group inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
              >
                <T slot="pricing.compareLink" text={text} />
              </EditableLink>
            </div>

            <div data-pricing-copy className="mt-10 border-t border-ink-200/80 pt-6">
              <p className="text-[15px] leading-relaxed text-ink-700">
                <T slot="pricing.membershipPrompt" text={text} className="font-semibold text-ink-900" />
                {memberSaving ? <> {memberSaving}</> : null}
              </p>
              <EditableLink
                href="/pricing"
                className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
              >
                <T slot="pricing.membershipLink" text={text} />
              </EditableLink>
            </div>
          </div>

          {/* Formats */}
          <div className="lg:col-span-7">
            {offers.length > 0 ? (
              <>
                <ul className={offers.length > 1 ? "grid gap-5 sm:grid-cols-2 sm:gap-6" : "grid gap-5"}>
                  {offers.map((offer) => (
                    <PrintCard key={offer.id} offer={offer} currency={print.currency} images={images} text={text} />
                  ))}
                </ul>

                {ebook && ebookLine ? (
                  <div
                    data-pricing-after
                    className="mt-5 flex items-start gap-4 rounded-2xl border border-ink-200/70 bg-white/70 p-4 sm:items-center sm:p-5"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                      <BookOpen className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <T
                        slot="pricing.ebookTitle"
                        text={text}
                        as="p"
                        className="font-editorial text-lg font-bold leading-snug text-ink-900"
                      />
                      <p className="mt-0.5 text-sm leading-relaxed text-ink-700">{ebookLine}</p>
                    </div>
                  </div>
                ) : null}

                <p data-pricing-after className="mt-5 text-sm text-ink-500">
                  <T slot="pricing.shippingNote" text={text} />
                </p>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function PrintCard({
  offer,
  currency,
  images,
  text,
}: {
  offer: LandingPrintOffer;
  currency: string;
  images: SiteImagesMap;
  text: SiteTextMap;
}) {
  const slots = FAMILY_SLOTS[offer.id];
  const photoUrl = useSiteImageUrl(slots.image, images);
  const editing = useEditMode((s) => s.enabled);
  const showPhoto = Boolean(photoUrl) || editing;

  return (
    <li data-price-card className="h-full">
      <EditableLink
        href={offer.href}
        data-price-tilt
        className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-soft transition-shadow duration-300 hover:shadow-lifted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
      >
        {showPhoto ? (
          <EditableImage
            slotId={slots.image}
            serverUrl={images[slots.image]?.imageUrl}
            alt={images[slots.image]?.alt}
            className="rounded-none"
          />
        ) : (
          <div className="relative w-full overflow-hidden" style={{ aspectRatio: "10 / 7" }}>
            <PrintBookArt kind={offer.id} className="absolute inset-0 size-full" />
          </div>
        )}

        <div className="flex flex-1 flex-col p-5 sm:p-6">
          <T
            slot={slots.title}
            text={text}
            as="h3"
            className="font-editorial text-[1.35rem] font-bold leading-tight text-ink-900"
          />
          <p className="mt-3 flex items-baseline gap-2">
            <T slot={slots.prefix} text={text} className="text-sm font-medium text-ink-500" />
            <span className="font-editorial text-3xl font-bold tabular-nums text-ink-900">
              {formatMoney(offer.fromPrice, currency)}
            </span>
          </p>
          <T
            slot={slots.body}
            text={text}
            as="p"
            multiline
            className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink-700"
          />
          <div className="mt-auto flex items-center justify-between gap-3 pt-5">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              {offer.minPages}+ pages · {offer.trim}
            </span>
            <ArrowRight
              aria-hidden
              className="size-5 text-brand-600 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
            />
          </div>
        </div>
      </EditableLink>
    </li>
  );
}
