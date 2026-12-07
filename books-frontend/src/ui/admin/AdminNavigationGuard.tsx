"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { confirmLeave, hasUnsavedChanges, singleSaveAction, useUnsavedStore } from "./unsavedChanges";

/**
 * Protects unsaved drafts across the whole admin:
 *  - a capture-phase click listener stops any same-origin link from leaving
 *    the page until the admin confirms (runs before Next's `<Link>` handler),
 *  - `beforeunload` makes the browser warn on reload or tab close,
 *  - ⌘S / Ctrl+S runs the page's save when one editor offers it.
 */
export function AdminNavigationGuard() {
  const router = useRouter();
  const dirty = useUnsavedStore((s) => Object.keys(s.entries).length > 0);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!hasUnsavedChanges()) return;
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      if (anchor.dataset.skipUnsavedGuard !== undefined) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page, only the hash differs: not a navigation.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmLeave().then((ok) => {
        if (ok) router.push(`${url.pathname}${url.search}${url.hash}`);
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [router]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
      const save = singleSaveAction();
      if (!save) return;
      event.preventDefault();
      void save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return null;
}

/** `router.push` that first asks about unsaved changes. */
export async function guardedPush(router: { push: (href: string, opts?: { scroll?: boolean }) => void }, href: string) {
  if (await confirmLeave()) router.push(href, { scroll: false });
}
