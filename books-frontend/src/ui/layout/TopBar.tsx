"use client";

import { Fragment, useRef } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useAppConfigStore } from "../../state/appConfigStore";
import { BrandMark } from "./BrandMark";
import { appBarSurface } from "./chrome";
import { JobThread } from "./JobProgress";

/** One step of the workspace trail, e.g. Library › “Emma’s Bravest Day”. */
export interface Crumb {
  label: string;
  href?: string;
  onClick?: () => void;
  /** Shown before the label of the current place (e.g. the book's cover). */
  leading?: React.ReactNode;
  /** Shown after the label of the current place (e.g. the save state). */
  trailing?: React.ReactNode;
}

export interface TopBarProps {
  /**
   * Where the reader is inside the workspace. The last crumb is the current
   * place (not a link); earlier crumbs navigate back up.
   */
  crumbs?: Crumb[];
  /** Leading control before the imprint (e.g. a drawer toggle). */
  left?: React.ReactNode;
  /** Optional centre slot (e.g. live generation progress), `md+` only. */
  center?: React.ReactNode;
  /** Actions at the far right (Sparks, help, account). */
  right?: React.ReactNode;
}

const crumbLinkClass =
  "rounded-md font-display text-sm font-medium tracking-[-0.01em] text-ink-500 transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900";

function CrumbAction({ crumb, className, children }: { crumb: Crumb; className?: string; children: React.ReactNode }) {
  if (crumb.href && !crumb.onClick) {
    return (
      <Link href={crumb.href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={crumb.onClick} className={className}>
      {children}
    </button>
  );
}

/**
 * App bar — the upper of the two workspace bars (see `chrome.ts`): where you
 * are and who you are. Workspace bar (Studio, Account, Admin) in the same paper, hairline and
 * Fredoka type as the marketing margin, but short and quiet so the book stays
 * the subject.
 *
 * Left: the imprint stamp, then a breadcrumb trail separated by hand-set
 * slashes. On phones the trail collapses to a back chevron plus the current
 * place. When the current place changes (opening a book), GSAP lets the new
 * title settle in from below. A coral thread along the bottom edge fills while
 * generation jobs run.
 */
export function TopBar({ crumbs = [], left, center, right }: TopBarProps) {
  const branding = useAppConfigStore((s) => s.branding);
  const trailRef = useRef<HTMLElement>(null);
  const current = crumbs[crumbs.length - 1];
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;
  const trailKey = crumbs.map((c) => c.label).join("›");

  useGSAP(
    () => {
      if (!current || prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-crumb-current]",
        { y: 8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, ease: "power3.out" },
      );
      gsap.fromTo(
        "[data-crumb-sep]",
        { opacity: 0, rotate: -20 },
        { opacity: 1, rotate: 0, duration: 0.4, stagger: 0.05, ease: "power2.out" },
      );
    },
    { dependencies: [trailKey], scope: trailRef },
  );

  return (
    <header
      className={cn(
        "sticky top-0 z-30 flex h-13 items-center justify-between gap-2 px-2.5 sm:px-4",
        appBarSurface,
      )}
    >
      <div className="flex min-w-0 shrink items-center gap-1 sm:gap-2.5">
        {left}
        <BrandMark
          siteName={branding.brandName}
          logoUrl={branding.logo?.imageUrl}
          iconUrl={branding.icon?.imageUrl ?? branding.favicon?.imageUrl}
          size="sm"
          wordmark={crumbs.length > 0 ? "lg" : "always"}
          // Inside a book on a phone, the back chevron and the title need the room.
          className={cn("shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center", parent && "max-sm:hidden")}
        />

        {current && (
          <nav ref={trailRef} aria-label="Breadcrumb" className="flex min-w-0 items-center">
            {/* Phone: back chevron to the parent + current place */}
            {parent && (
              <CrumbAction
                crumb={parent}
                className="-ml-0.5 inline-flex size-9 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-900/[0.05] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 sm:hidden"
              >
                <ChevronLeft className="size-4.5" />
                <span className="sr-only">Back to {parent.label}</span>
              </CrumbAction>
            )}

            <ol className="flex min-w-0 items-center">
              {crumbs.map((crumb, i) => {
                const isCurrent = i === crumbs.length - 1;
                return (
                  <Fragment key={`${i}-${crumb.label}`}>
                    <li
                      aria-hidden
                      data-crumb-sep
                      className={cn(
                        "mx-1.5 hidden shrink-0 select-none font-display text-base font-light text-ink-900/20 sm:mx-2 sm:block",
                        // Phones show a slash only when there's no back chevron.
                        isCurrent && !parent && "block",
                      )}
                    >
                      /
                    </li>
                    <li
                      className={cn(
                        "min-w-0",
                        isCurrent ? "flex" : "hidden shrink-0 sm:flex",
                      )}
                    >
                      {isCurrent ? (
                        <span data-crumb-current className="flex min-w-0 items-center gap-2">
                          {crumb.leading}
                          <span
                            aria-current="page"
                            className="truncate font-display text-base font-semibold tracking-[-0.01em] text-ink-900"
                          >
                            {crumb.label}
                          </span>
                          {crumb.trailing}
                        </span>
                      ) : (
                        <CrumbAction crumb={crumb} className={crumbLinkClass}>
                          {crumb.label}
                        </CrumbAction>
                      )}
                    </li>
                  </Fragment>
                );
              })}
            </ol>
          </nav>
        )}
      </div>

      {center && <div className="hidden min-w-0 md:block">{center}</div>}

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">{right}</div>

      <JobThread />
    </header>
  );
}
