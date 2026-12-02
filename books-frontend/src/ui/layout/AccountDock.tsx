"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, CircleHelp, LogIn, Sparkles, UserRound } from "lucide-react";
import { useAuthStore, userLabel } from "../../state/authStore";
import { useSparksStore } from "../../state/sparksStore";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { Skeleton } from "../components/Skeleton";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { useSmoothWidth } from "../lib/useSmoothWidth";
import { useImageActionRange } from "./SparkCost";
import { SparksBadge } from "./SparksBadge";
import { ContactDialog } from "../contact/ContactDialog";
import { dockDivider, dockItem, dockItemOpen, dockTrack } from "./chrome";
import { AccountMenu } from "./dock/AccountMenu";
import { HelpMenu } from "./dock/HelpMenu";
import { SparksMenu } from "./dock/SparksMenu";
import { panelSurface } from "./dock/panel";

type MenuId = "help" | "sparks" | "account";
const ORDER: MenuId[] = ["help", "sparks", "account"];
const PANEL_W = 288;
const GAP = 10;
const EDGE = 8;

/** First name, or the email's local part ("olive.otter"). */
function shortName(user: ReturnType<typeof useAuthStore.getState>["user"]): string {
  const name = user?.displayName?.trim();
  if (name) return name.split(/\s+/)[0];
  return user?.email?.split("@")[0] || userLabel(user);
}

/**
 * The right end of the app bar — and of the landing page's header once you
 * are signed in: everything about *you* rather than the book, in one capsule.
 *
 *   ?  Help      always first, so it never moves
 *   ✦  Sparks    violet, the AI currency (when the screen shows it)
 *      Account   your first name, or Sign in
 *
 * All three open ONE shared panel under the capsule (same paper, same head,
 * same rows — see `dock/panel.tsx`). While it is open, moving to a neighbour
 * swaps the content in place: the panel eases to the new height and its
 * notch glides under the new item (GSAP). Phones get the same content as a
 * bottom sheet.
 */
export function AccountDock({
  sparks = true,
  surface = "workspace",
  className,
}: {
  /** Show the Sparks item (economy on and the screen wants it). */
  sparks?: boolean;
  surface?: "workspace" | "marketing";
  className?: string;
}) {
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const watchSparks = useSparksStore((s) => s.watch);
  const balance = useSparksStore((s) => s.balance);
  const balanceLoading = useSparksStore((s) => s.loading);
  const page = useImageActionRange("pageIllustration");
  const signedIn = Boolean(user) && !user?.isAnonymous;
  const phone = useMediaQuery("(max-width: 639px)");
  const panelId = useId();

  const [open, setOpen] = useState<MenuId | null>(null);
  const [shown, setShown] = useState<MenuId | null>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  const dockRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const triggers = useRef<Partial<Record<MenuId, HTMLButtonElement | null>>>({});
  const live = useRef(false); // the panel is on screen (not closing)
  const previous = useRef<MenuId | null>(null);
  const viaKeyboard = useRef(false);

  const showSparks = sparks && accessLevel !== "loading";
  const outOf = !balanceLoading && balance <= 0;
  const low = outOf || (!balanceLoading && (page?.maxSparks ?? 0) > 0 && balance < (page?.maxSparks ?? 0));

  // The capsule eases to its new width when an item comes or goes (Sparks
  // arriving once the account is known, the name loading in) …
  useSmoothWidth(dockRef, rowRef);
  // … and a newly shown Sparks item fades up instead of popping in.
  useGSAP(
    () => {
      if (!showSparks || prefersReducedMotion()) return;
      gsap.from("[data-dock-sparks]", { autoAlpha: 0, scale: 0.9, duration: 0.35, delay: 0.1, ease: "power2.out", clearProps: "all" });
    },
    { dependencies: [showSparks], scope: dockRef },
  );

  // The landing page has no workspace shell to start the Sparks listener.
  useEffect(() => {
    if (surface === "marketing" && showSparks && signedIn) watchSparks();
  }, [surface, showSparks, signedIn, watchSparks]);

  // Glint the ✦ when Sparks arrive (never on spends).
  const [glint, setGlint] = useState(0);
  const lastBalance = useRef<number | null>(null);
  useEffect(() => {
    if (lastBalance.current !== null && balance > lastBalance.current) setGlint((g) => g + 1);
    lastBalance.current = balance;
  }, [balance]);

  const close = () => setOpen(null);
  const toggle = (id: MenuId) => setOpen((current) => (current === id ? null : id));

  // Opening shows the content at once; closing animates out, then unmounts.
  useEffect(() => {
    if (open) {
      setShown(open);
      return;
    }
    if (!shown) return;
    live.current = false;
    const panel = panelRef.current;
    const done = () => {
      setShown(null);
      previous.current = null;
    };
    if (!panel || prefersReducedMotion()) return done();
    gsap.killTweensOf(panel);
    gsap.to(panel, {
      ...(phone ? { yPercent: 100 } : { autoAlpha: 0, y: -6, scale: 0.98 }),
      duration: phone ? 0.24 : 0.16,
      ease: "power2.in",
      onComplete: done,
    });
    if (scrimRef.current) gsap.to(scrimRef.current, { autoAlpha: 0, duration: 0.2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const place = () => {
    const dock = dockRef.current;
    if (!dock) return null;
    if (phone) {
      setStyle({ position: "fixed", left: 0, right: 0, bottom: 0 });
      return null;
    }
    const rect = dock.getBoundingClientRect();
    const right = Math.max(EDGE, window.innerWidth - rect.right);
    const left = Math.max(EDGE, window.innerWidth - right - PANEL_W);
    setStyle({ position: "fixed", top: rect.bottom + GAP, left, width: PANEL_W });
    return left;
  };

  const caretX = (id: MenuId, left: number | null) => {
    const t = triggers.current[id];
    if (!t || left === null) return 0;
    const r = t.getBoundingClientRect();
    return Math.min(PANEL_W - 22, Math.max(14, r.left + r.width / 2 - left)) - 6;
  };

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!shown || !panel) return;
    const left = place();
    const reduce = prefersReducedMotion();
    const x = caretX(shown, left ?? (typeof style.left === "number" ? style.left : null));

    if (!live.current) {
      // Fresh open.
      live.current = true;
      gsap.killTweensOf(panel);
      if (caretRef.current) gsap.set(caretRef.current, { x });
      if (reduce) gsap.set(panel, { autoAlpha: 1, y: 0, yPercent: 0, scale: 1 });
      else if (phone) gsap.fromTo(panel, { yPercent: 100, autoAlpha: 1 }, { yPercent: 0, duration: 0.36, ease: "power3.out" });
      else
        gsap.fromTo(
          panel,
          { autoAlpha: 0, y: -8, scale: 0.97 },
          { autoAlpha: 1, y: 0, scale: 1, duration: 0.3, ease: "power3.out" },
        );
      if (scrimRef.current) gsap.fromTo(scrimRef.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25 });
      if (viaKeyboard.current) {
        requestAnimationFrame(() =>
          panel.querySelector<HTMLElement>("a[href], button:not(:disabled)")?.focus(),
        );
      }
    } else if (previous.current && previous.current !== shown) {
      // Swap in place: ease to the new height, slide the new content in from
      // the side it came from, glide the notch under the new item.
      const body = bodyRef.current ?? panel;
      const from = body.offsetHeight;
      gsap.killTweensOf(body, "height");
      gsap.set(body, { clearProps: "height" });
      const to = body.offsetHeight;
      const dir = ORDER.indexOf(shown) > ORDER.indexOf(previous.current) ? 1 : -1;
      if (!reduce) {
        gsap.fromTo(body, { height: from }, { height: to, duration: 0.32, ease: "power3.inOut", clearProps: "height" });
        if (contentRef.current)
          gsap.fromTo(contentRef.current, { autoAlpha: 0, x: dir * 12 }, { autoAlpha: 1, x: 0, duration: 0.28, ease: "power2.out" });
        if (caretRef.current) gsap.to(caretRef.current, { x, duration: 0.32, ease: "power3.inOut" });
      } else if (caretRef.current) gsap.set(caretRef.current, { x });
    }
    previous.current = shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, phone]);

  // Dismiss: outside press, Escape, scrolling the page, resizing.
  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) =>
      t instanceof Node && (dockRef.current?.contains(t) || panelRef.current?.contains(t));
    const onDown = (e: PointerEvent) => {
      if (!inside(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      const id = open;
      close();
      requestAnimationFrame(() => triggers.current[id]?.focus());
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target)) close();
    };
    const onResize = () => place();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const triggerProps = (id: MenuId) => ({
    ref: (node: HTMLButtonElement | null) => {
      triggers.current[id] = node;
    },
    type: "button" as const,
    "aria-expanded": open === id,
    "aria-controls": open === id ? panelId : undefined,
    "aria-haspopup": "dialog" as const,
    onClick: (e: React.MouseEvent) => {
      viaKeyboard.current = e.detail === 0;
      toggle(id);
    },
    // While a panel is open, pointing at a neighbour switches to it.
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && open && open !== id) setOpen(id);
    },
  });

  return (
    <>
      <div ref={dockRef} className={cn(dockTrack, className)} role="group" aria-label="Help and your account">
        <span ref={rowRef} className="inline-flex shrink-0 items-center gap-px whitespace-nowrap">
        <button
          {...triggerProps("help")}
          aria-label="Help"
          title="Help"
          className={cn(dockItem, "w-8 justify-center px-0 text-ink-500", open === "help" && dockItemOpen)}
        >
          <CircleHelp aria-hidden className="size-4.5" />
        </button>

        {showSparks && (
          <>
            <span aria-hidden className={dockDivider} />
            <button
              {...triggerProps("sparks")}
              data-dock-sparks
              title={low ? "Your Sparks are running low" : "Your Sparks"}
              className={cn(
                dockItem,
                open === "sparks" && dockItemOpen,
                low && "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100",
              )}
            >
              <span className="sr-only">Sparks balance:</span>
              <Sparkles
                key={glint}
                aria-hidden
                className={cn("size-4", low ? "text-amber-600" : "text-magic-500", glint > 0 && "animate-glint")}
              />
              {balanceLoading ? (
                <Skeleton className="h-4 w-7" rounded="full" />
              ) : (
                <AnimatedNumber value={balance} className="tabular-nums" />
              )}
            </button>
          </>
        )}

        <span aria-hidden className={dockDivider} />
        {!ready ? (
          <span className="mx-0.5 h-7 w-16 animate-pulse rounded-full bg-white/70" />
        ) : signedIn ? (
          <button
            {...triggerProps("account")}
            className={cn(dockItem, "pl-3 pr-2 max-md:w-9 max-md:justify-center max-md:px-0", open === "account" && dockItemOpen)}
          >
            <UserRound aria-hidden className="size-4 text-ink-500 md:hidden" />
            <span className="hidden max-w-32 truncate md:inline">{shortName(user)}</span>
            <span className="sr-only md:hidden">Account</span>
            <ChevronDown
              aria-hidden
              className={cn(
                "hidden size-3.5 text-ink-400 transition-transform duration-300 md:block",
                open === "account" && "rotate-180 text-ink-700",
              )}
            />
          </button>
        ) : (
          <button type="button" onClick={() => openAuthDialog()} className={cn(dockItem, "pr-3")}>
            <LogIn aria-hidden className="size-4 text-ink-400" />
            Sign in
          </button>
        )}
        </span>
      </div>

      {/* The wallet dialog (packs, gifts) and its automatic openings. */}
      {showSparks && <SparksBadge walletOnly />}
      {/* The workspace shells mount the contact form themselves; the landing page doesn't. */}
      {surface === "marketing" && <ContactDialog />}

      {shown &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            {phone && (
              <div
                ref={scrimRef}
                aria-hidden
                className="fixed inset-0 z-[99] bg-ink-900/35 opacity-0"
                onPointerDown={close}
              />
            )}
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label={shown === "help" ? "Help" : shown === "sparks" ? "Sparks" : "Account"}
              style={style}
              className="invisible z-[100] opacity-0"
            >
              {!phone && (
                <span
                  ref={caretRef}
                  aria-hidden
                  className="absolute -top-[5px] left-0 z-10 size-3 rotate-45 rounded-tl-[3px] border-l border-t border-ink-900/12 bg-canvas"
                />
              )}
              <div
                ref={bodyRef}
                className={cn(
                  "overflow-hidden",
                  panelSurface,
                  phone &&
                    "max-h-[85vh] overflow-y-auto rounded-b-none border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)]",
                )}
              >
                {phone && <span aria-hidden className="mx-auto mt-2 block h-1 w-9 rounded-full bg-ink-900/15" />}
                <div ref={contentRef}>
                  {shown === "help" && <HelpMenu close={close} workspace={surface === "workspace"} />}
                  {shown === "sparks" && <SparksMenu close={close} />}
                  {shown === "account" && <AccountMenu close={close} />}
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
