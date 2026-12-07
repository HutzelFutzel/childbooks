"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { gsap, useGSAP } from "../lib/gsap";
import { ContactMascot } from "../contact/ContactMascot";
import { BotanicalSprig } from "./BotanicalSprigs";
import { ButtonLink } from "../components/Button";

/**
 * The 404: a storybook with a page torn out, and the page (number 404) drifting
 * away from it.
 *
 * The words and links never animate, so the way back is there at once. The
 * picture plays once (the page flies out along its dotted trail), then idles;
 * pointing at it sends the page for a little loop. Under
 * `prefers-reduced-motion` it is simply a still picture.
 */
export function LostPage({ mascotUrl }: { mascotUrl: string | null }) {
  const scene = useRef<HTMLDivElement>(null);
  const looping = useRef(false);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power3.out" } })
          .from("[data-lost-book]", { y: 24, duration: 0.8 }, 0)
          .from("[data-lost-mascot]", { y: 18, rotation: -5, transformOrigin: "50% 100%", duration: 0.9, ease: "back.out(1.6)" }, 0.15)
          .fromTo("[data-lost-trail]", { drawSVG: "0%" }, { drawSVG: "100%", duration: 1.5, ease: "power1.inOut" }, 0.3)
          .from("[data-lost-fly]", { x: -28, y: 140, scale: 0.5, opacity: 0, rotation: -60, transformOrigin: "50% 50%", duration: 1.6, ease: "power2.out" }, 0.3);
        // Separate elements, so the idle drift and the entrance never fight.
        gsap.to("[data-lost-drift]", { y: -10, rotation: 4, transformOrigin: "50% 50%", duration: 2.6, ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to("[data-lost-curl]", { opacity: 0.45, duration: 1.3, ease: "sine.inOut", yoyo: true, repeat: -1 });
      });
    },
    { scope: scene },
  );

  const flutter = contextSafe(() => {
    if (looping.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    looping.current = true;
    gsap
      .timeline({ onComplete: () => void (looping.current = false) })
      .to("[data-lost-loop]", { x: 18, y: -34, rotation: 200, transformOrigin: "50% 50%", duration: 0.55, ease: "power2.out" })
      .to("[data-lost-loop]", { x: 0, y: 0, rotation: 360, duration: 0.8, ease: "back.out(1.4)" })
      .set("[data-lost-loop]", { rotation: 0 });
  });

  return (
    <main className="overflow-x-clip">
      <div className="mx-auto grid max-w-6xl items-center gap-x-12 gap-y-10 px-6 pb-20 pt-28 sm:pt-36 lg:grid-cols-[1.05fr_1fr] lg:pb-28">
        <div>
          <p className="font-hand text-3xl font-semibold text-brand-600">Error 404</p>
          <h1 className="mt-3 font-editorial text-[2.75rem] font-semibold leading-[1.05] tracking-[-0.02em] text-balance text-ink-900 sm:text-6xl">
            This page slipped out of the book.
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-ink-600">
            The link may be old or mistyped. The rest of the story is still where you left it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
            <ButtonLink
              href="/"
              size="lg"
            >
              Back to the home page
              <ArrowRight aria-hidden className="size-4.5" />
            </ButtonLink>
            <Link
              href="/studio"
              className="inline-flex min-h-11 items-center rounded-sm font-semibold text-ink-800 underline decoration-brand-300 decoration-2 underline-offset-6 transition hover:decoration-brand-600 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-900"
            >
              Open my library
            </Link>
          </div>
          <p className="mt-8 text-sm text-ink-600">
            Think something&rsquo;s broken?{" "}
            <Link href="/contact" className="font-medium text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
              Tell us
            </Link>
            .
          </p>
        </div>

        <div ref={scene} aria-hidden onPointerEnter={flutter} className="relative mx-auto w-full max-w-[30rem]">
          <svg viewBox="0 0 520 440" fill="none" className="w-full overflow-visible">
            <ellipse cx="258" cy="392" rx="225" ry="20" fill="var(--color-ink-900)" opacity="0.07" />

            <g data-lost-book strokeLinejoin="round">
              {/* Cover, then the page block, then the two open pages */}
              <path d="M260 388C205 366 120 362 34 380L58 206C135 192 210 200 260 224C310 200 385 192 462 206L486 380C400 362 315 366 260 388Z" fill="var(--color-brand-600)" stroke="var(--color-ink-900)" strokeWidth="2.5" />
              <path d="M260 376C208 352 128 350 48 366L68 200C140 186 212 194 260 218C308 194 380 186 452 200L472 366C392 350 312 352 260 376Z" fill="var(--color-paper-400)" stroke="var(--color-ink-900)" strokeWidth="2" />
              <path d="M260 366C210 342 132 340 54 356L72 192C142 180 214 186 260 210Z" fill="var(--color-paper-50)" stroke="var(--color-ink-900)" strokeWidth="2" />
              <path d="M260 366C310 342 388 340 466 356L448 192C378 180 306 186 260 210Z" fill="var(--color-paper-200)" stroke="var(--color-ink-900)" strokeWidth="2" />
              {/* The words that are left */}
              <g stroke="var(--color-ink-300)" strokeWidth="4" strokeLinecap="round">
                <path d="M96 222C138 214 186 217 226 230" />
                <path d="M93 250C138 242 188 245 226 258" />
                <path d="M90 278C136 270 188 273 226 286" />
                <path d="M87 306C112 301 140 300 166 303" />
              </g>
              {/* The stub of the torn page */}
              <path d="M260 366C272 360 283 356 296 353L289 336L302 318L291 298L305 278L293 258L304 240L294 222L302 202L296 195C283 198 271 203 260 210Z" fill="var(--color-paper-50)" stroke="var(--color-ink-900)" strokeWidth="2" />
              {/* Where it used to be */}
              <path d="M318 214C354 208 390 208 428 214L440 332C404 326 362 327 326 333Z" stroke="var(--color-ink-300)" strokeWidth="2" strokeDasharray="3 8" strokeLinecap="round" />
            </g>

            {/* Dotted trail, revealed by drawing its mask */}
            <mask id="lost-trail" maskUnits="userSpaceOnUse" x="0" y="0" width="520" height="440">
              <path data-lost-trail d="M372 274C330 240 300 206 336 184C368 166 388 202 360 214C318 230 270 190 300 140" stroke="white" strokeWidth="12" strokeLinecap="round" />
            </mask>
            <path mask="url(#lost-trail)" d="M372 274C330 240 300 206 336 184C368 166 388 202 360 214C318 230 270 190 300 140" stroke="var(--color-brand-500)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 10" />

            {/* The page that got away */}
            <g data-lost-fly>
              <g data-lost-drift>
                <g data-lost-loop>
                  <g transform="rotate(9 300 78)">
                    <path d="M240 8C276 2 322 14 360 6L356 120L332 148C302 142 270 152 238 146C246 104 234 52 240 8Z" fill="var(--color-ink-900)" opacity="0.08" transform="translate(6 9)" />
                    <path d="M240 8C276 2 322 14 360 6L356 120L332 148C302 142 270 152 238 146C246 104 234 52 240 8Z" fill="var(--color-paper-50)" stroke="var(--color-ink-900)" strokeWidth="2" strokeLinejoin="round" />
                    <path d="M332 148C334 138 332 128 330 118C340 122 348 122 356 120Z" fill="var(--color-accent-200)" stroke="var(--color-ink-900)" strokeWidth="2" strokeLinejoin="round" />
                    <text x="299" y="84" textAnchor="middle" fontSize="50" fontWeight="600" fill="var(--color-brand-600)" style={{ fontFamily: "var(--font-editorial)" }}>
                      404
                    </text>
                    <path d="M264 106C278 102 290 110 304 106" stroke="var(--color-ink-300)" strokeWidth="3.5" strokeLinecap="round" />
                  </g>
                </g>
              </g>
              <g data-lost-curl stroke="var(--color-ink-400)" strokeWidth="2.2" strokeLinecap="round">
                <path d="M216 62C206 70 206 84 214 92" />
                <path d="M392 40C402 48 404 62 398 72" />
              </g>
            </g>
          </svg>
          <BotanicalSprig className="absolute bottom-[8%] right-[-1%] h-[24%] text-accent-600/70" />
          <div data-lost-mascot className="absolute bottom-[4%] left-[-3%]">
            <ContactMascot mascotUrl={mascotUrl} className="size-28 sm:size-36" />
          </div>
        </div>
      </div>
    </main>
  );
}
