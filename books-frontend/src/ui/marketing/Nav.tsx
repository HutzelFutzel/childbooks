"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn } from "../lib/cn";
import { ScrollTrigger, gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useAuthStore } from "../../state/authStore";
import { BrandMark } from "../layout/BrandMark";
import { useDevBanner } from "../layout/DevBannerProvider";
import { DEV_BANNER_HEIGHT_REM } from "../layout/DevEnvironmentBanner";
import { AccountMenu } from "./AccountMenu";
import { NavLinks } from "./header/NavLinks";
import { MenuToggle } from "./header/MenuToggle";
import { ContentsSheet } from "./header/ContentsSheet";
import { PRIMARY_NAV, SECONDARY_NAV, routeActiveHref } from "./header/navConfig";
import { useStudioEntry } from "./header/useStudioEntry";
import { useSmoothWidth } from "../lib/useSmoothWidth";

const AuthDialog = dynamic(
  () => import("../auth/AuthDialog").then((m) => m.AuthDialog),
  { ssr: false },
);
const GuestMigrationDialog = dynamic(
  () => import("../auth/GuestMigrationDialog").then((m) => m.GuestMigrationDialog),
  { ssr: false },
);

const SHEET_ID = "site-contents";
const DEV_BANNER_HEIGHT_PX = DEV_BANNER_HEIGHT_REM * 16;
/** Scroll distance before the header folds into its floating paper strip. */
const CONDENSE_AT = 24;
/**
 * End of the "scrolled" triggers. Not `"max"`: a trigger turns inactive AT its
 * end, so the header would go transparent again at the very bottom of the page.
 */
const PAST_PAGE_END = 1e7;
/** Below this the header never hides, so it is always there near the top. */
const HIDE_AFTER = 360;
/** Minimum travel in one direction before the header hides or returns. */
const SCROLL_INTENT_PX = 12;
const ROW_H = 68;
const ROW_H_CONDENSED = 58;
const RIBBON_H_CONDENSED = 38;

// The ribbon's notch is a clip-path; keeping both shapes as 5-point
// percentage polygons lets GSAP interpolate between them.
const RIBBON_NOTCHED = "polygon(0% 0%, 100% 0%, 100% 100%, 50% 91%, 0% 100%)";
const RIBBON_FLAT = "polygon(0% 0%, 100% 0%, 100% 100%, 50% 100%, 0% 100%)";

/** The header plays its entrance on the first page of a visit only. */
let navIntroPlayed = false;

/**
 * Marketing header — the top margin of a printed picture book.
 *
 * At rest it is transparent with a full-width ink hairline and a coral
 * bookmark ribbon hanging 10px past the baseline. Once the
 * reader scrolls, GSAP folds it into a floating cream paper strip: the row
 * tightens, the hairline gives way to the strip's edge, and the ribbon
 * flattens into a tab. A coral thread along the strip's bottom edge marks
 * reading progress. Scrolling down tucks the header away; any upward scroll
 * (or keyboard focus) brings it back.
 *
 * The ribbon is the reader's way in: "Open the Studio" for visitors, "Your
 * library" once signed in, and "Continue <book>" when this device has a book
 * open recently (see `useStudioEntry`).
 *
 * Desktop (`lg+`): four margin links with a hand-inked underline that follows
 * hover and scroll-spy. Below `lg`: a Table of Contents sheet.
 */
export function Nav({ siteName, logoUrl }: { siteName: string; logoUrl?: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [openingStudio, startStudioTransition] = useTransition();
  const devBanner = useDevBanner();
  const [pastDevBanner, setPastDevBanner] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [spyHref, setSpyHref] = useState<string | null>(null);

  const dialogOpen = useAuthStore((s) => s.dialogOpen);
  const pendingMigration = useAuthStore((s) => s.pendingMigration);

  const headerRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const hairlineRef = useRef<HTMLDivElement>(null);
  const ribbonRef = useRef<HTMLAnchorElement>(null);
  const menuOpenRef = useRef(false);
  const hiddenRef = useRef(false);

  const entry = useStudioEntry();
  const labelKey = `${entry.kind}:${entry.bookTitle ?? ""}:${openingStudio}`;
  const labelMounted = useRef(false);
  const ribbonContentRef = useRef<HTMLSpanElement>(null);
  const tabRef = useRef<HTMLAnchorElement>(null);
  const tabContentRef = useRef<HTMLSpanElement>(null);
  const activeHref = routeActiveHref(pathname) ?? spyHref;
  const bannerOffset = devBanner && !pastDevBanner;

  const showHeader = useCallback(() => {
    if (!hiddenRef.current) return;
    hiddenRef.current = false;
    gsap.to(headerRef.current, { yPercent: 0, duration: 0.4, ease: "power3.out", overwrite: "auto" });
  }, []);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // ── Intro, condense, hide-on-scroll, progress thread ─────────────────────
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          reduce: "(prefers-reduced-motion: reduce)",
          ribbon: "(min-width: 768px)",
        },
        (ctx) => {
          const { reduce, ribbon } = ctx.conditions as { reduce: boolean; ribbon: boolean };
          const m = reduce ? 0 : 1;

          // Once per visit: every page mounts its own header, and on a page
          // turn (`lib/pageTransition.ts`) it should simply stay put.
          if (!reduce && !navIntroPlayed) {
            navIntroPlayed = true;
            gsap
              .timeline({ defaults: { ease: "power3.out" } })
              .fromTo(hairlineRef.current, { scaleX: 0 }, { scaleX: 1, duration: 0.7, ease: "expo.out" }, 0)
              .fromTo(
                "[data-intro]",
                { opacity: 0, y: -6 },
                { opacity: 1, y: 0, duration: 0.5, stagger: 0.07 },
                0.1,
              )
              .fromTo(
                "[data-intro-ribbon]",
                { opacity: 0, y: -16 },
                { opacity: 1, y: 0, duration: 0.7, ease: "back.out(1.6)" },
                0.3,
              );
          } else {
            gsap.set("[data-intro], [data-intro-ribbon]", { opacity: 1 });
          }

          gsap.set(paperRef.current, { scale: 1.012 });
          const condense = gsap
            .timeline({ paused: true, defaults: { duration: 0.5 * m, ease: "power3.inOut" } })
            .to(shellRef.current, { paddingTop: 8 }, 0)
            .to(rowRef.current, { height: ROW_H_CONDENSED }, 0)
            .to(paperRef.current, { autoAlpha: 1, scale: 1 }, 0)
            .to(hairlineRef.current, { autoAlpha: 0, duration: 0.25 * m }, 0);

          if (ribbon && ribbonRef.current) {
            condense.fromTo(
              ribbonRef.current,
              { height: ROW_H + 10, marginTop: 0, borderRadius: 0, paddingTop: 4, paddingBottom: 10, clipPath: RIBBON_NOTCHED },
              {
                height: RIBBON_H_CONDENSED,
                marginTop: (ROW_H_CONDENSED - RIBBON_H_CONDENSED) / 2,
                borderRadius: 11,
                paddingTop: 0,
                paddingBottom: 0,
                clipPath: RIBBON_FLAT,
              },
              0,
            );
          }

          gsap.fromTo(
            threadRef.current,
            { scaleX: 0 },
            {
              scaleX: 1,
              ease: "none",
              scrollTrigger: { start: 0, end: "max", scrub: reduce ? true : 0.4 },
            },
          );

          ScrollTrigger.create({
            start: CONDENSE_AT,
            end: PAST_PAGE_END,
            onToggle: (self) => {
              headerRef.current?.toggleAttribute("data-condensed", self.isActive);
              if (self.isActive) condense.play();
              else condense.reverse();
            },
          });

          // Direction is measured against the point where it last changed, so
          // the jitter at the end of a momentum/smooth scroll (or a layout
          // refresh nudging scrollY) never flips the header back and forth.
          let anchorY = window.scrollY;
          let prevY = anchorY;
          let lastDir = 0;
          ScrollTrigger.create({
            start: 0,
            end: "max",
            onUpdate: (self) => {
              const header = headerRef.current;
              if (!header) return;
              const y = self.scroll();
              if (self.direction !== lastDir) {
                lastDir = self.direction;
                anchorY = prevY;
              }
              prevY = y;
              if (y <= HIDE_AFTER) {
                showHeader();
                return;
              }
              if (Math.abs(y - anchorY) < SCROLL_INTENT_PX) return;
              const keepOpen =
                menuOpenRef.current || header.contains(document.activeElement);
              if (self.direction === 1 && y > HIDE_AFTER && !keepOpen) {
                if (hiddenRef.current) return;
                hiddenRef.current = true;
                gsap.to(header, {
                  yPercent: -120,
                  duration: 0.45 * m,
                  ease: "power2.in",
                  overwrite: "auto",
                });
              } else if (self.direction === -1) {
                showHeader();
              }
            },
          });

          return () => {
            hiddenRef.current = false;
            headerRef.current?.removeAttribute("data-condensed");
          };
        },
      );

      if (devBanner) {
        ScrollTrigger.create({
          start: DEV_BANNER_HEIGHT_PX,
          end: PAST_PAGE_END,
          onToggle: (self) => setPastDevBanner(self.isActive),
        });
      }
    },
    { scope: headerRef, dependencies: [devBanner] },
  );

  // ── Primary action: the ribbon and the compact tab glide to whatever width
  // their words need (personalising after auth, "Opening…", font swaps), and
  // new words settle in rather than swapping hard. ─────────────────────────
  useSmoothWidth(ribbonRef, ribbonContentRef);
  useSmoothWidth(tabRef, tabContentRef);
  useGSAP(
    () => {
      if (!labelMounted.current) {
        labelMounted.current = true;
        return;
      }
      if (prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-cta-label]",
        { opacity: 0, y: 4 },
        { opacity: 1, y: 0, duration: 0.35, delay: 0.12, ease: "power2.out", overwrite: "auto" },
      );
    },
    { dependencies: [labelKey], scope: headerRef },
  );

  // ── Scroll-spy for links that point at sections on this page ─────────────
  useGSAP(
    () => {
      const triggers = PRIMARY_NAV.flatMap((item) => {
        const el = item.section ? document.getElementById(item.section) : null;
        if (!el) return [];
        return ScrollTrigger.create({
          trigger: el,
          start: "top 45%",
          end: "bottom 45%",
          refreshPriority: -1,
          onToggle: (self) =>
            setSpyHref((prev) => (self.isActive ? item.href : prev === item.href ? null : prev)),
        });
      });
      return () => triggers.forEach((t) => t.kill());
    },
    { dependencies: [pathname] },
  );

  // ── Mobile sheet: lock scroll, trap focus, inert page, close on resize ───
  useEffect(() => {
    menuOpenRef.current = menuOpen;
    if (!menuOpen) return;
    showHeader();

    const header = headerRef.current;
    const opener = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    const background = [...document.querySelectorAll<HTMLElement>("main, footer")];
    background.forEach((el) => (el.inert = true));

    const sheet = document.getElementById(SHEET_ID);
    const raf = requestAnimationFrame(() => {
      sheet?.querySelector<HTMLElement>("a[href]")?.focus({ preventScroll: true });
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        header?.querySelector<HTMLElement>(`[aria-controls="${SHEET_ID}"]`)?.focus();
        return;
      }
      if (e.key !== "Tab" || !header || !sheet) return;
      const items = [header, sheet]
        .flatMap((root) => [...root.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")])
        .filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      root.style.overflow = prevOverflow;
      background.forEach((el) => (el.inert = false));
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      if (
        opener &&
        header?.contains(opener) &&
        (document.activeElement === document.body || sheet?.contains(document.activeElement))
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [menuOpen, showHeader]);

  // Close the sheet whenever the route changes.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // Arriving with a hash (e.g. "/#faq" from the Help menu): the browser jumps
  // before the sections below have rendered and grown, so the target drifts.
  // Line it up again until the layout settles — and stop the moment the
  // reader scrolls themselves.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    let cancelled = false;
    const stop = () => {
      cancelled = true;
    };
    const align = () => {
      if (cancelled) return;
      const el = document.getElementById(id);
      if (!el) return;
      ScrollTrigger.refresh();
      el.scrollIntoView({ behavior: "auto", block: "start" });
    };
    const timers = [0, 150, 450, 900, 1600].map((ms) => window.setTimeout(align, ms));
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchstart", stop, { passive: true, once: true });
    window.addEventListener("keydown", stop, { once: true });
    return () => {
      timers.forEach(window.clearTimeout);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };
  }, [pathname]);

  const handleOpenStudio = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setMenuOpen(false);
    startStudioTransition(() => {
      router.push(entry.href);
    });
  };

  return (
    <>
      <header
        ref={headerRef}
        onFocusCapture={showHeader}
        className={cn(
          "group/header fixed inset-x-0 z-50 transition-[top] duration-200 [view-transition-name:site-header]",
          bannerOffset ? "top-6" : "top-0",
        )}
      >
        <div ref={shellRef} className="relative z-10 mx-auto max-w-6xl px-2 sm:px-3">
          <div
            ref={rowRef}
            className="relative flex h-17 items-center justify-between gap-3 px-3 sm:px-4"
          >
            {/* Floating paper strip (fades in once condensed) */}
            <div
              ref={paperRef}
              aria-hidden
              className="pointer-events-none invisible absolute inset-0 overflow-hidden rounded-2xl border border-ink-900/10 bg-canvas/95 opacity-0 shadow-[0_1px_2px_rgba(20,22,58,0.04),0_14px_34px_-18px_rgba(20,22,58,0.28)] backdrop-blur-md backdrop-saturate-150"
            >
              <div
                ref={threadRef}
                className="absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 bg-gradient-to-r from-brand-500 to-brand-600"
              />
            </div>

            {/* Imprint */}
            <div data-intro className="nav-intro relative flex min-w-0 shrink items-center">
              <BrandMark siteName={siteName} logoUrl={logoUrl} onClick={closeMenu} />
            </div>

            {/* Margin links (lg+) */}
            <div data-intro className="nav-intro relative hidden lg:block">
              <NavLinks items={PRIMARY_NAV} activeHref={activeHref} className="flex" />
            </div>

            {/* Right cluster */}
            <div className="relative flex h-full shrink-0 items-center gap-1.5 sm:gap-3">
              <div data-intro className="nav-intro flex items-center">
                <MotionConfig reducedMotion="user">
                  <AccountMenu />
                </MotionConfig>
              </div>

              {/* Bookmark ribbon (md+): hangs past the baseline, flattens when condensed */}
              <div data-intro-ribbon className="nav-intro relative hidden h-full items-start md:flex">
                <Link
                  ref={ribbonRef}
                  href={entry.href}
                  onClick={handleOpenStudio}
                  aria-busy={openingStudio}
                  aria-label={entry.bookTitle ? `Continue “${entry.bookTitle}”` : undefined}
                  style={{ clipPath: RIBBON_NOTCHED }}
                  className={cn(
                    "group/ribbon relative -mb-2.5 flex h-[calc(100%+10px)] items-center justify-center gap-2 bg-brand-600 px-4.5 pt-1 pb-2.5 font-display text-sm font-medium tracking-[0.005em] text-(--color-brand-foreground) [text-shadow:0_1px_1.5px_rgba(20,22,58,0.22)] shadow-soft transition-[translate,background-color] duration-200 ease-out",
                    "hover:translate-y-1 hover:bg-brand-700 focus-visible:translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 motion-reduce:hover:translate-y-0",
                    "group-data-condensed/header:hover:translate-y-0",
                  )}
                >
                  {/* Fine ribbon stitching */}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-1.5 top-0 bottom-2 border-x border-white/18 transition-opacity duration-300 group-data-condensed/header:opacity-0"
                  />
                  <span
                    ref={ribbonContentRef}
                    className="relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap"
                  >
                  {openingStudio && <Loader2 className="size-3.5 animate-spin" />}
                  <span data-cta-label className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
                    {openingStudio ? (
                      <span>Opening…</span>
                    ) : (
                      <>
                        <span>{entry.label}</span>
                        {entry.bookTitle && (
                          <span className="max-w-[9rem] truncate font-editorial text-sm italic opacity-90 lg:max-w-[12rem]">
                            {entry.bookTitle}
                          </span>
                        )}
                      </>
                    )}
                  </span>
                  </span>
                </Link>
              </div>

              {/* Compact tab (< md): stays inside the bar height */}
              <Link
                ref={tabRef}
                href={entry.href}
                onClick={handleOpenStudio}
                aria-busy={openingStudio}
                aria-label={entry.bookTitle ? `Continue “${entry.bookTitle}”` : undefined}
                data-intro
                className="nav-intro inline-flex min-h-11 items-center justify-center gap-1.5 overflow-hidden rounded-full bg-brand-600 px-3.5 font-display text-sm font-medium text-(--color-brand-foreground) [text-shadow:0_1px_1.5px_rgba(20,22,58,0.22)] shadow-2xs transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 md:hidden"
              >
                <span
                  ref={tabContentRef}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
                >
                  {openingStudio && <Loader2 className="size-3.5 animate-spin" />}
                  <span data-cta-label>{openingStudio ? "Opening…" : entry.short}</span>
                </span>
              </Link>

              <div data-intro className="nav-intro -mr-1.5 flex lg:hidden">
                <MenuToggle
                  open={menuOpen}
                  onToggle={() => setMenuOpen((v) => !v)}
                  controls={SHEET_ID}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Full-width typesetter's hairline (expanded state) */}
        <div
          ref={hairlineRef}
          aria-hidden
          className="h-px w-full origin-left bg-ink-900/[0.08]"
        />

      </header>

      <ContentsSheet
        id={SHEET_ID}
        open={menuOpen}
        onClose={closeMenu}
        primary={PRIMARY_NAV}
        secondary={SECONDARY_NAV}
        activeHref={activeHref}
        topOffset={bannerOffset ? "calc(var(--header-h) + 1.5rem)" : "var(--header-h)"}
      />

      {/* Mounted here so "Sign in" opens in place on every marketing page. */}
      {dialogOpen && <AuthDialog />}
      {pendingMigration && <GuestMigrationDialog />}
    </>
  );
}
