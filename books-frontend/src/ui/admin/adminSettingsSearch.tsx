"use client";

/**
 * Settings-level search: ⌘K finds a field, section or heading by its visible
 * text ("VAT number", "Retry webhook") and opens its page with `?find=<text>`.
 * `FindOnPage` then scrolls that text into view and flashes it.
 *
 * The index is generated from the admin's source by
 * scripts/build-admin-search-index.mjs (CI checks it is current).
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Package, SlidersHorizontal, UserSearch } from "lucide-react";
import { toast } from "sonner";
import { ADMIN_SEARCH_INDEX } from "./adminSearchIndex.generated";
import { viewForPath } from "./adminRoutes";
import type { PaletteItem } from "./CommandPalette";
import { scrollToElement } from "./adminMotion";

export const FIND_PARAM = "find";

/** A ⌘K source over every indexed setting on the pages this admin can open. */
export function useSettingsSource(canOpenHref: (href: string) => boolean): (query: string) => PaletteItem[] {
  const entries = useMemo(
    () =>
      ADMIN_SEARCH_INDEX.filter(([, href]) => canOpenHref(href)).map(([text, href]) => {
        const view = viewForPath(href);
        const where = view
          ? [view.area.label, view.page.label, view.page.views.length > 1 ? view.view.label : null]
              .filter(Boolean)
              .join(" › ")
          : href;
        return { text, lower: text.toLowerCase(), href, where };
      }),
    [canOpenHref],
  );

  return useCallback(
    (query: string) => {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      if (terms.length === 0 || query.trim().length < 3) return [];
      const items: PaletteItem[] = [];
      for (const e of entries) {
        if (!terms.every((t) => e.lower.includes(t))) continue;
        items.push({
          id: `setting:${e.href}:${e.text}`,
          group: "Settings",
          label: e.text,
          hint: e.where,
          icon: <SlidersHorizontal className="size-3.5" />,
          href: `${e.href}?${FIND_PARAM}=${encodeURIComponent(e.text)}`,
        });
        if (items.length >= 40) break;
      }
      return items;
    },
    [entries],
  );
}

/**
 * Record search: hand the query to the page that can search it — users by
 * email or name, a print order by its id — instead of only searching names of
 * pages.
 */
export function useRecordSource(canOpenHref: (href: string) => boolean): (query: string) => PaletteItem[] {
  return useCallback(
    (query: string) => {
      const q = query.trim();
      if (q.length < 3) return [];
      const items: PaletteItem[] = [];
      const usersHref = "/admin/customers/users";
      if (canOpenHref(usersHref)) {
        items.push({
          id: "record:users",
          group: "Records",
          label: `Find users matching “${q}”`,
          hint: "Customers › Users",
          icon: <UserSearch className="size-3.5" />,
          href: `${usersHref}?search=${encodeURIComponent(q)}`,
        });
      }
      // Order ids are one token with digits in them ("ord_8F2k…", "1042-77").
      const ordersHref = "/admin/orders/print-orders";
      if (canOpenHref(ordersHref) && /^[\w-]{6,}$/.test(q) && /\d/.test(q)) {
        items.push({
          id: "record:order",
          group: "Records",
          label: `Open print order “${q}”`,
          hint: "Orders › Print orders",
          icon: <Package className="size-3.5" />,
          href: `${ordersHref}?order=${encodeURIComponent(q)}`,
        });
      }
      return items;
    },
    [canOpenHref],
  );
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function locate(root: HTMLElement, text: string): HTMLElement | null {
  const want = norm(text);
  let partial: HTMLElement | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = norm(node.nodeValue ?? "");
    if (!value) continue;
    const el = node.parentElement;
    if (!el || el.closest("[aria-hidden=true]") || el.offsetParent === null) continue;
    if (value === want) return el;
    if (!partial && value.includes(want)) partial = el;
  }
  if (partial) return partial;
  // Icon buttons carry their text as a tooltip or accessible name.
  const escaped = typeof CSS !== "undefined" ? CSS.escape(text) : text;
  return root.querySelector<HTMLElement>(`[title="${escaped}"], [aria-label="${escaped}"]`);
}

/**
 * When the URL carries `?find=`, wait for the page to render that text, bring
 * it into view and flash it, then drop the parameter so a reload doesn't
 * flash again.
 */
export function FindOnPage({ container }: { container: React.RefObject<HTMLElement | null> }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const find = params.get(FIND_PARAM);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    const root = container.current;
    if (!find || !root) return;
    const key = `${pathname}?${find}`;
    if (handled.current === key) return;
    handled.current = key;

    const clearParam = () => {
      const next = new URLSearchParams(window.location.search);
      next.delete(FIND_PARAM);
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    };

    let done = false;
    const tryFind = () => {
      if (done) return;
      const el = locate(root, find);
      if (!el) return;
      done = true;
      observer.disconnect();
      window.clearTimeout(giveUp);
      // Glide the page to the field, then flash it once it is in view.
      scrollToElement(root, el, () => {
        el.classList.add("admin-find-flash");
        window.setTimeout(() => el.classList.remove("admin-find-flash"), 2600);
      });
      clearParam();
    };
    const observer = new MutationObserver(tryFind);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    // Pages load their data after mounting; give them a few seconds.
    const giveUp = window.setTimeout(() => {
      if (done) return;
      done = true;
      observer.disconnect();
      toast.info(`“${find}” lives on this page, inside a section, tab or item that is closed right now.`);
      clearParam();
    }, 6000);
    tryFind();
    return () => {
      observer.disconnect();
      window.clearTimeout(giveUp);
    };
  }, [container, find, pathname, router]);

  return null;
}
