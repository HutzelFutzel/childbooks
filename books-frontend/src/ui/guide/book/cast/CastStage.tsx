"use client";

/**
 * The person in the spotlight: their portrait large, their name set like a
 * title, their age as a gallery label, and the one action that matters here,
 * talking about them in the chat. Renaming and changing an age still go
 * through the chat, which carries them through the book; only someone nobody
 * has named yet takes a name here.
 *
 * Arriving, the portrait grows out of its place in the reel (or is unveiled
 * from the top), the name rises word by word, and the rest follows.
 */
import { useRef, useState } from "react";
import { Maximize2, MessageCircle, Trash2, X } from "lucide-react";
import { lookSourceOf } from "../../../../core/guide/portrait";
import { PORTRAIT_ASPECT } from "../../../../core/guide/portraitFrame";
import { isPerson } from "../../../../core/story/castKinds";
import type { Project, StoryCastMember } from "../../../../core/types";
import { Flip, gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { renameCastMember, updateCastMember } from "../../bookActions";
import { useGuideT } from "../../intl";
import { UnitStatus } from "../UnitStatus";
import { HistoryPanel, historyCount } from "../history/PictureHistory";
import { VersionDeck, type DeckPreview } from "../history/VersionDeck";
import { hasPictureHistory } from "../../../../core/guide/changeLog";
import { useBlobUrl } from "../../../hooks/useBlobUrl";
import { AgeMark, CAST_EASE, MaskedWords, PlateInput, castFlipId, useCastPortrait, usePortraitPainting } from "./castParts";
import { HugoCanvas } from "../ArtSlot";
import { ChatRing } from "./ChatRing";
import { LookSourceRow } from "./LookSource";

const RADIUS = 28;

export function CastStage({
  project,
  member,
  index,
  total,
  locked,
  linked,
  autoFocus,
  showHint,
  takeFlip,
  onToggleChat,
  onEnlarge,
  onRemove,
}: {
  project: Project;
  member: StoryCastMember;
  index: number;
  total: number;
  locked: boolean;
  /** The chat is talking about this person. */
  linked: boolean;
  autoFocus: boolean;
  showHint: boolean;
  /** Where the portrait was before it came on stage (its place in the reel), taken once. */
  takeFlip: () => Flip.FlipState | null;
  onToggleChat: () => void;
  onEnlarge: () => void;
  onRemove: () => void;
}) {
  const t = useGuideT("plate");
  const root = useRef<HTMLDivElement>(null);
  const { url, name, characterAnchorId, working, preparing, stale } = useCastPortrait(project, member);
  const [nameProblem, setNameProblem] = useState<"taken" | "busy" | "unknown" | null>(null);
  const [preview, setPreview] = useState<DeckPreview | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const previewUrl = useBlobUrl(preview?.blobId);
  const target = { kind: "person" as const, castId: member.id, name };
  const showHistory = hasPictureHistory(project, target);
  const shownUrl = useRef(url);
  const mountedAt = useRef(0);
  const fine = useRef(false);

  const painting = usePortraitPainting(member, Boolean(url), working, preparing);
  const source = lookSourceOf(member);
  const drawingTitle = preparing
    ? t("preparingPerson", { name: name || t("name") })
    : t("drawingPerson", { name: name || t("name") });
  const drawingSubtitle =
    source === "photo"
      ? t("drawingFromPhoto")
      : source === "drawing"
        ? t("drawingFromDrawing")
        : source === "describe" && !member.appearanceFromStory
          ? t("drawingFromDescription")
          : t("drawingFromStory");

  // The entrance: once, when this person comes on stage.
  const { contextSafe } = useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      fine.current = window.matchMedia("(pointer: fine)").matches;
      mountedAt.current = performance.now();
      const frame = el.querySelector<HTMLElement>("[data-stage-frame]");
      const portrait = el.querySelector<HTMLElement>("[data-stage-portrait]");
      const art = el.querySelector<HTMLElement>("[data-stage-art]");
      const glow = el.querySelector<HTMLElement>("[data-stage-glow]");
      const words = el.querySelectorAll<HTMLElement>("[data-stage-name] [data-word]");
      const meta = el.querySelectorAll<HTMLElement>("[data-stage-meta]");
      const flip = takeFlip();

      if (prefersReducedMotion()) {
        gsap.from([portrait, ...meta, ...words], { autoAlpha: 0, duration: 0.25, ease: "none" });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: CAST_EASE.land } });
      if (flip && frame) {
        tl.add(Flip.from(flip, { targets: frame, duration: 0.75, ease: CAST_EASE.travel, scale: true }), 0);
      } else if (portrait) {
        tl.fromTo(
          portrait,
          { clipPath: `inset(0% 0% 100% 0% round ${RADIUS}px)` },
          { clipPath: `inset(0% 0% 0% 0% round ${RADIUS}px)`, duration: 1.1, clearProps: "clipPath" },
          0,
        );
        if (art) tl.from(art, { scale: 1.14, duration: 1.6 }, 0);
      }
      if (glow) tl.from(glow, { autoAlpha: 0, scale: 0.6, duration: 1.4 }, 0);
      if (words.length) tl.from(words, { yPercent: 115, duration: 0.95, stagger: 0.07 }, flip ? 0.22 : 0.3);
      tl.from(meta, { y: 16, autoAlpha: 0, duration: 0.8, stagger: 0.07 }, "<0.12");
    },
    { scope: root },
  );

  // A portrait drawn while the reader watches develops like a print: blurred and pale, then sharp.
  // One that merely finished loading as the person came on stage just fades in.
  useGSAP(
    () => {
      if (!url || shownUrl.current === url) return;
      const hadOne = Boolean(shownUrl.current);
      shownUrl.current = url;
      const art = root.current?.querySelector<HTMLElement>("[data-stage-art]");
      if (!art) return;
      const justLoaded = !hadOne && performance.now() - mountedAt.current < 2500;
      if (prefersReducedMotion() || justLoaded) {
        gsap.from(art, { autoAlpha: 0, duration: 0.3 });
        return;
      }
      gsap.fromTo(
        art,
        { filter: "blur(18px) saturate(0.15) brightness(1.2)", scale: hadOne ? 1.03 : 1.1, autoAlpha: hadOne ? 1 : 0 },
        {
          filter: "blur(0px) saturate(1) brightness(1)",
          scale: 1,
          autoAlpha: 1,
          duration: 1.7,
          ease: "power2.out",
          clearProps: "filter",
        },
      );
    },
    { dependencies: [url], scope: root },
  );

  // A slight lean toward the pointer, on a mouse only.
  const lean = contextSafe((event: React.PointerEvent<HTMLElement>) => {
    if (!fine.current || prefersReducedMotion()) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    gsap.to(event.currentTarget, {
      rotateY: x * 7,
      rotateX: -y * 7,
      transformPerspective: 1000,
      duration: 0.7,
      ease: "power3.out",
    });
  });
  const settle = contextSafe((event: React.PointerEvent<HTMLElement>) => {
    gsap.to(event.currentTarget, { rotateY: 0, rotateX: 0, duration: 0.9, ease: "elastic.out(1, 0.6)" });
  });

  return (
    <section
      ref={root}
      data-stage
      aria-label={name || t("name")}
      className="relative grid items-center gap-8 @2xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] @2xl:gap-12"
    >
      {/* The portrait. */}
      <div className="relative mx-auto w-full max-w-[15rem] @md:max-w-[19rem] @2xl:max-w-[23rem]">
        <span
          data-stage-glow
          aria-hidden
          className={cn(
            "pointer-events-none absolute -inset-10 -z-10 rounded-full blur-3xl transition-colors duration-700",
            linked ? "bg-magic-300/45" : "bg-[#f3e6cf]/70",
          )}
        />
        <div data-stage-frame data-flip-id={castFlipId(member.id)} className="relative">
          <button
            type="button"
            data-stage-portrait
            onClick={url ? onEnlarge : undefined}
            onPointerMove={lean}
            onPointerLeave={settle}
            disabled={!url}
            aria-label={url ? t("enlarge", { name }) : name || t("name")}
            className={cn(
              "group/portrait relative block w-full overflow-hidden bg-gradient-to-b from-[#f7f1e6] to-[#efe6d6] shadow-[0_30px_60px_-28px_rgb(20_22_58/0.45),0_2px_6px_rgb(20_22_58/0.06)] ring-1 ring-ink-900/5 transition-shadow duration-500 will-change-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500 disabled:cursor-default",
              url && "cursor-zoom-in",
            )}
            style={{ aspectRatio: PORTRAIT_ASPECT, borderRadius: RADIUS }}
          >
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={url}
                data-stage-art
                src={url}
                alt=""
                className="size-full object-cover object-top"
              />
            ) : (
              <span
                data-stage-art
                className="flex size-full items-center justify-center font-editorial text-[7rem] font-light text-ink-300/80"
              >
                {name.charAt(0).toUpperCase() || "?"}
              </span>
            )}
            {/* Paper grain and a soft vignette, so the portrait sits in the page rather than on it. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,transparent_55%,rgb(20_22_58/0.18))]"
            />
            {url && (
              <span
                aria-hidden
                className="pointer-events-none absolute right-4 bottom-4 flex size-10 items-center justify-center rounded-full bg-white/85 text-ink-700 opacity-0 shadow-soft backdrop-blur transition duration-300 group-hover/portrait:opacity-100 pointer-coarse:opacity-100"
              >
                <Maximize2 className="size-4" />
              </span>
            )}
            <UnitStatus
              unitId={member.id}
              extraUnitId={characterAnchorId}
              stale={stale}
              hasArt={Boolean(url)}
              title={drawingTitle}
              subtitle={drawingSubtitle}
              canvas={false}
            />
            {painting.show && (
              <HugoCanvas
                id={`portrait-${member.id}`}
                kind={painting.kind}
                label={painting.kind === "failed" ? t("drawingFailed", { name: name || t("name") }) : drawingTitle}
                hint={painting.kind === "failed" ? undefined : drawingSubtitle}
                arriving={painting.arriving}
                onArrived={painting.onArrived}
              />
            )}
          </button>
          <ChatRing active={linked} label={t("inChat")} radius={RADIUS} />
          {preview && previewUrl && (
            <PortraitPreview url={previewUrl} number={preview.number} radius={RADIUS} />
          )}
        </div>
        {(showHistory || Boolean(url)) && (
          <VersionDeck
            project={project}
            target={target}
            aspect={PORTRAIT_ASPECT}
            onPreview={setPreview}
            onHistory={showHistory ? () => setHistoryOpen(true) : undefined}
            historyCount={historyCount(project, target)}
            className="mt-6 justify-center"
          />
        )}
      </div>
      {historyOpen && (
        <HistoryPanel
          project={project}
          target={target}
          title={name || t("name")}
          aspect={PORTRAIT_ASPECT}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {/* The words. */}
      <div className="flex min-w-0 flex-col gap-5 text-center @2xl:text-left">
        <p
          data-stage-meta
          className="text-[11px] font-semibold uppercase tracking-[0.24em] text-ink-400 tabular-nums"
        >
          {t("castOf", { n: index + 1, total })}
          {working && (
            <span className="ml-3 inline-flex items-center gap-1.5 normal-case tracking-normal text-magic-600">
              <span className="size-1.5 animate-ping rounded-full bg-magic-500 motion-reduce:animate-none" aria-hidden />
              {drawingTitle}
            </span>
          )}
        </p>

        {name ? (
          <h2
            data-stage-name
            className="font-editorial text-[clamp(2.6rem,7cqi,4.5rem)] leading-[0.95] font-normal tracking-[-0.025em] text-balance text-ink-900"
          >
            <MaskedWords text={name} />
          </h2>
        ) : (
          // Only someone nobody has named yet takes a name here; there is nothing to carry through the book.
          <div data-stage-meta>
            <PlateInput
              value=""
              placeholder={t("name")}
              disabled={locked}
              autoFocus={autoFocus}
              onCommit={async (value) => {
                setNameProblem(null);
                if (!value) return;
                const outcome = await renameCastMember(member.id, value);
                if (outcome.ok) return true;
                if (outcome.reason === "taken" || outcome.reason === "busy" || outcome.reason === "unknown") {
                  setNameProblem(outcome.reason);
                }
                return false;
              }}
              className="w-full border-b border-dashed border-ink-200 pb-2 text-center font-editorial text-[clamp(2.2rem,6cqi,3.75rem)] leading-tight tracking-[-0.02em] text-ink-900 focus:border-ink-500 @2xl:text-left"
            />
          </div>
        )}
        {nameProblem && (
          <p role="alert" className="text-sm text-amber-700">
            {t(nameProblem === "busy" ? "nameBusy" : "nameTaken")}
          </p>
        )}

        <div data-stage-meta>
          <LookSourceRow project={project} member={member} />
        </div>

        <div data-stage-meta className="flex justify-center @2xl:justify-start">
          {isPerson(member) ? (
            <AgeMark member={member} />
          ) : (
            <PlateInput
              value={member.species ?? ""}
              placeholder={t("species")}
              disabled={locked}
              onCommit={(value) => void updateCastMember(member.id, { species: value.trim().slice(0, 80) || undefined })}
              className="w-56 text-center font-editorial text-2xl italic text-ink-500 @2xl:text-left"
            />
          )}
        </div>

        {/* Changes are made in the chat; this says so, and is the way there. */}
        {!locked && name && (
          <div data-stage-meta className="flex flex-col items-center gap-3 border-t border-ink-900/[0.06] pt-5 @2xl:items-start">
            <button
              type="button"
              onClick={onToggleChat}
              aria-pressed={linked}
              aria-label={linked ? t("stopChat", { name }) : undefined}
              className={cn(
                "group/chat inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-[background,box-shadow,color] duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-magic-500",
                linked
                  ? "bg-gradient-to-r from-magic-500 to-magic-700 text-white shadow-[0_12px_30px_-12px_rgb(124_58_237/0.8)]"
                  : "bg-ink-900 text-white shadow-[0_12px_30px_-14px_rgb(20_22_58/0.7)] hover:bg-ink-800",
              )}
            >
              <MessageCircle className="size-4" aria-hidden />
              {linked ? t("changeLookActive", { name }) : t("changeLook")}
              {linked && <X className="size-3.5 opacity-70 transition group-hover/chat:opacity-100" aria-hidden />}
            </button>
            {showHint && <p className="max-w-sm text-sm leading-relaxed text-ink-500 text-pretty">{t("hint")}</p>}
          </div>
        )}

        {!locked && (
          <div data-stage-meta className="flex justify-center @2xl:justify-start">
            <button
              type="button"
              onClick={onRemove}
              aria-label={`${t("remove")} ${name}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-ink-400 transition hover:bg-ink-900/[0.04] hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
            >
              <Trash2 className="size-3.5" aria-hidden />
              {t("remove")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/** A version pointed at in the deck, shown over the portrait until the pointer moves on. */
function PortraitPreview({ url, number, radius }: { url: string; number: number; radius: number }) {
  const t = useGuideT("history");
  const root = useRef<HTMLSpanElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.fromTo(root.current, { autoAlpha: 0, scale: 1.02 }, { autoAlpha: 1, scale: 1, duration: 0.35, ease: "power2.out" });
    },
    { dependencies: [url], scope: root },
  );
  return (
    <span
      ref={root}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#f3ecdf]"
      style={{ borderRadius: radius }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="size-full object-cover object-top" />
      <span className="absolute top-4 left-4 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink-800 shadow-soft">
        {t("previewing", { n: number })}
      </span>
    </span>
  );
}
