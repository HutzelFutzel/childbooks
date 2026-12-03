"use client";

import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/600.css";

import Link from "next/link";
import { useRef, type CSSProperties } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { BrandMark } from "../../layout/BrandMark";
import { CookieSettingsButton } from "../../consent/CookieSettingsButton";
import { FooterMascots } from "../FooterMascots";
import { StorybookSparkle } from "../BotanicalSprigs";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { PAPER, PageCurl } from "./PageCurl";

export interface FooterLink {
  href: string;
  label: string;
}

export interface FooterChapter {
  title: string;
  links: FooterLink[];
}

export interface LastPageFooterProps {
  siteName: string;
  logoUrl?: string | null;
  iconUrl?: string | null;
  mascotUrl?: string | null;
  mascotAlt?: string;
  year: number;
  chapters: FooterChapter[];
  legalLinks: { id: string; url: string; label: string }[];
}

/** Fine fractal grain so the sheet reads as paper, not a flat panel. */
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.08 0 0 0 0 0.09 0 0 0 0 0.23 0 0 0 0.06 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

/**
 * "The Last Page": the site footer as the closing page of a picture book.
 *
 * A cream sheet rests on the two pages beneath it, a coral ribbon bookmark is
 * tucked in at the top, and the bottom-right corner is lifted in a soft curl
 * that grows as the reader scrolls to the very end (and takes them back to the
 * first page when clicked). Navigation is set like a book's contents page —
 * numbered chapters with editorial headings.
 *
 * Motion (GSAP, `lg+` richer / `< lg` lighter, nothing under reduced motion):
 * ribbon drops in and settles, the headline rises out of its lines, chapter
 * rules draw across, the handwritten note writes itself, and the curl is
 * scrubbed to the scroll position.
 */
export function LastPageFooter({
  siteName,
  logoUrl,
  iconUrl,
  mascotUrl,
  mascotAlt,
  year,
  chapters,
  legalLinks,
}: LastPageFooterProps) {
  const rootRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      const choreograph = (rich: boolean) => {
        const tl = gsap.timeline({
          scrollTrigger: { trigger: root, start: rich ? "top 78%" : "top 88%", once: true },
          defaults: { ease: "power3.out" },
        });
        tl.from("[data-ribbon]", {
          yPercent: -104,
          duration: rich ? 1.5 : 1,
          ease: rich ? "elastic.out(1, 0.55)" : "power3.out",
        });
        tl.from("[data-line]", { yPercent: 108, duration: 0.95, stagger: 0.12 }, 0.1);
        tl.from("[data-fade]", { autoAlpha: 0, y: 16, duration: 0.7, stagger: 0.08 }, 0.35);
        tl.from("[data-rule]", { scaleX: 0, transformOrigin: "0% 50%", duration: 1.1, stagger: 0.12, ease: "power2.inOut" }, 0.3);
        tl.from("[data-chapter]", { autoAlpha: 0, y: 18, duration: 0.7, stagger: 0.1 }, 0.4);
        tl.from("[data-note]", { clipPath: "inset(0 100% 0 0)", duration: 1.1, ease: "power1.inOut" }, rich ? 0.9 : 0.6);
        tl.from("[data-note-arrow]", { strokeDashoffset: 60, duration: 0.6, ease: "power1.out" }, rich ? 1.7 : 1.2);

        // The corner lifts as the reader reaches the end of the page.
        gsap.fromTo(
          "[data-curl]",
          { scale: 0.32 },
          {
            scale: 1,
            ease: "none",
            scrollTrigger: { trigger: root, start: "top bottom", end: "bottom bottom", scrub: 0.8 },
          },
        );
      };

      mm.add(GSAP_BREAKPOINTS.desktop, () => choreograph(true));
      mm.add(GSAP_BREAKPOINTS.mobile, () => choreograph(false));
    },
    { scope: rootRef },
  );

  return (
    <footer
      ref={rootRef}
      className="relative overflow-hidden bg-canvas px-3 pt-14 pb-10 sm:px-6 sm:pt-20 sm:pb-16"
    >
      <div
        className="relative mx-auto max-w-6xl [--curl:84px] sm:[--curl:118px] lg:[--curl:148px]"
      >
        {/* The two pages underneath, peeking out along the fore-edge and foot */}
        <div
          aria-hidden
          className="absolute inset-0 translate-x-[7px] translate-y-[9px] rounded-[3px] border border-ink-900/[0.07] shadow-[0_18px_40px_-22px_rgba(20,22,58,0.35)]"
          style={{ backgroundColor: PAPER.under2 }}
        />
        <div
          aria-hidden
          className="absolute inset-0 translate-x-[3.5px] translate-y-[4.5px] rounded-[3px] border border-ink-900/[0.07]"
          style={{ backgroundColor: PAPER.under1 }}
        />

        {/* The last page */}
        <div
          className="relative rounded-[3px] shadow-[0_1px_0_rgba(20,22,58,0.04),0_10px_30px_-18px_rgba(20,22,58,0.28)]"
          style={{ backgroundColor: PAPER.sheet, backgroundImage: GRAIN } as CSSProperties}
        >
          {/* Gutter shading on the bound edge */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-10 rounded-l-[3px] bg-gradient-to-r from-ink-900/[0.045] to-transparent sm:w-16"
          />

          {/* Ribbon bookmark tucked in at the head of the page */}
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 right-6 z-10 h-24 w-8 overflow-hidden sm:right-10 sm:h-32 sm:w-10 lg:right-auto lg:left-[45%] lg:h-44 lg:w-12"
          >
            <div data-ribbon className="h-full w-full drop-shadow-[0_6px_6px_rgba(110,37,19,0.28)]">
              <div className="relative h-full w-full bg-brand-600 [clip-path:polygon(0_0,100%_0,100%_100%,50%_86%,0_100%)]">
                <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.07)_0_1px,transparent_1px_3px)]" />
                <div className="absolute inset-0 bg-gradient-to-r from-black/10 via-transparent to-black/12" />
                <div className="absolute inset-x-[5px] top-0 bottom-[16%] border-x border-dashed border-white/30" />
                <div className="absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-black/25 to-transparent" />
                <StorybookSparkle className="absolute top-[55%] left-1/2 size-4 -translate-x-1/2 text-accent-300 sm:size-5 lg:size-6" />
              </div>
            </div>
          </div>

          <div className="relative grid gap-14 px-6 pt-12 pb-24 sm:px-12 sm:pt-16 sm:pb-32 lg:grid-cols-[1fr_1.15fr] lg:gap-20 lg:px-16 lg:pt-20 lg:pb-36">
            {/* Left: the closing line */}
            <div>
              <div data-fade>
                <BrandMark siteName={siteName} logoUrl={logoUrl} iconUrl={iconUrl} />
              </div>

              <p className="mt-10 font-editorial text-[clamp(3.25rem,8.5vw,6.25rem)] leading-[0.92] font-bold tracking-[-0.035em] sm:mt-12">
                <span className="block overflow-hidden pb-[0.06em]">
                  <span data-line className="block text-ink-900">The end.</span>
                </span>
                <span className="block overflow-hidden pb-[0.08em]">
                  <span data-line className="block text-brand-600">For now.</span>
                </span>
              </p>

              <p data-fade className="mt-6 max-w-sm font-display text-lg leading-snug text-ink-700 sm:text-xl">
                Their next adventure starts with you.
              </p>

              <div data-fade className="mt-9">
                <Link
                  href="/studio"
                  className="group inline-flex items-center gap-2.5 rounded-full bg-brand-600 px-7 py-3.5 font-editorial text-lg font-semibold text-(--color-brand-foreground) shadow-[0_10px_24px_-12px_color-mix(in_srgb,var(--color-brand-600)_70%,transparent)] transition-[background-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:bg-brand-700 hover:shadow-[0_16px_30px_-14px_color-mix(in_srgb,var(--color-brand-700)_75%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"
                >
                  Create their storybook
                  <ArrowUpRight className="size-5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Link>
              </div>
            </div>

            {/* Right: the contents page */}
            <nav aria-label="Footer" className="lg:pt-6">
              <ol className="space-y-11 sm:space-y-12">
                {chapters.map((chapter, i) => (
                  <li key={chapter.title} data-chapter className="grid grid-cols-[2.75rem_1fr] gap-x-3 sm:grid-cols-[3.5rem_1fr] sm:gap-x-4">
                    <span
                      aria-hidden
                      className="pt-0.5 font-editorial text-[1.7rem] leading-none font-medium text-brand-600 italic sm:text-[2.1rem]"
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <h2 className="font-editorial text-[1.55rem] leading-tight font-semibold tracking-[-0.01em] text-ink-900 sm:text-[1.85rem]">
                        {chapter.title}
                      </h2>
                      <div data-rule className="mt-3.5 h-px bg-ink-900/12" />
                      <ul className="mt-4 flex flex-wrap gap-x-8 gap-y-1">
                        {chapter.links.map((l) => (
                          <li key={l.href}>
                            <ChapterLink href={l.href}>{l.label}</ChapterLink>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-11 sm:ml-[4.5rem] sm:mt-12">
                <div data-rule className="h-px bg-ink-900/12" />
                <div data-fade className="mt-4">
                  <CookieSettingsButton className={cn(linkClass, "group cursor-pointer")} />
                </div>
              </div>
            </nav>
          </div>

          {/* Colophon: Scout peeks over the rule; the corner curls beneath */}
          <div className="relative px-6 sm:px-12 lg:px-16">
            <div className="pointer-events-none absolute right-[calc(var(--curl)+0.5rem)] bottom-full flex items-end gap-1 sm:right-[calc(var(--curl)+2rem)]">
              <div className="relative hidden sm:block">
                <p
                  data-note
                  className="mb-12 -rotate-[7deg] font-hand text-[1.6rem] leading-[0.95] font-semibold text-ink-700"
                >
                  See you
                  <br />
                  <span className="ml-5">next chapter.</span>
                </p>
                <svg
                  viewBox="0 0 40 40"
                  aria-hidden
                  className="absolute right-0 bottom-2 size-9 text-ink-600"
                  fill="none"
                >
                  <path
                    data-note-arrow
                    d="M8 4C14 12 24 18 30 32M30 32L22 29M30 32L31 24"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="60"
                    strokeDashoffset="0"
                  />
                </svg>
              </div>
              <div className="pointer-events-auto">
                <FooterMascots url={mascotUrl} alt={mascotAlt} />
              </div>
            </div>

            <div
              data-rule
              className="h-px bg-ink-900/14"
            />
            <div className="flex flex-col gap-4 py-6 pr-[calc(var(--curl)*0.55)] text-sm text-ink-600 sm:py-7 md:flex-row md:items-center md:justify-between">
              <div className="flex min-w-0 flex-col gap-x-5 gap-y-2 lg:flex-row lg:items-center">
                <p className="flex shrink-0 items-center gap-5">
                  <span>© {year} {siteName}</span>
                  {legalLinks.length > 0 && (
                    <span aria-hidden className="hidden h-3.5 w-px bg-brand-500/70 lg:block" />
                  )}
                </p>
                {legalLinks.length > 0 && (
                  <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
                    {legalLinks.map((l) => (
                      <li key={l.id}>
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-sm transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                        >
                          {l.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <p className="shrink-0 font-editorial text-[1.15rem] whitespace-nowrap text-ink-700 italic sm:text-[1.3rem]">
                Made for your family&rsquo;s shelf.
              </p>
            </div>
          </div>

          <PageCurl />
        </div>
      </div>
    </footer>
  );
}

const linkClass =
  "inline-flex items-center gap-1 rounded-sm py-1.5 font-display text-[1.05rem] text-ink-800 transition-colors duration-200 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

function ChapterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn(linkClass, "group")}>
      <span className="bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-px transition-[background-size] duration-300 ease-out group-hover:bg-[length:100%_1px]">
        {children}
      </span>
      <ChevronRight
        aria-hidden
        className="size-4 text-brand-600 transition-transform duration-300 group-hover:translate-x-0.5"
        strokeWidth={2.5}
      />
    </Link>
  );
}
