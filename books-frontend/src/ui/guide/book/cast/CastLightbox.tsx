"use client";

/**
 * Someone's portrait as large as the screen allows. It grows out of the stage
 * portrait and shrinks back into it, and steps to the next person with the
 * arrows, the arrow keys or a swipe. Stepping also brings that person on stage,
 * so closing lands where the reader left off.
 */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PORTRAIT_ASPECT } from "../../../../core/guide/portraitFrame";
import { isPerson } from "../../../../core/story/castKinds";
import type { Project, StoryCastMember } from "../../../../core/types";
import { useDialogFocus } from "../../../lib/dialogFocus";
import { Flip, Observer, gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT } from "../../motion";
import { AgeMark, CAST_EASE, MaskedWords, useCastPortrait } from "./castParts";

export function CastLightbox({
  project,
  members,
  activeId,
  origin,
  onStep,
  onClose,
}: {
  project: Project;
  /** Everyone with a portrait, in cast order. */
  members: StoryCastMember[];
  activeId: string;
  /** The stage portrait this grows out of and shrinks back into. */
  origin: () => HTMLElement | null;
  onStep: (id: string) => void;
  onClose: () => void;
}) {
  const t = useGuideT("plate");
  const sheet = useGuideT("sheet");
  const root = useRef<HTMLDivElement>(null);
  const panel = useDialogFocus<HTMLDivElement>(true);
  const direction = useRef<-1 | 1>(1);
  const closing = useRef(false);
  const shownId = useRef(activeId);
  const at = Math.max(0, members.findIndex((member) => member.id === activeId));
  const member = members[at];

  const { contextSafe } = useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const frame = el.querySelector<HTMLElement>("[data-light-frame]");
      const backdrop = el.querySelector<HTMLElement>("[data-light-backdrop]");
      const chrome = el.querySelectorAll<HTMLElement>("[data-light-chrome]");
      const from = origin();
      if (prefersReducedMotion() || !frame || !from) {
        gsap.fromTo([backdrop, frame, ...chrome], { autoAlpha: 0 }, { autoAlpha: 1, duration: DURATION.base });
        return;
      }
      gsap.set(from, { autoAlpha: 0 });
      const tl = gsap.timeline();
      tl.from(backdrop, { autoAlpha: 0, duration: DURATION.slow, ease: GSAP_EASE }, 0)
        .from(frame, { ...Flip.fit(frame, from, { scale: true, getVars: true }), duration: DURATION.travel, ease: CAST_EASE.travel }, 0)
        // fromTo, not from: the buttons' own CSS transitions would otherwise be read as their resting state.
        .fromTo(chrome, { y: 18, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: DURATION.slow, stagger: 0.06, ease: CAST_EASE.land }, 0.35)
        .from(el.querySelectorAll("[data-light-name] [data-word]"), { yPercent: 115, duration: DURATION.slow, stagger: 0.06, ease: CAST_EASE.land }, 0.4);
      // If the stage portrait is still hidden when this closes some other way, show it again.
      return () => gsap.set(from, { clearProps: "opacity,visibility" });
    },
    { scope: root },
  );

  // Stepping: the next portrait slides in from the side it came from.
  useGSAP(
    () => {
      if (shownId.current === activeId) return;
      shownId.current = activeId;
      if (prefersReducedMotion()) return;
      const el = root.current;
      const art = el?.querySelector<HTMLElement>("[data-light-art]");
      const words = el?.querySelectorAll<HTMLElement>("[data-light-name] [data-word]") ?? [];
      if (!art) return;
      gsap.fromTo(art, { xPercent: direction.current * 12, autoAlpha: 0, scale: 1.04 }, { xPercent: 0, autoAlpha: 1, scale: 1, duration: DURATION.slow, ease: CAST_EASE.land });
      gsap.from(words, { yPercent: 115, duration: DURATION.slow, stagger: 0.05, ease: CAST_EASE.land });
    },
    { dependencies: [activeId], scope: root },
  );

  const close = contextSafe(() => {
    if (closing.current) return;
    closing.current = true;
    const el = root.current;
    const frame = el?.querySelector<HTMLElement>("[data-light-frame]");
    const to = origin();
    if (!el || !frame || !to || prefersReducedMotion()) {
      onClose();
      return;
    }
    gsap.set(to, { autoAlpha: 0 });
    gsap
      .timeline({
        onComplete: () => {
          gsap.set(to, { clearProps: "opacity,visibility" });
          onClose();
        },
      })
      .to(el.querySelectorAll("[data-light-chrome]"), { autoAlpha: 0, y: 10, duration: DURATION.fast, ease: CAST_EASE.leave }, 0)
      .to(el.querySelector("[data-light-backdrop]"), { autoAlpha: 0, duration: DURATION.slow, ease: GSAP_EASE_EXIT }, 0.05)
      .to(frame, { ...Flip.fit(frame, to, { scale: true, getVars: true }), duration: DURATION.travel, ease: CAST_EASE.travel }, 0);
  });

  const step = (delta: -1 | 1) => {
    if (members.length < 2) return;
    direction.current = delta;
    onStep(members[(at + delta + members.length) % members.length]!.id);
  };
  const stepRef = useRef(step);
  stepRef.current = step;
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key === "ArrowLeft") stepRef.current(-1);
      if (event.key === "ArrowRight") stepRef.current(1);
    };
    window.addEventListener("keydown", onKeyDown);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, []);

  // A swipe on a touch screen steps too.
  useEffect(() => {
    const target = root.current?.querySelector("[data-light-frame]");
    if (!target) return;
    const observer = Observer.create({
      target,
      type: "touch",
      tolerance: 40,
      dragMinimum: 6,
      onLeft: () => stepRef.current(1),
      onRight: () => stepRef.current(-1),
    });
    return () => observer.kill();
  }, []);

  if (typeof document === "undefined" || !member) return null;

  return createPortal(
    <div ref={root} className="fixed inset-0 z-50">
      <div
        data-light-backdrop
        className="absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_35%,rgb(54_58_97/0.92),rgb(20_22_58/0.97))] backdrop-blur-xl"
        onClick={close}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={member.name.trim()}
        tabIndex={-1}
        className="pointer-events-none relative flex size-full flex-col items-center justify-center gap-6 p-6 focus:outline-none"
      >
        <div
          data-light-frame
          className="pointer-events-auto relative overflow-hidden rounded-[32px] bg-ink-800 shadow-[0_50px_120px_-30px_rgb(0_0_0/0.7)] ring-1 ring-white/10"
          style={{
            aspectRatio: PORTRAIT_ASPECT,
            height: `min(66vh, calc((100vw - 3rem) / ${PORTRAIT_ASPECT}))`,
          }}
        >
          <LightArt key={member.id} project={project} member={member} />
        </div>

        <div data-light-chrome className="pointer-events-auto flex flex-col items-center gap-3 text-center">
          <h2 data-light-name className="font-editorial text-4xl leading-none font-normal tracking-[-0.02em] text-white sm:text-5xl">
            <MaskedWords key={member.id} text={member.name.trim()} />
          </h2>
          <div className="flex items-center gap-4">
            {isPerson(member) && <AgeMark member={member} tone="light" />}
            {members.length > 1 && (
              <span className="text-xs font-medium tracking-[0.2em] text-white/50 tabular-nums">
                {at + 1} / {members.length}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          data-light-chrome
          onClick={close}
          aria-label={sheet("close")}
          className="pointer-events-auto absolute top-5 right-5 flex size-11 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="size-5" />
        </button>
        {members.length > 1 && (
          <>
            <StepButton label={t("previousPortrait")} side="left" onClick={() => step(-1)}>
              <ChevronLeft className="size-6" />
            </StepButton>
            <StepButton label={t("nextPortrait")} side="right" onClick={() => step(1)}>
              <ChevronRight className="size-6" />
            </StepButton>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function LightArt({ project, member }: { project: Project; member: StoryCastMember }) {
  const t = useGuideT("plate");
  const { url, name } = useCastPortrait(project, member);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      data-light-art
      src={url}
      alt={t("portraitAlt", { name })}
      draggable={false}
      className="size-full object-cover object-top select-none"
    />
  );
}

function StepButton({
  label,
  side,
  onClick,
  children,
}: {
  label: string;
  side: "left" | "right";
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-light-chrome
      onClick={onClick}
      aria-label={label}
      className={`pointer-events-auto absolute top-1/2 hidden size-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex ${side === "left" ? "left-5" : "right-5"}`}
    >
      {children}
    </button>
  );
}
