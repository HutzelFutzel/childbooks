"use client";

/**
 * The cast sheet: one person in the spotlight, everyone in a reel beneath.
 *
 * Picking someone in the reel brings them on stage (their portrait grows out
 * of the reel) and aims the chat at them, which a violet line drawn around the
 * portrait shows; the stage's button lets the chat go again. The portrait opens
 * as large as the screen allows. Names and ages are read here, not edited:
 * renaming and changing an age go through the chat, which carries them through
 * the book. Only someone nobody has named yet takes a name here.
 *
 * All motion is GSAP (see `ui/lib/gsap.ts`); with reduced motion everything
 * appears in place with a short fade.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { currentPortrait } from "../../../core/guide/portrait";
import { PORTRAIT_ASPECT } from "../../../core/guide/portraitFrame";
import { briefOf } from "../../../core/story/brief";
import type { Anchor, Project, StoryCastMember } from "../../../core/types";
import { useChatStudio } from "../../../state/chatStudio";
import { useJobsStore } from "../../../state/jobsStore";
import { Flip, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { addCastMember, removeCastMember } from "../bookActions";
import { useGuideT } from "../intl";
import { CastLightbox } from "./cast/CastLightbox";
import { CastReel } from "./cast/CastReel";
import { CastStage } from "./cast/CastStage";
import { CAST_EASE, castFlipId } from "./cast/castParts";

export function CastView({ project, locked }: { project: Project; locked: boolean }) {
  const chrome = useGuideT("chrome");
  const views = useGuideT("views");
  const cast = (briefOf(project.config).cast ?? []).filter((m) => m.name.trim() || !locked);
  const places = (project.anchors ?? []).filter((anchor) => anchor.include && anchor.type === "place");
  const portraits = cast.filter((member) => currentPortrait(project, member.id));
  const idsKey = cast.map((member) => member.id).join("|");

  const chip = useChatStudio((s) => s.chip);
  const setChip = useChatStudio((s) => s.setChip);
  const linkedId = chip?.kind === "person" && cast.some((m) => m.id === chip.castId) ? chip.castId : null;

  const [stageId, setStageId] = useState<string | null>(linkedId ?? cast[0]?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState(false);
  const staged = cast.find((member) => member.id === stageId) ?? cast[0] ?? null;
  const stagedAt = staged ? cast.indexOf(staged) : -1;

  const root = useRef<HTMLDivElement>(null);
  const reel = useRef<HTMLUListElement>(null);
  const stageFlip = useRef<Flip.FlipState | null>(null);
  const reelFlip = useRef<Flip.FlipState | null>(null);
  const seenIds = useRef<Set<string> | null>(null);

  // When the chat turns to someone (from the chat itself), they come on stage.
  useEffect(() => {
    if (!linkedId) return;
    setStageId((prev) => {
      if (prev !== linkedId) stageFlip.current = null;
      return linkedId;
    });
  }, [linkedId]);

  const reelItems = () => reel.current?.querySelectorAll<HTMLElement>("[data-reel-item]") ?? [];

  const { contextSafe } = useGSAP(
    () => {
      const items = [...reelItems()];
      const reduce = prefersReducedMotion();
      // First paint: the reel deals in after the stage.
      if (!seenIds.current) {
        seenIds.current = new Set(cast.map((member) => member.id));
        if (reduce) {
          gsap.from(items, { autoAlpha: 0, duration: 0.25 });
        } else {
          gsap.from(items, { y: 28, autoAlpha: 0, duration: 0.9, stagger: 0.06, delay: 0.25, ease: CAST_EASE.land });
          gsap.from(root.current!.querySelectorAll("[data-sheet-label]"), { autoAlpha: 0, y: 8, duration: 0.6, delay: 0.2, ease: CAST_EASE.land });
        }
        return;
      }
      // The cast changed: the others glide to their new places, a newcomer pops in.
      const pending = reelFlip.current;
      reelFlip.current = null;
      if (pending && !reduce) {
        Flip.from(pending, { targets: items, duration: 0.6, ease: "power3.inOut" });
      }
      const added = items.filter((item) => item.dataset.castId && !seenIds.current!.has(item.dataset.castId));
      if (added.length && !reduce) {
        gsap.from(added, { scale: 0.7, autoAlpha: 0, duration: 0.7, ease: "back.out(1.8)", delay: 0.1 });
      }
      seenIds.current = new Set(cast.map((member) => member.id));
    },
    { dependencies: [idsKey], scope: root },
  );

  // Read, not consumed: React's development double run plays the entrance twice and both need it.
  // Every other way onto the stage clears it first (see `stageWithoutFlip`).
  const takeFlip = useCallback(() => stageFlip.current, []);
  const stageWithoutFlip = (id: string | null) => {
    stageFlip.current = null;
    setStageId(id);
  };

  /** Bring someone on stage, growing their portrait out of the reel. */
  const show = (id: string) => {
    if (id === staged?.id) return;
    const thumb = reel.current?.querySelector<HTMLElement>(`[data-flip-id="${castFlipId(id)}"]`);
    stageFlip.current = thumb && !prefersReducedMotion() ? Flip.getState(thumb) : null;
    setStageId(id);
  };

  /** Aim the chat at someone; the cursor goes to the field too, except on a touch screen. */
  const link = (member: StoryCastMember) => {
    const name = member.name.trim();
    if (!name) return;
    setChip({ kind: "person", castId: member.id, name });
    if (typeof window !== "undefined" && !window.matchMedia("(pointer: coarse)").matches) {
      useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
    }
  };

  const pick = (member: StoryCastMember) => {
    if (member.id === linkedId) {
      setChip(null);
      return;
    }
    show(member.id);
    link(member);
  };

  const add = async () => {
    reelFlip.current = Flip.getState(reelItems());
    const id = await addCastMember();
    setFresh(id);
    stageWithoutFlip(id);
    // On a narrow pane the newcomer may be off to the right of the strip.
    requestAnimationFrame(() =>
      reel.current
        ?.querySelector(`[data-cast-id="${id}"]`)
        ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest", inline: "nearest" }),
    );
  };

  const remove = contextSafe(async (member: StoryCastMember) => {
    const stageEl = root.current?.querySelector<HTMLElement>("[data-stage]");
    const item = reel.current?.querySelector<HTMLElement>(`[data-cast-id="${member.id}"]`);
    if (!prefersReducedMotion()) {
      await gsap
        .timeline()
        .to(stageEl ?? [], { autoAlpha: 0, y: 16, duration: 0.28, ease: CAST_EASE.leave }, 0)
        .to(item ?? [], { autoAlpha: 0, scale: 0.8, duration: 0.28, ease: CAST_EASE.leave }, 0);
    }
    reelFlip.current = Flip.getState([...reelItems()].filter((el) => el !== item));
    const at = cast.findIndex((m) => m.id === member.id);
    const next = cast[at + 1] ?? cast[at - 1] ?? null;
    if (linkedId === member.id) setChip(null);
    stageWithoutFlip(next?.id ?? null);
    await removeCastMember(member.id);
    // If the book kept them after all, show them again.
    gsap.set([stageEl, item].filter(Boolean), { clearProps: "opacity,visibility,transform" });
  });

  const stagePortrait = useCallback(
    () => root.current?.querySelector<HTMLElement>("[data-stage-portrait]") ?? null,
    [],
  );

  return (
    <div ref={root} className="@container h-full overflow-y-auto overflow-x-hidden">
      <div className="relative mx-auto flex max-w-5xl flex-col gap-12 px-5 py-10 sm:px-8 @2xl:py-14">
        {staged ? (
          <CastStage
            key={staged.id}
            project={project}
            member={staged}
            index={stagedAt}
            total={cast.length}
            locked={locked}
            linked={staged.id === linkedId}
            autoFocus={fresh === staged.id}
            showHint={portraits.length > 0}
            takeFlip={takeFlip}
            onToggleChat={() => (staged.id === linkedId ? setChip(null) : link(staged))}
            onEnlarge={() => setLightbox(true)}
            onRemove={() => void remove(staged)}
          />
        ) : (
          !locked && <EmptyStage onAdd={() => void add()} />
        )}

        {cast.length > 0 && (
          <section aria-label={views("cast")}>
            <SheetLabel>
              {views("cast")}
              <span className="ml-2 text-ink-300 tabular-nums">{cast.length}</span>
            </SheetLabel>
            <CastReel
              ref={reel}
              project={project}
              cast={cast}
              stagedId={staged?.id ?? null}
              linkedId={linkedId}
              locked={locked}
              onPick={pick}
              onAdd={() => void add()}
            />
          </section>
        )}

        {places.length > 0 && (
          <section aria-label={chrome("places")}>
            <SheetLabel>{chrome("places")}</SheetLabel>
            <ul className="-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pt-3 pb-4 [scrollbar-width:none] sm:-mx-8 sm:px-8">
              {places.map((place) => (
                <PlaceCard key={place.id} place={place} />
              ))}
            </ul>
          </section>
        )}
      </div>

      {lightbox && staged && portraits.some((m) => m.id === staged.id) && (
        <CastLightbox
          project={project}
          members={portraits}
          activeId={staged.id}
          origin={stagePortrait}
          onStep={stageWithoutFlip}
          onClose={() => setLightbox(false)}
        />
      )}
    </div>
  );
}

function SheetLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3
      data-sheet-label
      className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-ink-400 after:h-px after:flex-1 after:bg-gradient-to-r after:from-ink-900/10 after:to-transparent"
    >
      <span>{children}</span>
    </h3>
  );
}

function EmptyStage({ onAdd }: { onAdd: () => void }) {
  const t = useGuideT("plate");
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.fromTo(
        root.current!.children,
        { y: 20, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: 0.9, stagger: 0.08, ease: CAST_EASE.land },
      );
      gsap.to(root.current!.querySelector("[data-empty-icon]"), {
        scale: 1.08,
        duration: 1.6,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
      });
    },
    { scope: root },
  );
  return (
    <div ref={root} className="flex flex-col items-center gap-6 py-6 text-center">
      <button
        type="button"
        onClick={onAdd}
        aria-label={t("addPerson")}
        className="group flex w-48 items-center justify-center rounded-[28px] border-[1.5px] border-dashed border-ink-200 bg-white/50 transition duration-300 hover:border-ink-400 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
        style={{ aspectRatio: PORTRAIT_ASPECT }}
      >
        <span
          data-empty-icon
          className="flex size-14 items-center justify-center rounded-full bg-ink-900 text-white shadow-[0_12px_30px_-12px_rgb(20_22_58/0.7)]"
        >
          <Plus className="size-6" aria-hidden />
        </span>
      </button>
      <h2 className="font-editorial text-4xl tracking-[-0.02em] text-ink-900">{t("emptyStage")}</h2>
      <p className="max-w-xs text-sm leading-relaxed text-ink-500">{t("emptyStageHint")}</p>
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink-900 px-5 text-sm font-semibold text-white shadow-[0_12px_30px_-14px_rgb(20_22_58/0.7)] transition hover:bg-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500 focus-visible:ring-offset-2"
      >
        <Plus className="size-4" aria-hidden />
        {t("addPerson")}
      </button>
    </div>
  );
}

/** A place as a postcard: its name set like a caption, its description beneath. */
function PlaceCard({ place }: { place: Anchor }) {
  const chrome = useGuideT("chrome");
  const active = useJobsStore((s) => s.activeUnitIds.has(place.id));
  return (
    <li
      className={cn(
        "relative w-64 shrink-0 snap-start overflow-hidden rounded-2xl bg-gradient-to-br from-white to-[#faf6ee] p-5 shadow-soft ring-1 transition",
        active ? "ring-magic-300" : "ring-ink-900/5",
      )}
    >
      {active && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 animate-[guide-sheen_2.4s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-magic-100/40 to-transparent motion-reduce:hidden"
        />
      )}
      {/* A postmark-like corner. */}
      <span aria-hidden className="absolute top-4 right-4 size-7 rounded-full border border-dashed border-ink-900/10" />
      <p className="relative pr-8 font-editorial text-xl leading-tight text-ink-900">{place.name}</p>
      {active && (
        <span className="relative mt-2 inline-flex items-center gap-1.5 rounded-full bg-magic-100/80 px-2.5 py-0.5 text-[11px] font-medium text-magic-700">
          <span className="size-1.5 animate-ping rounded-full bg-magic-500 motion-reduce:animate-none" aria-hidden />
          {chrome("preparingUnit")}
        </span>
      )}
      {place.description && (
        <p className="relative mt-2 line-clamp-4 text-sm leading-relaxed text-ink-500">{place.description}</p>
      )}
    </li>
  );
}
