"use client";

import { useRef } from "react";
import { gsap, useGSAP } from "@/ui/lib/gsap";

/**
 * The studio's waiting screen: an open storybook whose pages keep turning,
 * with a few sparkles drifting off it and a caption that settles in word by
 * word. Pure DOM + GSAP (no images), so it shows the instant the studio does.
 *
 * Reduced motion gets the same book, still, with the caption.
 */

const PAGES = 4;
const SPARKS = 6;
/** After this long the caption admits it's taking a while, so a slow load never looks frozen. */
const PATIENCE_MS = 6000;

interface Props {
  label: string;
}

export function StorybookLoader({ label }: Props) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        // Arrival: the book rises open out of a soft glow.
        const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
        intro
          .from(q("[data-glow]"), { scale: 0.6, opacity: 0, duration: 1.1 })
          .from(q("[data-book]"), { y: 26, rotateX: 38, opacity: 0, duration: 0.9 }, "<0.05")
          .from(q("[data-shadow]"), { scaleX: 0.4, opacity: 0, duration: 0.9 }, "<")
          .from(q("[data-word]"), { y: 14, opacity: 0, filter: "blur(6px)", stagger: 0.06, duration: 0.6 }, "<0.35");

        // Pages turn right to left, one after another, forever.
        const pages = q("[data-page]");
        const turning = gsap.timeline({ repeat: -1, delay: 0.7, repeatDelay: 0.35 });
        pages.forEach((page, i) => {
          turning.fromTo(
            page,
            { rotateY: 0, zIndex: PAGES - i },
            {
              rotateY: -180,
              duration: 1.15,
              ease: "power2.inOut",
              // A turned page lies on top of the left stack.
              onStart: () => gsap.set(page, { zIndex: PAGES + i }),
            },
            i * 0.42,
          );
        });
        // Reset the stack in one frame at the end of each pass, unseen under the last page.
        turning.set(pages, { rotateY: 0, clearProps: "zIndex" });

        // The page's shading follows the turn, so it reads as paper, not a card.
        q("[data-page-shade]").forEach((shade, i) => {
          turning.fromTo(shade, { opacity: 0 }, { opacity: 0.16, duration: 0.575, yoyo: true, repeat: 1, ease: "sine.inOut" }, i * 0.42);
        });

        // The whole book breathes a little.
        gsap.to(q("[data-book]"), { y: -6, duration: 2.2, ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to(q("[data-shadow]"), { scaleX: 0.88, opacity: 0.55, duration: 2.2, ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to(q("[data-glow]"), { scale: 1.08, opacity: 0.8, duration: 3, ease: "sine.inOut", yoyo: true, repeat: -1 });

        // Sparkles lift off the pages at random, each pass somewhere new.
        q("[data-spark]").forEach((spark, i) => {
          gsap
            .timeline({ repeat: -1, repeatRefresh: true, delay: 0.9 + i * 0.45, repeatDelay: gsap.utils.random(0.2, 1.2) })
            .fromTo(
              spark,
              {
                x: () => gsap.utils.random(-60, 60),
                y: () => gsap.utils.random(-6, 10),
                scale: 0,
                rotate: () => gsap.utils.random(-45, 45),
                opacity: 1,
              },
              {
                y: () => gsap.utils.random(-90, -55),
                x: "+=" + gsap.utils.random(-24, 24),
                scale: () => gsap.utils.random(0.6, 1.15),
                rotate: "+=120",
                duration: 1.6,
                ease: "power1.out",
              },
            )
            .to(spark, { opacity: 0, scale: 0, duration: 0.5, ease: "power2.in" }, "-=0.5");
        });

        // The trailing dots wait their turn.
        gsap.to(q("[data-dot]"), {
          opacity: 0.15,
          duration: 0.5,
          stagger: { each: 0.18, repeat: -1, yoyo: true },
          ease: "sine.inOut",
        });

        // A slow load swaps in a gentler second line rather than looking stuck.
        gsap.fromTo(
          q("[data-patience]"),
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, duration: 0.8, ease: "power2.out", delay: PATIENCE_MS / 1000 },
        );
      });

      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set(q("[data-patience]"), { opacity: 0 });
        gsap.to(q("[data-patience]"), { opacity: 1, duration: 0.01, delay: PATIENCE_MS / 1000 });
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  const words = label.replace(/[.…]+$/, "").split(" ");

  return (
    <div
      ref={root}
      className="flex flex-1 flex-col items-center justify-center px-6 select-none"
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="relative flex h-56 w-80 items-end justify-center" style={{ perspective: "1100px" }} aria-hidden>
        {/* Warm halo behind the book. */}
        <div
          data-glow
          className="absolute inset-x-2 -top-6 bottom-2 rounded-full opacity-70 blur-3xl"
          style={{
            background:
              "radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-300) 70%, transparent), color-mix(in srgb, var(--color-brand-200) 35%, transparent) 60%, transparent)",
          }}
        />

        {/* Shadow on the "table". */}
        <div
          data-shadow
          className="absolute bottom-0 h-4 w-60 rounded-[50%] opacity-70 blur-md"
          style={{ background: "color-mix(in srgb, var(--color-ink-900) 22%, transparent)" }}
        />

        {/* The book, tilted back so we look down onto its pages. */}
        <div data-book className="relative mb-4 h-36 w-64" style={{ transformStyle: "preserve-3d", transform: "rotateX(24deg)" }}>
          {/* Cover boards. */}
          <div
            className="absolute -inset-x-2 -inset-y-1.5 rounded-[10px]"
            style={{
              background: "linear-gradient(135deg, var(--color-brand-400), var(--color-brand-500))",
              boxShadow: "0 18px 30px -14px color-mix(in srgb, var(--color-brand-500) 70%, transparent)",
            }}
          />
          {/* Left stack of pages. */}
          <PageFace side="left" className="absolute inset-y-0 left-0 w-1/2" />
          {/* Right stack, underneath the turning pages. */}
          <PageFace side="right" className="absolute inset-y-0 right-0 w-1/2" />

          {/* Turning pages, hinged on the spine. */}
          {Array.from({ length: PAGES }, (_, i) => (
            <div
              key={i}
              data-page
              className="absolute inset-y-0 right-0 w-1/2"
              style={{ transformOrigin: "left center", transformStyle: "preserve-3d", zIndex: PAGES - i }}
            >
              <PageFace side="right" className="absolute inset-0 [backface-visibility:hidden]" />
              <PageFace
                side="left"
                className="absolute inset-0 [backface-visibility:hidden]"
                style={{ transform: "rotateY(180deg)" }}
              />
              <div data-page-shade className="pointer-events-none absolute inset-0 bg-ink-900 opacity-0" />
            </div>
          ))}

          {/* Spine crease. */}
          <div
            className="absolute inset-y-0 left-1/2 w-6 -translate-x-1/2"
            style={{
              background:
                "linear-gradient(90deg, transparent, color-mix(in srgb, var(--color-ink-900) 10%, transparent) 50%, transparent)",
              transform: "translateZ(1px)",
            }}
          />
        </div>

        {/* Sparkles rising from the pages. */}
        {Array.from({ length: SPARKS }, (_, i) => (
          <svg
            key={i}
            data-spark
            viewBox="0 0 24 24"
            className="absolute bottom-28 left-1/2 size-4 -ml-2 opacity-0"
            style={{ color: i % 3 === 0 ? "var(--color-ink-400)" : "var(--color-brand-400)" }}
          >
            <path
              fill="currentColor"
              d="M12 0c.6 5.6 3.4 9.4 12 12-8.6 2.6-11.4 6.4-12 12-.6-5.6-3.4-9.4-12-12 8.6-2.6 11.4-6.4 12-12Z"
            />
          </svg>
        ))}
      </div>

      <p className="mt-9 flex flex-wrap items-baseline justify-center gap-x-[0.28em] font-editorial text-xl font-medium tracking-[-0.01em] text-ink-900 sm:text-2xl">
        {words.map((word, i) => (
          <span key={`${word}-${i}`} data-word className="inline-block">
            {word}
          </span>
        ))}
        <span data-word className="-ml-[0.2em] inline-flex" aria-hidden>
          {[0, 1, 2].map((d) => (
            <span key={d} data-dot className="text-brand-500">
              .
            </span>
          ))}
        </span>
      </p>
      <p data-patience className="mt-2 h-5 text-sm text-ink-400 opacity-0">
        Still gathering your pages — thanks for your patience.
      </p>
    </div>
  );
}

function PageFace({
  side,
  className,
  style,
}: {
  side: "left" | "right";
  className?: string;
  style?: React.CSSProperties;
}) {
  const towardSpine = side === "left" ? "to left" : "to right";
  return (
    <div
      className={className}
      style={{
        ...style,
        borderRadius: side === "left" ? "6px 2px 2px 6px" : "2px 6px 6px 2px",
        background: `linear-gradient(${towardSpine}, #fffdf8 70%, #f1ebdf)`,
        boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--color-ink-900) 6%, transparent)",
      }}
    >
      {/* A few lines of "text". */}
      <div className={`absolute inset-y-4 flex flex-col gap-2 ${side === "left" ? "right-5 left-3.5" : "right-3.5 left-5"}`}>
        {[92, 78, 86, 60, 82, 40].map((w, i) => (
          <span
            key={i}
            className="h-[3px] rounded-full"
            style={{ width: `${w}%`, background: "color-mix(in srgb, var(--color-ink-400) 28%, transparent)" }}
          />
        ))}
      </div>
    </div>
  );
}
