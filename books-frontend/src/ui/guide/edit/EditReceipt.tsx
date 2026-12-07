"use client";

/**
 * The receipt of a change, under the guide's reply: one quiet chip per change
 * that names the part and where it is ("Text · Page 4"). It is the chat's end
 * of the change on the book:
 *
 *   hover   outlines the part and draws a coral line to it from the chip.
 *   click   brings the part into view and settles the ring on it again.
 *   undo    takes the change back; the book plays it as a rewind (violet).
 *
 * The dot is coral while the change stands and violet once it is undone, the
 * same two accents the book uses (docs/MOTION.md).
 */
import { useRef } from "react";
import { Redo2, RotateCcw } from "lucide-react";
import { briefOf } from "../../../core/story/brief";
import { isPerson } from "../../../core/story/castKinds";
import { joinGuideNames } from "../../../core/guide/copy";
import type { GuideSlotId } from "../../../core/guide/slots";
import { pageNumberOf } from "../../../core/book/pageRefs";
import type { EditEvent } from "../../../core/guide/edit/events";
import type { GuideMessage } from "../../../core/guide/session";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../core/types";
import { useChatStudio } from "../../../state/chatStudio";
import { useEditStage } from "../../../state/editStage";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";
import { useLineUndo } from "../chat/lineUndo";
import { EDIT_TONE } from "../motion";

/** Receipts show at most this many chips; the rest are counted. */
const SHOWN = 4;

/** Facts whose receipt says what happened, rather than naming the part it landed on. */
const FACT_LABEL: Partial<Record<GuideSlotId, string>> = {
  heroes: "editFactHeroes",
  heroAges: "editFactAges",
  sameAge: "editFactAges",
  castKinds: "editFactCastKinds",
  relations: "editFactRelations",
  castLooks: "editFactCastLooks",
  storyIdea: "editFactStoryIdea",
};

function useWhere(project: Project) {
  const t = useGuideT("chrome");
  const cast = briefOf(project.config).cast ?? [];
  const places = project.anchors ?? [];
  const nameOf = (unit: string) => cast.find((m) => m.id === unit)?.name || places.find((p) => p.id === unit)?.name || null;
  /** Everyone a change landed on, by name, for the chip's hover. Null when they are not people or places. */
  const names = (event: EditEvent): string | null => {
    const named = event.units.map(nameOf);
    if (named.length < 2 || named.some((name) => !name)) return null;
    return joinGuideNames(named as string[], t("editAnd"));
  };
  const where = (event: EditEvent): string | null => {
    const unit = event.units[0];
    if (!unit) return null;
    // Several people or places: "Nile and Mama", then a count, never "Nile +5".
    const all = event.units.map(nameOf);
    if (all.length > 1 && all.every(Boolean)) {
      if (all.length === 2) return joinGuideNames(all as string[], t("editAnd"));
      // The cast holds the family dog and a favorite teddy too: only people are "people".
      const members = event.units.map((u) => cast.find((m) => m.id === u));
      if (members.every(Boolean)) {
        return t(members.every((m) => isPerson(m!)) ? "editPeopleCount" : "editCharactersCount", { n: all.length });
      }
      return t("editPlacesCount", { n: all.length });
    }
    const more = event.units.length > 1 ? ` +${event.units.length - 1}` : "";
    if (unit === COVER_FRONT_ID || unit === COVER_BACK_ID) {
      return event.part === "title" || event.part === "subtitle" || event.part === "author" ? null : `${t("cover")}${more}`;
    }
    const page = pageNumberOf(project, unit);
    if (page !== null) return `${t("page", { n: page })}${more}`;
    const person = cast.find((m) => m.id === unit);
    if (person?.name) return `${person.name}${more}`;
    const place = places.find((p) => p.id === unit);
    if (place?.name) return `${place.name}${more}`;
    return null;
  };
  return { where, names };
}

export function EditReceipt({
  edits,
  reader,
  project,
  editable,
  onUndo,
}: {
  edits: readonly EditEvent[];
  /** The reader's message that asked for the change: what undo takes back. */
  reader: GuideMessage | undefined;
  project: Project;
  editable: boolean;
  onUndo: (id: string) => void;
}) {
  const t = useGuideT("chrome");
  const { where, names } = useWhere(project);
  const nameFor = (event: EditEvent): string => {
    if (event.label) return event.label;
    const fact = "fact" in event.source ? FACT_LABEL[event.source.fact] : undefined;
    if (fact) return t(fact);
    return event.part ? t(`editPart${event.part[0]!.toUpperCase()}${event.part.slice(1)}`) : t("editChange");
  };
  const redo = useChatStudio((s) => s.redo);
  const { undone, undoable, redoable } = useLineUndo(reader, editable);
  const point = useEditStage((s) => s.point);
  const reveal = useEditStage((s) => s.reveal);
  const shown = edits.slice(0, SHOWN);
  const rest = edits.length - shown.length;
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((event) => (
        <Chip
          key={event.id}
          event={event}
          name={nameFor(event)}
          where={where(event)}
          names={names(event)}
          undone={undone}
          showLabel={t("editShow")}
          onPoint={point}
          onReveal={reveal}
        />
      ))}
      {rest > 0 && <span className="px-1 text-xs text-ink-400">{t("editMore", { n: rest })}</span>}
      {reader && undoable && (
        <button
          type="button"
          onClick={() => onUndo(reader.id)}
          className="flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          {t("undo")}
        </button>
      )}
      {reader && redoable && (
        <button
          type="button"
          onClick={() => void redo(reader.id)}
          className="flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
        >
          <Redo2 className="size-3.5" aria-hidden />
          {t("redo")}
        </button>
      )}
    </div>
  );
}

function Chip({
  event,
  name,
  where,
  names,
  undone,
  showLabel,
  onPoint,
  onReveal,
}: {
  event: EditEvent;
  name: string;
  where: string | null;
  /** Everyone the change landed on, when the chip only counts them. */
  names: string | null;
  undone: boolean;
  showLabel: string;
  onPoint: (event: EditEvent | null, anchor?: HTMLElement) => void;
  onReveal: (event: EditEvent) => void;
}) {
  const el = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={el}
      type="button"
      title={names ? `${names}. ${showLabel}` : showLabel}
      onPointerEnter={() => el.current && onPoint(event, el.current)}
      onPointerLeave={() => onPoint(null)}
      onFocus={() => el.current && onPoint(event, el.current)}
      onBlur={() => onPoint(null)}
      onClick={() => onReveal(event)}
      className={cn(
        "flex h-7 max-w-[16rem] items-center gap-1.5 rounded-full bg-white pr-3 pl-2.5 text-xs text-ink-700 ring-1 ring-ink-900/10 transition-colors hover:ring-ink-900/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400",
        undone && "text-ink-400 line-through decoration-ink-300",
      )}
    >
      {/* The fixed edit tones (docs/MOTION.md), not the themeable brand: coral here means
          "your change landed", violet "taken back". */}
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: undone ? EDIT_TONE.working : EDIT_TONE.landed }}
      />
      <span className="truncate font-medium">{name}</span>
      {where && <span className="shrink-0 text-ink-400">· {where}</span>}
    </button>
  );
}
