"use client";

import { useCallback, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { prefersReducedMotion } from "./gsap";
import { isPlainClick, samePath, scrollInPlace } from "./smoothNav";

type AppRouter = ReturnType<typeof useRouter>;

/**
 * Page turns between marketing pages, with the browser's View Transitions API
 * wrapped around Next's client navigation.
 *
 * The browser photographs the old page, we navigate, and once the new page is
 * in the DOM it animates from one picture to the other (keyframes in
 * `globals.css`, `::view-transition-*(root)`): the old page lifts away, the
 * new one rises in, and the header and cookie banner (named with
 * `view-transition-name`) stay where they are.
 *
 * Not used for:
 *   - browsers without `document.startViewTransition` (plain navigation);
 *   - reduced motion;
 *   - the studio, which has its own loading experience (`Nav.tsx`);
 *   - other origins, new tabs, modified clicks.
 *
 * Next's own `experimental.viewTransition` would do this too, but it moves the
 * whole app (studio included) onto React's experimental channel.
 */

/** Longest we hold the old picture while the new page loads. */
const READY_CAP_MS = 1000;

/** Paths that keep their own transition. */
const SKIP = [/^\/studio(\/|$)/];

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void>) => { finished: Promise<void> };
};

/**
 * Resolve once the URL shows `path` and no route-level loading screen
 * (`data-route-loading`) is on the page, or after {@link READY_CAP_MS}. Rendering
 * is frozen on the old picture meanwhile, so the cap keeps a slow server from
 * making the click feel dead: past it, the transition runs into the loader.
 */
function pageReady(path: string): Promise<void> {
  return new Promise((resolve) => {
    let timer = 0;
    const observer = new MutationObserver(() => check());
    const done = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (samePath(window.location.pathname, path) && !document.querySelector("[data-route-loading]")) done();
    };
    observer.observe(document.body, { childList: true, subtree: true });
    timer = window.setTimeout(done, READY_CAP_MS);
  });
}

/**
 * Navigate to `href` inside a view transition. Returns false (and does
 * nothing) when a page turn doesn't apply, so the caller navigates normally.
 */
export function navigateWithPageTransition(router: AppRouter, href: string): boolean {
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function" || prefersReducedMotion()) return false;

  let url: URL;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin) return false;
  if (SKIP.some((re) => re.test(url.pathname) || re.test(window.location.pathname))) return false;

  const target = url.pathname + url.search + url.hash;
  doc.startViewTransition(async () => {
    router.push(target);
    await pageReady(url.pathname);
    // A new page opens at its first line. (Next only scrolls the route's first
    // element into view, which can leave it a banner's height down.) Hash
    // targets are lined up by the header instead.
    if (!url.hash) window.scrollTo({ top: 0, behavior: "instant" });
  });
  return true;
}

/**
 * `onClick` for site links (header, contents sheet, footer): glide in place
 * when the target is on this page, otherwise turn the page.
 */
export function useSiteLinkClick() {
  const router = useRouter();
  return useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      if (!isPlainClick(e)) return;
      const href = e.currentTarget.getAttribute("href") ?? "";
      if (scrollInPlace(href) || navigateWithPageTransition(router, href)) e.preventDefault();
    },
    [router],
  );
}
