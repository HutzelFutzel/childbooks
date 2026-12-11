"use client";

/**
 * Where one person's look comes from. Letting the story decide comes first and
 * asks nothing of the reader; a photo or a drawing sits below it, and any
 * description in the parent's own words is typed in the chat composer below.
 * Asked in the chat, one person at a time, before the book's style: the first
 * drawing can become the whole book's style, so the style picker never asks
 * what a drawing is about to answer.
 *
 * Every choice is the reader's reply (a tap echo with undo). Once the book has
 * a style, a choice also starts the portraits it makes possible, at no more
 * than the price the card shows.
 *
 * Quiet mode is the same choices on a person who was selected from the cast.
 * It only saves the source. A portrait that no longer matches offers its own
 * redraw, and it does not take the place of the button that creates the book.
 *
 * The card follows the portrait: while it is being drawn it says so and asks
 * nothing; once it is drawn it asks what to change, with a photo or artwork a
 * step below, instead of the first-time choice.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Camera, ImagePlus, Paintbrush, PenLine, Sparkles } from "lucide-react";
import { describeError, ProviderError } from "../../../core/errors";
import {
  lookFocusOf,
  lookSourceOf,
  looksToDecide,
  PORTRAIT_EDIT_NOT_VISIBLE,
  portraitStatus,
} from "../../../core/guide/portrait";
import { briefOf } from "../../../core/story/brief";
import { missingDetails } from "../../../core/story/castKinds";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { redrawUnits, startRedraw } from "../../../state/chatGeneration";
import { useChatStudio } from "../../../state/chatStudio";
import { useJobsStore } from "../../../state/jobsStore";
import { useRedrawOwned } from "../../../state/unitBusy";
import {
  chooseAndStartPortraits,
  lookChoiceStartEstimate,
  storyLooksStartEstimate,
} from "../../../state/portraitAutoStart";
import { cn } from "../../lib/cn";
import { decideLooksFromStory } from "../bookActions";
import { useGuideLabel, useGuideT } from "../intl";
import { fadeFast } from "../motion";
import { PaidAction } from "./PaidAction";
import { DrawingPanel, PhotoPanel, photoWasUsedUp, StartNote } from "./LookPickers";
import { PortraitAgeRow } from "./PortraitAgeRow";
import { characterAnchorOf } from "../book/cast/castParts";
import { useUnitWorking } from "../book/UnitStatus";
import { WellHint, WellLabel, WellLink, WellTile, WellTileGroup, WellTileIcon } from "./wellKit";

type UploadPanel = "photo" | "drawing" | null;

/** Recomputed when prices, the running jobs, or the book change. */
function useStartEstimates(project: Project, castId: string, storyIds: readonly string[]) {
  const stats = useAppConfigStore((s) => s.imageCostStats);
  const sparks = useAppConfigStore((s) => s.sparks);
  const active = useJobsStore((s) => s.activeUnitIds);
  const storyKey = storyIds.join(",");
  const own = useMemo(
    () => lookChoiceStartEstimate(project, castId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, castId, stats, sparks, active],
  );
  const current = useMemo(
    () => storyLooksStartEstimate(project, [castId]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, castId, stats, sparks, active],
  );
  const everyone = useMemo(
    () => storyLooksStartEstimate(project, storyIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, storyKey, stats, sparks, active],
  );
  return { own, current, everyone };
}

export function CastLooksWell({
  project,
  castId,
  name,
  onDefault,
  quiet = false,
  onClose,
}: {
  project: Project;
  castId: string;
  name: string;
  onDefault: (run: (() => void) | null) => void;
  /** Save the source only. Do not start a portrait or take the chat's default action. */
  quiet?: boolean;
  onClose?: () => void;
}) {
  const t = useGuideT("looks");
  const chrome = useGuideT("chrome");
  const label = useGuideLabel();
  const sheet = useGuideT("sheet");
  const tap = useChatStudio((s) => s.tap);
  // A redraw that is running, starting, or already offered in the chat is not offered a second time.
  const redrawOwned = useRedrawOwned(castId);
  // The same test the cast's frames use: the portrait itself, or the
  // character sheet drawn from it, is still in the works.
  const sheetId = characterAnchorOf(project, castId, name)?.id;
  const drawingNow = useUnitWorking(castId, sheetId).active;
  const focus = lookFocusOf(project);
  const [panel, setPanel] = useState<UploadPanel>(() => {
    if (focus?.castId === castId && (focus.source === "photo" || focus.source === "drawing")) return focus.source;
    // Someone drawn is asked what to change; the source they were drawn from stays folded.
    return quiet && portraitStatus(project, castId) !== "current" ? currentSourcePanel(project, castId) : null;
  });
  useEffect(() => {
    if (focus?.castId !== castId) return;
    if (focus.source === "photo" || focus.source === "drawing") {
      setPanel(focus.source);
    } else if (focus.source === "describe") {
      setPanel(null);
      useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
    }
  }, [focus?.castId, focus?.source, castId]);

  const styled = project.config.styleReady !== false;
  const open = looksToDecide(project);
  const many = open.length > 1;
  const firstOpen = open[0]?.id === castId;
  const canSurpriseAll = many && firstOpen && !quiet;
  const storyIds = useMemo(() => (many ? open.map((m) => m.id) : [castId]), [many, open, castId]);
  const estimates = useStartEstimates(project, castId, storyIds);
  const member = (briefOf(project.config).cast ?? []).find((m) => m.id === castId);

  const surprise = (ids: readonly string[]) => {
    if (quiet) {
      void decideLooksFromStory([...ids]);
      return;
    }
    const all = ids.length > 1;
    const cap = (all ? estimates.everyone : estimates.current)?.maxSparks ?? null;
    void tap(
      all ? t("surpriseAll", { count: ids.length }) : t("surprise", { name }),
      () => chooseAndStartPortraits(() => decideLooksFromStory([...ids]), cap),
      {
        undoable: true,
        reply: all
          ? [{ key: "looksFromStory", priority: "result" }]
          : [{ key: "lookFromStory", priority: "result", vars: { names: name } }],
      },
    );
  };
  const surpriseDefault = useRef(() => surprise([castId]));
  surpriseDefault.current = () => surprise([castId]);
  useEffect(() => {
    // While the portrait is being drawn there is nothing to choose, so Enter chooses nothing.
    if (quiet || drawingNow) return;
    onDefault(() => surpriseDefault.current());
    return () => onDefault(null);
  }, [onDefault, quiet, drawingNow]);

  if (!member) return null;
  if (drawingNow) {
    return (
      <div className="flex w-full flex-col gap-3">
        {quiet && onClose && (
          <div className="flex items-center justify-end gap-3">
            <WellLink onClick={onClose} className="shrink-0">
              {sheet("close")}
            </WellLink>
          </div>
        )}
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl bg-magic-50/70 px-3.5 py-3 ring-1 ring-inset ring-magic-200"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-magic-600 ring-1 ring-magic-200">
            <Paintbrush className="size-4 motion-safe:animate-pulse" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-sm font-semibold tracking-tight text-ink-900">
              {t("drawingNow", { name })}
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-ink-600">{t("drawingNowHint", { name })}</span>
          </span>
        </div>
      </div>
    );
  }
  const needsAge = missingDetails(member).includes("age");
  // Drawn and still right: the question is what to change, not where the look comes from.
  const drawn = quiet ? portraitStatus(project, castId) : "none";
  const changing = drawn === "current";
  const stale = quiet && !redrawOwned && portraitStatus(project, castId) === "stale";
  const photoUsedUp = photoWasUsedUp(project, member);
  const described = !member.appearanceFromStory && member.appearance?.trim() ? member.appearance.trim() : null;

  const focusComposer = () => {
    useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
  };

  const options: { id: "photo" | "drawing"; icon: typeof Camera; title: string; hint: string }[] = [
    { id: "photo", icon: Camera, title: t("photo", { name }), hint: t("photoHint", { name }) },
    {
      id: "drawing",
      icon: ImagePlus,
      title: t("drawing", { name }),
      hint: t(styled ? "drawingHint" : "drawingHintStyle", { name }),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      {quiet && onClose && (
        <div className="flex items-center justify-end gap-3">
          <WellLink onClick={onClose} className="shrink-0">
            {sheet("close")}
          </WellLink>
        </div>
      )}
      <PortraitFailed castId={castId} name={name} onAddPhoto={() => setPanel("photo")} />
      {needsAge && <PortraitAgeRow project={project} member={member} label={t("age", { name })} />}

      {changing && (
        <WellTile
          onClick={focusComposer}
          leading={
            <WellTileIcon>
              <PenLine className="size-3.5" aria-hidden />
            </WellTileIcon>
          }
          title={t("changeTitle", { name })}
          hint={t("changeHint", { name })}
        />
      )}

      {/* "Surprise me" is how a first look is chosen: someone drawn has one. */}
      {drawn === "none" && (
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => surprise([castId])}
          className="group relative flex w-full items-start gap-3 overflow-hidden rounded-2xl bg-linear-to-br from-magic-50 via-white to-accent-50/60 px-3.5 py-3 text-left shadow-[0_6px_18px_-10px_rgba(124,58,237,0.45)] ring-1 ring-magic-200 transition duration-150 hover:-translate-y-px hover:shadow-[0_10px_24px_-10px_rgba(124,58,237,0.5)] hover:ring-magic-400 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-500"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-linear-to-b from-magic-500 to-magic-600 text-white shadow-[0_4px_10px_-4px_rgba(124,58,237,0.7)] transition group-hover:rotate-12">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-semibold tracking-tight text-ink-900">{t("surprise", { name })}</span>
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-magic-700 ring-1 ring-magic-200">
                {t("recommended")}
              </span>
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-ink-600">
              {t("surpriseHint", { name })}
            </span>
            {!quiet && <StartNote estimate={estimates.current} className="mt-1" />}
          </span>
        </button>
        {canSurpriseAll && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2">
            <WellLink onClick={() => surprise(storyIds)}>
              {t("surpriseAll", { count: idsCount(storyIds) })}
            </WellLink>
            <StartNote estimate={estimates.everyone} />
          </div>
        )}
      </div>
      )}

      <div className="flex flex-col gap-1.5">
        <WellLabel>{changing ? t("changeOwnRow", { name }) : t("ownRow")}</WellLabel>
        <WellTileGroup className="grid w-full grid-cols-1 gap-1.5 sm:grid-cols-2">
          {options.map((option) => {
            const active = panel === option.id;
            const Icon = option.icon;
            return (
              <WellTile
                key={option.id}
                size="sm"
                aria-expanded={active}
                pressed={active}
                onClick={() => setPanel(active ? null : option.id)}
                leading={
                  <WellTileIcon pressed={active}>
                    <Icon className="size-3.5" aria-hidden />
                  </WellTileIcon>
                }
                title={option.title}
                hint={option.hint}
              />
            );
          })}
        </WellTileGroup>
        {styled && !quiet && <StartNote estimate={estimates.own} className="px-0.5" />}
      </div>

      <AnimatePresence initial={false} mode="wait">
        {panel && (
          <motion.div
            key={panel}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={fadeFast}
          >
            {panel === "photo" && (
              <PhotoPanel
                project={project}
                member={member}
                name={name}
                cap={styled ? estimates.own : null}
                quiet={quiet}
              />
            )}
            {panel === "drawing" && (
              <DrawingPanel project={project} member={member} name={name} estimate={estimates.own} quiet={quiet} />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {described && (
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex max-w-full items-center rounded-full bg-magic-50/80 px-3 py-1.5 text-xs text-ink-900 ring-1 ring-magic-300/70 shadow-2xs">
            <span className="font-semibold text-magic-900">{name}</span>
            <span className="truncate text-ink-700">: {described}</span>
          </span>
        </div>
      )}

      {!changing && <WellHint onClick={focusComposer}>{t("describeBelowHint", { name })}</WellHint>}

      {stale && (
        <PaidAction
          purpose="redraw"
          units={redrawUnits(project, castId, "portrait")}
          extraKey={castId}
          label={label("redrawTarget", { names: [name] })}
          start={(quote) => startRedraw(quote, "")}
        />
      )}
      {stale && (
        <p className="px-0.5 text-xs leading-snug text-ink-500">
          {chrome("portraitOutOfDate", { names: name })}
          {photoUsedUp && panel !== "photo" && (
            <>
              {" "}
              {t("photoUsedUp", { name })}{" "}
              <WellLink onClick={() => setPanel("photo")} className="px-0 py-0 text-ink-800">
                {t("addPhotoAgain")}
              </WellLink>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function idsCount(ids: readonly string[]): number {
  return ids.length;
}

/** The option a person already uses, so the card opens on it with what was chosen showing. */
function currentSourcePanel(project: Project, castId: string): UploadPanel {
  const member = (briefOf(project.config).cast ?? []).find((m) => m.id === castId);
  if (!member) return null;
  const source = lookSourceOf(member);
  if (source === "photo" || source === "drawing") return source;
  return null;
}

/** Provider classes worth naming to a parent; the rest read as "try again". */
function failureReason(failure: { errorKind?: ProviderError["kind"] }): string | null {
  const kind = failure.errorKind;
  if (!kind || kind === "invalid_request" || kind === "not_found" || kind === "unknown") return null;
  return describeError(new ProviderError("", { kind }));
}

function PortraitFailed({ castId, name, onAddPhoto }: { castId: string; name: string; onAddPhoto: () => void }) {
  const t = useGuideT("looks");
  const failure = useJobsStore((s) => s.failedUnits[castId]);
  const active = useJobsStore((s) => s.activeUnitIds.has(castId));
  if (!failure || active || failure.kind !== "portrait") return null;
  const photoGone = failure.error.startsWith("The photo has expired");
  const notVisible = failure.error === PORTRAIT_EDIT_NOT_VISIBLE;
  const reason = photoGone ? t("portraitFailedPhoto") : failureReason(failure);
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-xl bg-[linear-gradient(180deg,#fff8f8_0%,#fff1f2_100%)] px-3 py-2.5 text-xs leading-snug text-ink-800 ring-1 ring-inset ring-danger-200/70"
    >
      <AlertCircle className="mt-px size-3.5 shrink-0 text-danger-500" aria-hidden />
      {notVisible ? (
        <span>{t("portraitFailedNotVisible", { name })}</span>
      ) : (
      <span>
        <span className="font-medium">{t("portraitFailed", { name })}</span>
        {reason && <> {reason}</>}
        {photoGone && (
          <>
            {" "}
            <button
              type="button"
              onClick={onAddPhoto}
              className="font-medium underline decoration-danger-300 underline-offset-2 hover:text-ink-900"
            >
              {t("addPhotoAgain")}
            </button>
          </>
        )}
      </span>
      )}
    </div>
  );
}
