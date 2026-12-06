"use client";

/**
 * Everyone in the book, small, in one row: a swipeable strip on a narrow pane
 * and a tidy grid on a wide one. Picking someone brings them on stage and aims
 * the chat at them; the last card adds someone new.
 */
import { forwardRef, useRef } from "react";
import { Plus, Sparkles } from "lucide-react";
import { PORTRAIT_ASPECT } from "../../../../core/guide/portraitFrame";
import { isPerson } from "../../../../core/story/castKinds";
import type { Project, StoryCastMember } from "../../../../core/types";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE } from "../../motion";
import { AgeShort, castFlipId, useCastPortrait, usePortraitPainting } from "./castParts";
import { HugoCanvas } from "../ArtSlot";
import { LookBadge } from "./LookSource";

export const CastReel = forwardRef<
  HTMLUListElement,
  {
    project: Project;
    cast: StoryCastMember[];
    stagedId: string | null;
    linkedId: string | null;
    locked: boolean;
    onPick: (member: StoryCastMember) => void;
    onAdd: () => void;
  }
>(function CastReel({ project, cast, stagedId, linkedId, locked, onPick, onAdd }, ref) {
  return (
    <ul
      ref={ref}
      className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pt-3 pb-4 [scrollbar-width:none] sm:-mx-8 sm:scroll-px-8 sm:px-8 @2xl:mx-0 @2xl:grid @2xl:grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] @2xl:gap-4 @2xl:overflow-visible @2xl:px-0"
    >
      {cast.map((member) => (
        <ReelCard
          key={member.id}
          project={project}
          member={member}
          staged={member.id === stagedId}
          linked={member.id === linkedId}
          onPick={() => onPick(member)}
        />
      ))}
      {!locked && <AddCard onAdd={onAdd} />}
    </ul>
  );
});

function ReelCard({
  project,
  member,
  staged,
  linked,
  onPick,
}: {
  project: Project;
  member: StoryCastMember;
  staged: boolean;
  linked: boolean;
  onPick: () => void;
}) {
  const t = useGuideT("plate");
  const item = useRef<HTMLLIElement>(null);
  const { url, name, working, preparing } = useCastPortrait(project, member);
  const painting = usePortraitPainting(member, Boolean(url), working, preparing);
  const chrome = useGuideT("chrome");
  const { contextSafe } = useGSAP({ scope: item });

  const lift = contextSafe((up: boolean) => {
    if (prefersReducedMotion() || !window.matchMedia("(pointer: fine)").matches) return;
    gsap.to(item.current!.querySelector("[data-reel-frame]"), { y: up ? -6 : 0, duration: DURATION.slow, ease: GSAP_EASE });
    gsap.to(item.current!.querySelector("[data-reel-art]"), { scale: up ? 1.07 : 1, duration: DURATION.slow, ease: GSAP_EASE });
  });

  return (
    <li ref={item} data-reel-item data-cast-id={member.id} data-edit={`${member.id}:cast`} className="w-28 shrink-0 snap-start @2xl:w-auto">
      <button
        type="button"
        onClick={onPick}
        onPointerEnter={() => lift(true)}
        onPointerLeave={() => lift(false)}
        aria-pressed={linked}
        aria-current={staged ? "true" : undefined}
        aria-label={name || t("name")}
        className="group/reel flex w-full flex-col gap-2 text-left focus-visible:outline-none"
      >
        <span
          data-reel-frame
          data-flip-id={castFlipId(member.id)}
          className={cn(
            "relative block w-full overflow-hidden rounded-2xl bg-gradient-to-b from-paper-200 to-paper-400 ring-1 transition-[box-shadow,outline-color] duration-300 group-focus-visible/reel:ring-2 group-focus-visible/reel:ring-ink-500",
            staged
              ? "shadow-[0_14px_30px_-16px_rgb(20_22_58/0.55)] ring-ink-900/10 outline-2 outline-offset-3 outline-ink-900"
              : "shadow-soft ring-ink-900/5 outline-2 outline-offset-3 outline-transparent",
            linked && "outline-magic-500",
          )}
          style={{ aspectRatio: PORTRAIT_ASPECT }}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img data-reel-art src={url} alt="" className="size-full object-cover object-top" />
          ) : (
            <span
              data-reel-art
              className="flex size-full items-center justify-center font-editorial text-4xl font-light text-ink-300"
            >
              {name.charAt(0).toUpperCase() || "?"}
            </span>
          )}
          {painting.show && (
            <HugoCanvas
              id={`reel-${member.id}`}
              kind={painting.kind}
              label={painting.kind === "failed" ? chrome("slotFailed") : chrome("slotDrawing")}
              arriving={painting.arriving}
              onArrived={painting.onArrived}
            />
          )}
          <LookBadge project={project} member={member} className="absolute top-2 left-2 z-10" />
          {working && url && (
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-magic-100/70">
              <span className="block h-full w-1/2 animate-[guide-sheen_1.6s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-magic-500 to-transparent motion-reduce:animate-none" />
            </span>
          )}
          {linked && (
            <span
              aria-hidden
              className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-gradient-to-br from-magic-500 to-magic-700 text-white shadow-[0_4px_12px_-4px_rgb(124_58_237/0.8)]"
            >
              <Sparkles className="size-3" />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col px-0.5">
          <span
            className={cn(
              "truncate font-editorial text-[15px] leading-tight transition-colors",
              staged ? "text-ink-900" : "text-ink-700 group-hover/reel:text-ink-900",
              !name && "italic text-ink-300",
            )}
          >
            {name || t("name")}
          </span>
          <span className="truncate text-xs text-ink-400">
            {isPerson(member) ? <AgeShort member={member} /> : member.species || " "}
            {linked && <span className="sr-only"> · {t("inChat")}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function AddCard({ onAdd }: { onAdd: () => void }) {
  const t = useGuideT("plate");
  const item = useRef<HTMLLIElement>(null);
  const { contextSafe } = useGSAP({ scope: item });
  const turn = contextSafe((on: boolean) => {
    if (prefersReducedMotion()) return;
    gsap.to(item.current!.querySelector("[data-add-icon]"), {
      rotate: on ? 90 : 0,
      scale: on ? 1.1 : 1,
      duration: DURATION.slow,
      ease: GSAP_EASE,
    });
  });
  return (
    <li ref={item} data-reel-item data-reel-add className="w-28 shrink-0 snap-start @2xl:w-auto">
      <button
        type="button"
        onClick={onAdd}
        onPointerEnter={() => turn(true)}
        onPointerLeave={() => turn(false)}
        onFocus={() => turn(true)}
        onBlur={() => turn(false)}
        className="group/add flex w-full flex-col gap-2 text-left focus-visible:outline-none"
      >
        <span
          className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-ink-200 bg-white/40 text-ink-400 transition duration-300 group-hover/add:border-ink-400 group-hover/add:bg-white group-hover/add:text-ink-800 group-focus-visible/add:ring-2 group-focus-visible/add:ring-ink-500"
          style={{ aspectRatio: PORTRAIT_ASPECT }}
        >
          <span
            data-add-icon
            className="flex size-10 items-center justify-center rounded-full bg-ink-900/[0.04] transition-colors group-hover/add:bg-ink-900 group-hover/add:text-white"
          >
            <Plus className="size-5" aria-hidden />
          </span>
        </span>
        <span className="px-0.5 text-sm font-medium text-ink-500 transition-colors group-hover/add:text-ink-900">
          {t("addPerson")}
        </span>
      </button>
    </li>
  );
}
