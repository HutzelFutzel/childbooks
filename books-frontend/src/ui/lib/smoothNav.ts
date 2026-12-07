"use client";

import type { MouseEvent } from "react";
import { gsap, prefersReducedMotion } from "./gsap";

/**
 * In-page navigation for site links (header, contents sheet, footer).
 *
 * A link whose target is on the page the reader is already on should glide
 * there instead of making Next re-navigate (which jumps instantly, or does
 * nothing at all for a same-page link):
 *
 *   - `/#faq` while on `/` → eased scroll to the FAQ section;
 *   - `/pricing` while on `/pricing` → eased scroll back to the top.
 *
 * Links to another page are left to Next. Arriving there with a hash is
 * lined up by the header (`Nav.tsx`).
 *
 * The match is on the pathname, not only the id: `/pricing` and
 * `/affiliates` have their own `#faq` and `#how-it-works`, and a link to the
 * landing's section must not scroll to those.
 */

/** Was this a plain left click that the page may take over? */
export function isPlainClick(e: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !e.defaultPrevented &&
    e.button === 0 &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey &&
    (!e.currentTarget.target || e.currentTarget.target === "_self")
  );
}

const samePath = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/**
 * Glide the window to `target` (an element, honouring its `scroll-margin-top`
 * as set by `scroll-mt-*`, or `"top"`). The duration grows with the distance
 * so short hops stay snappy and long ones don't feel like a jump cut. Any
 * wheel, touch or key from the reader cancels it. Instant under reduced motion.
 */
export function smoothScrollTo(target: Element | "top"): Promise<void> {
  const offset = target === "top" ? 0 : parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const y =
    target === "top"
      ? 0
      : Math.max(0, target.getBoundingClientRect().top + window.scrollY - offset);

  if (prefersReducedMotion()) {
    window.scrollTo({ top: y, behavior: "auto" });
    return Promise.resolve();
  }

  const distance = Math.abs(y - window.scrollY);
  if (distance < 2) return Promise.resolve();
  const duration = gsap.utils.clamp(0.45, 1.3, 0.4 + distance / 4500);

  return new Promise((resolve) => {
    gsap.killTweensOf(window, "scrollTo");
    gsap.to(window, {
      scrollTo: target === "top" ? { y: 0, autoKill: true } : { y: target, offsetY: offset, autoKill: true },
      duration,
      ease: "power3.inOut",
      overwrite: "auto",
      onComplete: () => resolve(),
      onInterrupt: () => resolve(),
    });
  });
}

/** Move focus to where the reader landed, so Tab continues from there. */
function focusLanding(el: HTMLElement) {
  if (!el.hasAttribute("tabindex") && el.tabIndex < 0) {
    el.setAttribute("tabindex", "-1");
    el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true });
  }
  el.focus({ preventScroll: true });
}

/**
 * If `href` points at the current page, scroll there in place and return
 * true, so the caller can cancel the route navigation. Otherwise do nothing
 * and return false.
 */
export function scrollInPlace(href: string): boolean {
  if (typeof window === "undefined") return false;
  let url: URL;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin || !samePath(url.pathname, window.location.pathname)) {
    return false;
  }
  // Same page, different query (e.g. a filter): that's a real navigation.
  if (url.search !== window.location.search) return false;

  const id = decodeURIComponent(url.hash.slice(1));
  if (id) {
    const el = document.getElementById(id);
    if (!el) return false;
    history.replaceState(history.state, "", `#${url.hash.slice(1)}`);
    void smoothScrollTo(el).then(() => focusLanding(el));
    return true;
  }

  if (window.location.hash) history.replaceState(history.state, "", url.pathname + url.search);
  void smoothScrollTo("top").then(() => {
    const main = document.querySelector("main");
    if (main instanceof HTMLElement) focusLanding(main);
  });
  return true;
}

/** `onClick` for a `<Link>`: glide in place when the target is on this page. */
export function handleInPageLinkClick(e: MouseEvent<HTMLAnchorElement>) {
  if (!isPlainClick(e)) return;
  if (scrollInPlace(e.currentTarget.getAttribute("href") ?? "")) e.preventDefault();
}
