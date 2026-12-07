"use client";

/**
 * Visual pieces shared by the checkout stage and its two screens (print and
 * ebook): the drawn checkmark, the spot-lit cover plinth, the ticket
 * perforation, the storybook section numerals and the total's glow. All motion
 * is GSAP and skipped under `prefers-reduced-motion`.
 */
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/600-italic.css";
import "@fontsource/caveat/600.css";
import { useRef, type ReactNode } from "react";
import type { PageDesign } from "../../core/types";
import type { BlobSize } from "../../core/storage/blobVariants";
import { CompositedPage, pageDesignHasContent } from "../design/CompositedPage";
import { useBlobUrlState } from "../hooks/useBlobUrl";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";


/**
 * A checkmark that draws itself in when it appears — for steps the customer
 * has just finished, so "done" is something that happens, not a state.
 */
export function DrawnCheck({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("path", { drawSVG: "0%", duration: 0.45, ease: "power2.out" });
    },
    { scope: ref },
  );
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The spot-lit plinth the book sits on in the summary: soft colour behind it,
 * a few twinkles, and a cover that leans gently toward the pointer.
 */
export function CoverStage({ children, className }: { children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const box = root.current;
      const el = tilt.current;
      if (!box || !el || prefersReducedMotion()) return;
      gsap.to("[data-twinkle]", {
        scale: 1.25,
        autoAlpha: 0.35,
        duration: 1.6,
        ease: "sine.inOut",
        stagger: { each: 0.5, repeat: -1, yoyo: true },
      });
      gsap.to("[data-float]", { y: -6, duration: 2.8, ease: "sine.inOut", repeat: -1, yoyo: true });
      if (!window.matchMedia("(hover: hover)").matches) return;
      const rx = gsap.quickTo(el, "rotationX", { duration: 0.7, ease: "power3.out" });
      const ry = gsap.quickTo(el, "rotationY", { duration: 0.7, ease: "power3.out" });
      const move = (e: PointerEvent) => {
        const r = box.getBoundingClientRect();
        ry(((e.clientX - r.left) / r.width - 0.5) * 16);
        rx(-((e.clientY - r.top) / r.height - 0.5) * 12);
      };
      const reset = () => {
        rx(0);
        ry(0);
      };
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerleave", reset);
      return () => {
        box.removeEventListener("pointermove", move);
        box.removeEventListener("pointerleave", reset);
      };
    },
    { scope: root },
  );
  return (
    <div
      ref={root}
      className={cn(
        "relative isolate overflow-hidden bg-linear-to-b from-brand-50 via-paper-100 to-white",
        className,
      )}
    >
      <div aria-hidden className="bg-grid absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <div aria-hidden className="absolute -left-10 top-6 size-40 rounded-full bg-accent-200/50 blur-3xl" />
      <div aria-hidden className="absolute -right-8 bottom-0 size-44 rounded-full bg-brand-200/50 blur-3xl" />
      <Twinkle className="left-[14%] top-[18%] size-3 text-accent-400" />
      <Twinkle className="right-[16%] top-[30%] size-2.5 text-brand-400" />
      <Twinkle className="bottom-[22%] left-[22%] size-2 text-magic-400" />
      <div className="relative" style={{ perspective: 900 }}>
        <div data-float>
          <div ref={tilt} style={{ transformStyle: "preserve-3d" }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

function Twinkle({ className }: { className: string }) {
  return (
    <svg data-twinkle viewBox="0 0 24 24" aria-hidden className={cn("absolute", className)}>
      <path d="M12 0c.6 6.4 5.6 11.4 12 12-6.4.6-11.4 5.6-12 12-.6-6.4-5.6-11.4-12-12C6.4 11.4 11.4 6.4 12 0z" fill="currentColor" />
    </svg>
  );
}

/**
 * The perforation of a ticket: where the "what you're getting" half of the
 * summary tears off from the "what you pay" half.
 */
export function TearLine({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative -mx-5 my-1 h-5", className)}>
      <span className="absolute -left-2.5 top-0 size-5 rounded-full bg-canvas ring-1 ring-inset ring-ink-100 [clip-path:inset(0_0_0_50%)]" />
      <span className="absolute -right-2.5 top-0 size-5 rounded-full bg-canvas ring-1 ring-inset ring-ink-100 [clip-path:inset(0_50%_0_0)]" />
      <span className="absolute inset-x-5 top-1/2 border-t-2 border-dashed border-ink-100" />
    </div>
  );
}

/** Numbered section mark in the storybook serif: "01", "02". */
export function SectionNumeral({ n, done }: { n: number; done?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-2xl font-editorial text-lg font-semibold italic transition-colors duration-500",
        done ? "bg-brand-500 text-white shadow-soft" : "bg-paper-200 text-ink-700 ring-1 ring-inset ring-paper-400",
      )}
    >
      {done ? <DrawnCheck className="size-5" /> : String(n).padStart(2, "0")}
    </span>
  );
}

/**
 * Wraps a total so a change to it is noticed: a warm glow behind the figure and
 * a small bump, after the digits themselves have rolled to the new amount.
 */
export function PricePulse({ value, children, className }: { value: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useRef<number | null>(null);
  useGSAP(
    () => {
      const before = seen.current;
      seen.current = value;
      if (before == null || before === value || prefersReducedMotion() || !ref.current) return;
      gsap
        .timeline()
        .fromTo(
          ref.current,
          { backgroundColor: "color-mix(in srgb, var(--color-accent-200) 70%, transparent)", scale: 1.06 },
          { backgroundColor: "rgba(255,255,255,0)", scale: 1, duration: 0.9, ease: "power2.out", clearProps: "backgroundColor,transform" },
        );
    },
    { dependencies: [value] },
  );
  return (
    <span ref={ref} className={cn("-mx-1.5 inline-block rounded-lg px-1.5", className)}>
      {children}
    </span>
  );
}

/**
 * The cover as it appears on a screen: flat, edge to edge, no boards — for the
 * tablet in the digital-edition stage.
 */
export function FlatCover({
  blobId,
  pageDesign,
  aspect,
  width,
  title,
}: {
  blobId?: string;
  pageDesign?: PageDesign;
  aspect: number;
  width: number;
  title?: string;
}) {
  const height = width / aspect;
  const size: BlobSize = width <= 200 ? "thumb" : "web";
  const { url, status } = useBlobUrlState(blobId, size);
  const loading = Boolean(blobId) && status === "loading";
  return (
    <div className="relative overflow-hidden bg-brand-100" style={{ width, height }}>
      {pageDesign && pageDesignHasContent(pageDesign) ? (
        <CompositedPage
          pageDesign={pageDesign}
          surfaceWidthPx={width}
          surfaceHeightPx={height}
          illustrationBlobId={blobId}
          illustrationUrl={loading ? null : url}
          illustrationSize={size}
          illustrationFocus={{ x: 0.5, y: 0 }}
        />
      ) : loading ? (
        <div className="shimmer size-full" aria-hidden />
      ) : url ? (
        <img src={url} alt="Front cover" className="size-full object-cover" style={{ objectPosition: "50% 0%" }} />
      ) : (
        <div className="flex size-full items-center justify-center bg-linear-to-br from-brand-400 to-brand-700 p-4 text-center">
          <span className="font-editorial text-lg font-semibold leading-tight text-white">{title || "Your story"}</span>
        </div>
      )}
    </div>
  );
}
