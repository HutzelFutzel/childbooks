"use client";

/**
 * The composer well: one short live choice directly above the field. The
 * guide's line carries the reason; the well carries only the buttons. Its
 * content crossfades as the book moves, and it is empty far more often than
 * not.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useLocale } from "next-intl";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ImagePlus,
  MousePointer2,
  Sparkles,
} from "lucide-react";
import { resolveArtStyles } from "../../../core/config/artStyles";
import { enabledAudienceProfiles, resolveAudienceProfile } from "../../../core/config/audience";
import type { AudienceProfile } from "../../../core/config/audienceCatalog";
import { coversFirstSplit, frozenPagesQuote, type GenerationQuote, type GenerationQuoteUnit } from "../../../core/billing/generationQuote";
import { authoringOf } from "../../../core/guide/projectState";
import type { GuideLineCandidate } from "../../../core/guide/speech";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAuthStore } from "../../../state/authStore";
import { useAccountUiStore } from "../../../state/accountUiStore";
import { useOrdersStore } from "../../../state/ordersStore";
import {
  bookDrawDuration,
  drawBookUnits,
  anchorRetryUnits,
  illustrationActionFor,
  pageRetryUnits,
  portraitUnits,
  redrawUnits,
  startCoversFirst,
  startDrawBook,
  startBookUpdate,
  startAnchorRetry,
  startPageRetry,
  startPortraits,
  startRedraw,
} from "../../../state/chatGeneration";
import { quoteKey, useChatStudio, type RedrawRequest } from "../../../state/chatStudio";
import { redrawInstructions, redrawNames, redrawQuoteParts } from "../../../state/typedPictures";
import { chooseAndStartPortraits, styleChoiceStartUnits } from "../../../state/portraitAutoStart";
import { cn } from "../../lib/cn";
import {
  addCastMemberManually,
  assignStagedDrawing,
  chooseStyle,
  confirmCastMembers,
  decideHardcover,
  decideTextFit,
  decideTwinsLook,
  keepOldLook,
  keepStagedDrawingForStyleOnly,
  makeStagedDrawingNewCast,
} from "../bookActions";
import { useGuideLabel, useGuideList, useGuideT } from "../intl";
import { bookProductForConfig } from "../../../core/book";
import { briefOf, namedCast, PICTURE_NOTES_MAX } from "../../../core/story/brief";
import { isPerson } from "../../../core/story/castKinds";
import { formatMoney } from "../../../core/i18n/format";
import { useProjectsStore } from "../../../state/projectsStore";
import {
  trimKey,
  useOfferableFormats,
} from "../../hooks/useOfferableFormats";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { useStylePreviewUrls, useStyleStrip } from "../../hooks/useStylePreviews";
import { wellIn } from "../motion";
import { lookDecided } from "../../../core/guide/portrait";
import type { BookViewId, WellItem } from "../../../core/guide/journey";
import { cardId } from "../../../core/guide/cardDeck";
import type { ChatWell } from "../useChatJourney";
import type { GuideTarget } from "../../../core/guide/target";
import type { PreflightCode } from "../../../core/print/preflight";
import { insetPageText } from "../../design/designInit";
import { useStudio } from "../../studio/StudioContext";
import { CharacterAvatar } from "../book/CharacterAvatar";
import { StyleChooser } from "./StyleChooser";
import { Fold } from "./Fold";
import { CastAgesWell } from "./CastAgesWell";
import { PaidAction } from "./PaidAction";
import { CoversFirstOption, FrozenPagesNote, freezeEndLabel } from "./CoversFirst";
import { WellCard, type WellTone } from "./WellCard";
import { WELL_FIELD_CLASS, WellButton, WellChip, WellLabel, WellNote, WellPanel, WellTile, WellTileGroup } from "./wellKit";
import { AgentWellBody, agentWellTitle, isAgentWellItem } from "./AgentWells";
import { StoryBriefWell } from "./StoryBriefWell";
import { CastLooksWell } from "./CastLooksWell";
import { CastSwitcher } from "./CastSwitcher";
import { CoverWordsWell } from "./CoverWordsWell";
import { BookSetupWell } from "./BookSetupWell";
import { useHandOverStory } from "../useHandOverStory";
import { PortraitAgeRow } from "./PortraitAgeRow";
import {
  BookFormatChoice,
  BookSetupSummary,
  PageLayoutChoice,
} from "../book/BookSetupChoices";
import { Button } from "../../components/Button";

export function ComposerWell({
  well,
  cardKey,
  person = true,
  project,
  onView,
  onOpenUnit,
  onOrder,
  onDefault,
  onLater = null,
}: {
  well: ChatWell | null;
  /** Who the card is (`cardId`): the same card keeps its place whatever it shows. */
  cardKey?: string | null;
  /** This card carries the face the reader selected. */
  person?: boolean;
  project: Project;
  onView: (view: BookViewId) => void;
  onOpenUnit: (unitId: string) => void;
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
  /** Put this question off ("Later"). Only for the step card, and only when it can wait. */
  onLater?: (() => void) | null;
}) {
  const chip = useChatStudio((s) => s.chip);
  const selected = person ? selectedPerson(project, chip) : null;
  const shown = well?.kind === "castLooks" && selected
    ? { ...well, castId: selected.id, name: selected.name.trim() }
    : well;
  const id = shown ? cardKey ?? cardId(shown) : selected ? `person:${selected.id}` : null;
  const initial = useArrival(project.id, id);
  // The face they clicked and the guide's question, when both are up: which one is open.
  // A new face opens itself (it is what the reader just did); a card that needs
  // attention stays open instead, with the face folded above it.
  const [front, setFront] = useState<{ person: string; open: "person" | "question" } | null>(null);
  const ignoreDefault = useCallback(() => {}, []);
  if (!shown && !selected) return null;
  const closePerson = () => useChatStudio.getState().setChip(null);
  // The face they clicked, with nothing else asked: its own card.
  if (!shown) {
    const person = selected!;
    return (
      <WellCard
        key={`person:${person.id}`}
        variants={wellIn}
        initial={initial}
        animate="show"
        exit="exit"
      >
        <PersonHeader
          project={project}
          castId={person.id}
          name={person.name.trim()}
          folded={false}
          onOpen={() => {}}
          onClose={closePerson}
        />
        <div className="mt-3">
          <CastLooksWell
            key={person.id}
            project={project}
            castId={person.id}
            name={person.name.trim()}
            quiet={personLookDecided(project, person.id)}
            onDefault={onDefault}
          />
        </div>
      </WellCard>
    );
  }
  // The face they clicked beside a question about something else: two cards,
  // never one. Each says what it is; one is open and the other is its title,
  // a tap away. Neither ever goes without the reader closing or answering it.
  if (selected && shown.kind !== "castLooks") {
    const attention = wellTone(shown) === "attention";
    const open = front?.person === selected.id ? front.open : attention ? "question" : "person";
    const show = (which: "person" | "question") => setFront({ person: selected.id, open: which });
    const personOpen = open === "person";
    return (
      <motion.div
        key={id ?? undefined}
        variants={wellIn}
        initial={initial}
        animate="show"
        exit="exit"
        className="flex w-full flex-col gap-2"
      >
        <WellCard key={`person:${selected.id}`}>
          <PersonHeader
            project={project}
            castId={selected.id}
            name={selected.name.trim()}
            folded={!personOpen}
            onOpen={() => show("person")}
            onClose={closePerson}
          />
          <Fold open={personOpen}>
            <div className="mt-3">
              <CastLooksWell
                key={selected.id}
                project={project}
                castId={selected.id}
                name={selected.name.trim()}
                quiet
                onDefault={onDefault}
              />
            </div>
          </Fold>
        </WellCard>
        <WellCard tone={wellTone(shown)}>
          <TaskHeader
            well={shown}
            folded={personOpen ? { onOpen: () => show("question") } : undefined}
            onLater={onLater}
          />
          <Fold open={!personOpen}>
            <div className="mt-3 flex flex-col gap-3">
              <QuestionBody
                well={shown}
                project={project}
                selected={selected}
                onView={onView}
                onOpenUnit={onOpenUnit}
                onOrder={onOrder}
                // A folded question can't be answered by Enter: only what is open can.
                onDefault={personOpen ? ignoreDefault : onDefault}
              />
            </div>
          </Fold>
        </WellCard>
      </motion.div>
    );
  }
  // Ordering is the way out of the conversation, not a question in it: one quiet line with one button,
  // no card, so it never stands between the reader and the field. The book pane keeps its own Order button.
  if (shown.kind === "order") {
    return (
      <motion.div
        key={id ?? undefined}
        variants={wellIn}
        initial={initial}
        animate="show"
        exit="exit"
        className="flex w-full items-center justify-start px-1"
      >
        <OrderedOrAction onOrder={onOrder} onDefault={onDefault} />
      </motion.div>
    );
  }
  return (
    <WellCard
      key={id ?? undefined}
      variants={wellIn}
      initial={initial}
      animate="show"
      exit="exit"
      tone={wellTone(shown)}
    >
      <TaskHeader well={shown} onLater={onLater} />
      <div className="mt-3 flex flex-col gap-3">
        {shown.kind === "storyBrief" ? (
          <StoryBriefWell project={project} focus={shown.focus} onDefault={onDefault} />
        ) : shown.kind === "castLooks" ? (
          <>
            <CastSwitcher
              project={project}
              currentId={shown.castId}
              offeredId={well?.kind === "castLooks" ? well.castId : shown.castId}
            />
            <CastLooksWell
              key={shown.castId}
              project={project}
              castId={shown.castId}
              name={shown.name}
              quiet={personLookDecided(project, shown.castId)}
              onClose={selected ? closePerson : undefined}
              onDefault={onDefault}
            />
          </>
        ) : (
          <QuestionBody
            well={shown}
            project={project}
            selected={selected}
            onView={onView}
            onOpenUnit={onOpenUnit}
            onOrder={onOrder}
            onDefault={onDefault}
          />
        )}
      </div>
    </WellCard>
  );
}

/** What a question card holds under its title (all but the looks of one person, which need the switcher). */
function QuestionBody({
  well,
  project,
  selected = null,
  onView,
  onOpenUnit,
  onOrder,
  onDefault,
}: {
  well: ChatWell;
  project: Project;
  selected?: ReturnType<typeof selectedPerson>;
  onView: (view: BookViewId) => void;
  onOpenUnit: (unitId: string) => void;
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  if (well.kind === "storyBrief") return <StoryBriefWell project={project} focus={well.focus} onDefault={onDefault} />;
  if (well.kind === "coverWords") return <CoverWordsWell project={project} onDefault={onDefault} />;
  if (well.kind === "bookSetup") return <BookSetupWell project={project} />;
  return (
    <WellBody
      well={well}
      project={project}
      selected={selected}
      onView={onView}
      onOpenUnit={onOpenUnit}
      onOrder={onOrder}
      onDefault={onDefault}
    />
  );
}

/**
 * A folded card's title: what it is, that it is still there, and the one tap
 * that opens it. The whole strip is the button.
 */
function FoldedStrip({
  leading,
  label,
  title,
  onOpen,
  trailing,
}: {
  leading?: ReactNode;
  label: string;
  title: string;
  onOpen: () => void;
  trailing?: ReactNode;
}) {
  const t = useGuideT("chrome");
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={false}
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
      >
        {leading}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs font-semibold tracking-[0.06em] text-ink-500 uppercase">{label}</span>
          <span className="truncate font-display text-sm font-semibold tracking-[-0.01em] text-ink-900">{title}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-magic-700 ring-1 ring-magic-200 transition group-hover:bg-magic-50 group-hover:ring-magic-400">
          {t("foldOpen")}
          <ChevronDown className="size-3.5" aria-hidden />
        </span>
      </button>
      {trailing}
    </div>
  );
}

/** The title of the card for the face the reader picked: who, and the way out. */
function PersonHeader({
  project,
  castId,
  name,
  folded,
  onOpen,
  onClose,
}: {
  project: Project;
  castId: string;
  name: string;
  folded: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const t = useGuideT("chrome");
  const tLooks = useGuideT("looks");
  const sheet = useGuideT("sheet");
  const close = (
    <button
      type="button"
      onClick={onClose}
      className="shrink-0 rounded-md px-1.5 py-1 text-xs font-medium text-ink-600 underline decoration-ink-300 underline-offset-2 transition hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
    >
      {sheet("close")}
    </button>
  );
  const avatar = <CharacterAvatar project={project} characterId={castId} name={name} className="size-8 text-sm" />;
  if (folded) {
    return (
      <FoldedStrip
        leading={avatar}
        label={t("foldSelected")}
        title={tLooks("title", { name })}
        onOpen={onOpen}
        trailing={close}
      />
    );
  }
  return (
    <header className="flex items-center gap-3 pr-6">
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs font-semibold tracking-[0.06em] text-ink-500 uppercase">{t("foldSelected")}</span>
        <span className="truncate font-display text-base font-semibold tracking-[-0.01em] text-ink-900">
          {tLooks("title", { name })}
        </span>
      </span>
      {close}
    </header>
  );
}

/**
 * Cards already seen on this book don't slide in again when the layout around
 * them changes: the same card is still there, not a new one.
 */
const seenCards = new Set<string>();
function useArrival(projectId: string, id: string | null): "hidden" | false {
  const key = id ? `${projectId}:${id}` : null;
  const seen = key !== null && seenCards.has(key);
  useEffect(() => {
    if (key) seenCards.add(key);
  }, [key]);
  return seen ? false : "hidden";
}

const ATTENTION_KINDS = new Set([
  "agentBlocked",
  "agentConfirm",
  "extractionRetry",
  "storyRetry",
  "bookPrepFix",
  "pageFix",
  "printFix",
  "bookFinish",
]);
const READY_KINDS = new Set(["portraits", "drawBook", "bookUpdate", "account", "order"]);

/** What kind of moment a card is, for its coloured edge and status. */
function wellTone(well: ChatWell): WellTone {
  return ATTENTION_KINDS.has(well.kind) ? "attention" : READY_KINDS.has(well.kind) ? "ready" : "choose";
}

function TaskHeader({
  well,
  folded,
  onLater,
}: {
  well: ChatWell;
  folded?: { onOpen: () => void };
  /** The reader may put this question off: a quiet "Later" beside the title. */
  onLater?: (() => void) | null;
}) {
  const t = useGuideT("chrome");
  const tAgent = useGuideT("agent");
  const tBrief = useGuideT("brief");
  const tLooks = useGuideT("looks");
  const agentTitle = isAgentWellItem(well)
    ? agentWellTitle(well, tAgent)
    : well.kind === "storyBrief"
      ? tBrief("title")
      : well.kind === "castLooks"
        ? tLooks("title", { name: well.name })
        : "";
  const optional = well.kind === "storyBrief" || well.kind === "coverWords" || well.kind === "pictureNotes";
  const tone = wellTone(well);
  const attention = tone === "attention";
  const ready = tone === "ready";
  const title = agentTitle
    ? agentTitle
    : well.kind === "styleChoice"
      ? t("taskBookLook")
      : well.kind === "bookSetup"
        ? t("taskBookSetup")
      : well.kind === "formatChoice"
        ? t("taskBookFormat")
        : well.kind === "layoutChoice"
          ? t("taskPageLayout")
          : well.kind === "coverWords"
            ? t("taskCoverWords")
          : well.kind === "storyDone"
            ? t("taskYourStory")
          : well.kind === "pictureNotes"
            ? t("taskPictureNotes")
          : well.kind === "hardcoverChoice"
            ? t("taskHardcover")
          : well.kind === "textFitChoice"
            ? t("taskTextFit")
          : well.kind === "lookAlike"
            ? t("taskLookAlike")
          : well.kind === "audienceConfirm"
            ? t("taskAudience")
          : well.kind === "castAges"
            ? t("taskAges")
          : well.kind === "portraits"
            ? t(well.stale ? "taskRedrawPortraits" : "taskPortraits")
            : well.kind === "castFix" || well.kind === "drawingAssign"
              ? t("taskPeople")
              : well.kind === "drawBook"
                ? t("taskCreateBook")
                : well.kind === "order"
                  ? t("taskPrintBook")
                  : attention
                    ? t("taskNeedsAttention")
                    : t("taskNext");
  const Icon = attention
    ? AlertCircle
    : ready
      ? CheckCircle2
      : well.kind === "styleChoice" ||
          well.kind === "formatChoice" ||
          well.kind === "layoutChoice" ||
          well.kind === "hardcoverChoice" ||
          well.kind === "textFitChoice" ||
          well.kind === "lookAlike" ||
          well.kind === "audienceConfirm" ||
          well.kind === "castAges"
        ? MousePointer2
        : Sparkles;
  if (folded) {
    return (
      <FoldedStrip
        leading={
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full",
              attention ? "bg-accent-50 text-accent-600" : ready ? "bg-brand-50 text-brand-600" : "bg-magic-50 text-magic-600",
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        }
        label={t("foldStillOpen")}
        title={title}
        onOpen={folded.onOpen}
      />
    );
  }
  return (
    <header className="flex items-start gap-3 pr-6">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      {/* What kind of answer it wants, as a quiet label over the question. An
          attention card's title already says so. */}
      {!attention && (
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs font-semibold tracking-[0.06em] uppercase",
            ready ? "text-brand-600" : "text-magic-600",
          )}
        >
          <Icon className="size-3" aria-hidden />
          {ready
            ? t("statusReady")
            : well.kind === "bookSetup"
              ? t("statusSuggested")
            : well.kind === "coverWords" || well.kind === "pictureNotes" || (well.kind === "audienceConfirm" && well.optional)
              ? t("statusOptional")
              : well.kind === "storyDone"
                ? t("statusWhenReady")
                : optional
                  ? tBrief("status")
                  : t("statusChooseOne")}
        </span>
      )}
      <span className="flex items-center gap-1.5 font-display text-base font-semibold tracking-[-0.01em] text-ink-900">
        {attention && <Icon className="size-4 shrink-0 text-accent-600" aria-hidden />}
        {title}
      </span>
      </span>
      {onLater && (
        <button
          type="button"
          onClick={onLater}
          aria-label={t("laterLabel")}
          title={t("laterLabel")}
          className="-mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-ink-500 ring-1 ring-ink-900/10 transition hover:bg-white hover:text-ink-900 hover:ring-magic-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
        >
          <Clock className="size-3.5" aria-hidden />
          {t("later")}
        </button>
      )}
    </header>
  );
}

function selectedPerson(project: Project, chip: GuideTarget | null) {
  if (chip?.kind !== "person") return null;
  return namedCast(briefOf(project.config)).find((member) => member.id === chip.castId) ?? null;
}

function personLookDecided(project: Project, castId: string): boolean {
  const member = namedCast(briefOf(project.config)).find((item) => item.id === castId);
  return Boolean(member && lookDecided(project, member));
}

function WellBody({
  well,
  project,
  selected,
  onView,
  onOpenUnit,
  onOrder,
  onDefault,
}: {
  well: ChatWell;
  project: Project;
  selected: ReturnType<typeof selectedPerson>;
  onView: (view: BookViewId) => void;
  onOpenUnit: (unitId: string) => void;
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  const label = useGuideLabel();
  const t = useGuideT("chrome");
  const skipFact = useChatStudio((s) => s.skipFact);
  const retryStory = useChatStudio((s) => s.retryStory);
  const retryExtraction = useChatStudio((s) => s.retryExtraction);
  const chooseTargetPerson = useChatStudio((s) => s.chooseTargetPerson);
  const tap = useChatStudio((s) => s.tap);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const choose = (text: string, apply: () => Promise<unknown>) => void tap(text, apply, { undoable: true });

  switch (well.kind) {
    case "storyDone":
      return <StoryDoneWell onDefault={onDefault} />;
    case "pictureNotes":
      return <PictureNotesWell onDefault={onDefault} />;
    case "styleChoice":
      return <StyleChoiceWell project={project} />;
    case "drawingAssign":
      return <DrawingAssignWell project={project} people={well.people} onView={onView} />;
    case "extractionRetry":
      return (
        <div className="flex w-full flex-col items-start gap-2">
          <div className="flex flex-wrap gap-2">
            <Quiet onClick={() => void tap(t("tryReadingStory"), retryExtraction)} onDefault={onDefault}>
              {t("tryReadingStory")}
            </Quiet>
            {well.stage === "reading" && (
              <Quiet
                subtle
                onClick={() => {
                  const hasCast = (briefOf(project.config).cast?.length ?? 0) > 0;
                  if (hasCast) onView("cast");
                  else void addCastMemberManually().then(() => onView("cast"));
                }}
              >
                {(briefOf(project.config).cast?.length ?? 0) > 0
                  ? label("reviewPeople")
                  : t("addPeopleManually")}
              </Quiet>
            )}
          </div>
          {well.error && <p className="max-w-prose text-xs leading-snug text-ink-500">{well.error}</p>}
        </div>
      );
    case "castFix":
      return (
        <div className="flex flex-wrap gap-2">
          <Quiet onClick={() => onView("cast")} onDefault={onDefault}>
            {label("editPeople")}
          </Quiet>
          <Quiet
            subtle
            onClick={() =>
              void tap(t("peopleAreRight"), confirmCastMembers, {
                undoable: true,
                reply: [{ key: "castConfirmed", priority: "result" }],
              })
            }
          >
            {t("peopleAreRight")}
          </Quiet>
        </div>
      );
    case "storyRetry":
      return (
        <Quiet onClick={() => void tap(label("tryStoryAgain"), retryStory)} onDefault={onDefault}>
          {label("tryStoryAgain")}
        </Quiet>
      );
    case "skipFact":
      return (
        <Quiet onClick={() => void tap(label("skip"), () => skipFact(well.fact))} onDefault={onDefault}>
          {label("skip")}
        </Quiet>
      );
    case "account":
      return <Quiet onClick={() => openAuthDialog("drawBook")} onDefault={onDefault}>{label("createAccount")}</Quiet>;
    case "portraits":
      return (
        <div className="flex w-full flex-col gap-3">
          <PortraitsAction
            project={project}
            castIds={well.castIds}
            label={label(well.stale ? "redrawTarget" : "drawPortraits", { names: well.names })}
            onDefault={onDefault}
          />
          {well.canKeepLook && (
            <Quiet
              subtle
              onClick={() =>
                void tap(t("keepOldLook"), keepOldLook, {
                  undoable: true,
                  reply: [{ key: "oldLookKept", priority: "result", vars: { names: well.names } }],
                })
              }
            >
              {t("keepOldLook")}
            </Quiet>
          )}
        </div>
      );
    case "manuscriptChoice":
      return <ManuscriptChoice onDefault={onDefault} />;
    case "formatChoice":
      return <BookFormatChoice project={project} showPrompt={false} onChoose={choose} />;
    case "layoutChoice":
      return <PageLayoutChoice project={project} showPrompt={false} onChoose={choose} />;
    case "audienceConfirm":
      return (
        <AudienceConfirm
          bandId={well.bandId}
          turningBandId={well.turningBandId}
          optional={well.optional}
          differ={well.differ}
          onDefault={onDefault}
        />
      );
    case "castAges":
      return <CastAgesWell people={well.people} />;
    case "hardcoverChoice":
      return <HardcoverChoice pages={well.pages} min={well.min} onChoose={choose} onDefault={onDefault} />;
    case "textFitChoice":
      return <TextFitChoice well={well} onChoose={choose} />;
    case "lookAlike":
      return (
        <div className="flex flex-wrap gap-2">
          {(["identical", "different"] as const).map((choice) => {
            const text = label(choice === "identical" ? "lookAlikeYes" : "lookAlikeNo");
            return (
              <Quiet
                key={choice}
                kind="option"
                onClick={() =>
                  void tap(text, () => decideTwinsLook(well.ids, choice), {
                    undoable: true,
                    reply: [{ key: "lookNoted", priority: "result", vars: { names: well.names } }],
                  })
                }
              >
                {text}
              </Quiet>
            );
          })}
        </div>
      );
    case "drawBook": {
      return (
        <div className="flex w-full flex-col items-start gap-3">
          <WellPanel>
            <BookLookRow project={project} onChange={() => onView("style")} />
            <PeopleRow
              project={project}
              selectedId={selected?.id ?? null}
              onSelect={(member) => {
                const store = useChatStudio.getState();
                const name = member.name.trim();
                store.setChip(selected?.id === member.id ? null : { kind: "person", castId: member.id, name });
                store.setView("cast");
              }}
              onReview={() => onView("cast")}
            />
            <BookSetupSummary project={project} />
          </WellPanel>
          <DrawBookAction
            project={project}
            label={label("createIllustratedBook")}
            onDefault={onDefault}
          />
        </div>
      );
    }
    case "bookUpdate":
      return (
        <div className="flex w-full flex-col items-start gap-2">
          <WellNote className="px-1">
            {well.names.length > 0
              ? t("characterLookChanged", { names: well.names.join(", ") })
              : t("bookNeedsUpdate")}
          </WellNote>
          <BookUpdateAction
            project={project}
            label={t("updateThroughoutBook")}
            onDefault={onDefault}
          />
        </div>
      );
    case "bookFinish":
      return <BookFinishWell project={project} error={well.error} missing={well.missing} onDefault={onDefault} />;
    case "pageFix":
      return <PageRetryAction unitId={well.unitId} label={label("tryAgain")} onDefault={onDefault} />;
    case "bookPrepFix":
      return (
        <div className="flex w-full flex-col items-start gap-2">
          <WellNote className="px-1">
            {t("preparationFailed", {
              names: well.names.join(", ") || t("bookPreparation"),
            })}
          </WellNote>
          <BookPrepRetryAction
            unitIds={well.unitIds}
            label={label("tryAgain")}
            onDefault={onDefault}
          />
        </div>
      );
    case "printFix":
      return (
        <PrintFixAction
          unitId={well.unitId}
          page={well.page}
          code={well.code}
          onOpenUnit={onOpenUnit}
          onOrder={onOrder}
          onDefault={onDefault}
        />
      );
    case "order":
      return <OrderAction onOrder={onOrder} onDefault={onDefault} />;
    case "whichName":
      return (
        <div className="flex flex-wrap gap-2">
          {well.pending.people.map((person) => (
            <Quiet key={person.id} kind="option" onClick={() => void tap(person.name, () => chooseTargetPerson(person))}>
              <CharacterAvatar
                project={project}
                characterId={person.id}
                name={person.name}
                className="size-7 text-[10px]"
              />
              {person.name}
            </Quiet>
          ))}
        </div>
      );
    case "redraw":
      return <RedrawAction request={well.request} onDefault={onDefault} />;
    case "agentConfirm":
    case "agentAsk":
    case "agentBlocked":
    case "sparksOffer":
    case "undoConflict":
      return <AgentWellBody well={well} onView={onView} onDefault={onDefault} />;
  }
}

function StyleChoiceWell({ project }: { project: Project }) {
  const t = useGuideT("chrome");
  const list = useGuideList();
  const artStyles = useAppConfigStore((s) => s.artStyles);
  const styles = useMemo(() => resolveArtStyles(artStyles), [artStyles]);
  // The style tap starts the portraits at this quote, so it is shown before the tap.
  const mayUseGenerationReference = styles.some((style) => style.generationReference);
  const start = useMemo(
    () => styleChoiceStartUnits(project, { mayUseGenerationReference }),
    [mayUseGenerationReference, project],
  );
  const units = useStableUnits(start.units);
  const key = units.length > 0 ? quoteKey("portraits", units) : null;
  const ensureQuote = useChatStudio((s) => s.ensureQuote);
  const slot = useChatStudio((s) => (key ? s.quotes[key] : undefined));
  useEffect(() => {
    if (key) void ensureQuote(key, "portraits", units);
    // `units` is folded into `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ensureQuote]);
  const quote = slot?.status === "ready" ? slot.quote : null;
  const pick = (id: string, name: string) =>
    void useChatStudio.getState().tap(
      name,
      () => chooseAndStartPortraits(() => chooseStyle(id), quote ? quote.maximumSparks : null),
      {
        undoable: true,
        reply: [{ key: "styleChanged", priority: "result", vars: { what: name } }],
      },
    );

  return (
    <section className="flex w-full min-w-0 basis-full flex-col gap-3">
      {start.names.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-600">
          <Sparkles className="size-3 text-ink-400" aria-hidden />
          <span>{t("styleStartsPortraits", { names: list(start.names) })}</span>
          <span className="font-medium text-ink-800">
            {quote ? t("sparks", { sparks: quote.maximumSparks }) : t("estimating")}
          </span>
        </p>
      )}
      <StyleChooser
        styles={styles}
        initialId={project.config.artStyle.presetId}
        onChoose={(style) => pick(style.id, style.label)}
      />
    </section>
  );
}

function DrawingAssignWell({
  project,
  people,
  onView,
}: {
  project: Project;
  people: { id: string; name: string }[];
  onView: (view: BookViewId) => void;
}) {
  const t = useGuideT("chrome");
  const tap = useChatStudio((s) => s.tap);
  const choose = (text: string, apply: () => Promise<unknown>) => void tap(text, apply, { undoable: true });
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        {people.map((person) => (
          <Quiet key={person.id} kind="option" onClick={() => choose(person.name, () => assignStagedDrawing(person.id))}>
            <CharacterAvatar
              project={project}
              characterId={person.id}
              name={person.name}
              className="size-7 text-[10px]"
            />
            {person.name}
          </Quiet>
        ))}
        <Quiet kind="option" onClick={() => choose(t("someoneElse"), () => makeStagedDrawingNewCast().then(() => onView("cast")))}>
          {t("someoneElse")}
        </Quiet>
        <Quiet subtle onClick={() => choose(t("styleOnly"), keepStagedDrawingForStyleOnly)}>
          {t("styleOnly")}
        </Quiet>
      </div>
    </div>
  );
}

/** A secondary choice: white, ink ring. Coral is kept for the paid action. */
function Quiet({
  onClick,
  children,
  subtle,
  kind,
  onDefault,
}: {
  onClick: () => void;
  children: React.ReactNode;
  subtle?: boolean;
  /** One of several answers rather than the card's one action. */
  kind?: "option";
  onDefault?: (run: (() => void) | null) => void;
}) {
  useDefault(onDefault, onClick);
  return (
    <WellButton kind={subtle ? "quiet" : kind ?? "commit"} onClick={onClick}>
      {children}
    </WellButton>
  );
}

/** Own words: the one button while the parent writes, and what happens after it. */
function StoryDoneWell({ onDefault }: { onDefault: (run: (() => void) | null) => void }) {
  const label = useGuideLabel();
  const t = useGuideT("chrome");
  const handOver = useHandOverStory();
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <Quiet onClick={handOver} onDefault={onDefault}>
        {label("storyIsReady")}
        <ArrowRight className="size-4" aria-hidden />
      </Quiet>
      <span className="text-xs leading-snug text-ink-500">{t("storyDoneHint")}</span>
    </div>
  );
}

/** Own words, once: a note for the pictures in the parent's words, or Skip (the default). */
function PictureNotesWell({ onDefault }: { onDefault: (run: (() => void) | null) => void }) {
  const label = useGuideLabel();
  const t = useGuideT("chrome");
  const tap = useChatStudio((s) => s.tap);
  const savePictureNotes = useChatStudio((s) => s.savePictureNotes);
  const [text, setText] = useState("");
  const skip = () => void tap(label("skip"), () => savePictureNotes(""));
  useDefault(onDefault, skip);
  const keep = () => {
    const notes = text.trim();
    if (!notes) return;
    void tap(notes, () => savePictureNotes(notes), {
      undoable: true,
      reply: [{ key: "pictureNotesSaved", priority: "result" }],
    });
  };
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        keep();
      }}
    >
      <textarea
        value={text}
        rows={2}
        maxLength={PICTURE_NOTES_MAX}
        aria-label={t("taskPictureNotes")}
        placeholder={t("pictureNotesPlaceholder")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            keep();
          }
        }}
        className={cn("w-full resize-none px-3 py-2 leading-snug", WELL_FIELD_CLASS)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <WellButton type="submit" kind="commit" disabled={!text.trim()}>
          {label("keepPictureNotes")}
        </WellButton>
        <Quiet subtle onClick={skip}>
          {label("skip")}
        </Quiet>
      </div>
    </form>
  );
}

/** The two answers to "spread it or keep it short?", and nothing else. */
function HardcoverChoice({
  pages,
  min,
  onChoose,
  onDefault,
}: {
  pages: number;
  min: number;
  onChoose: (text: string, apply: () => Promise<unknown>) => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const spread = () => onChoose(label("spreadIt"), () => decideHardcover("thin"));
  useDefault(onDefault, spread);
  const options = [
    { id: "thin", title: label("spreadIt"), hint: t("spreadItHint", { pages: min }), run: spread },
    {
      id: "keep",
      title: label("keepShort"),
      hint: t("keepShortHint", { pages }),
      run: () => onChoose(label("keepShort"), () => decideHardcover("keep")),
    },
  ];
  return (
    <WellTileGroup className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map((option) => (
        <WellTile key={option.id} title={option.title} hint={option.hint} onClick={option.run} />
      ))}
    </WellTileGroup>
  );
}

/**
 * The words do not fit their pages at the reading size: smaller text that
 * still reads well, or more pages. Enter takes neither: both change the book.
 */
function TextFitChoice({
  well,
  onChoose,
}: {
  well: Extract<WellItem, { kind: "textFitChoice" }>;
  onChoose: (text: string, apply: () => Promise<unknown>) => void;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const pt = (value: number) => String(Math.round(value * 2) / 2);
  const options = [
    ...(well.smaller
      ? [
          {
            id: "smaller",
            title: label("smallerText"),
            hint: t("textFitSmallerHint", { pt: pt(well.smaller.pt), from: pt(well.readingPt), pages: well.smaller.pages }),
            run: () => onChoose(label("smallerText"), () => decideTextFit("smaller")),
          },
        ]
      : []),
    {
      id: "pages",
      title: label("morePages"),
      hint: t("textFitPagesHint", { pages: well.pagesAtReading, pt: pt(well.readingPt) }),
      run: () => onChoose(label("morePages"), () => decideTextFit("pages")),
    },
  ];
  return (
    <WellTileGroup className={`grid w-full grid-cols-1 gap-2 ${options.length > 1 ? "sm:grid-cols-2" : ""}`}>
      {options.map((option) => (
        <WellTile key={option.id} title={option.title} hint={option.hint} onClick={option.run} />
      ))}
    </WellTileGroup>
  );
}

/** "Is it for 3-year-olds?": yes, or another age group. Typing an age answers it too. */
function AudienceConfirm({
  bandId,
  turningBandId,
  optional,
  differ,
  onDefault,
}: {
  bandId: string;
  /** The group a child who is almost the next age is about to enter: offered beside the suggestion. */
  turningBandId?: string;
  optional?: boolean;
  differ?: boolean;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const tap = useChatStudio((s) => s.tap);
  const chooseAudience = useChatStudio((s) => s.chooseAudience);
  const skipOwnAudience = useChatStudio((s) => s.skipOwnAudience);
  const keepOwnAudience = useChatStudio((s) => s.keepOwnAudience);
  const currentId = useProjectsStore((s) => s.current()?.config.ageRangeId);
  const audience = useAppConfigStore((s) => s.audience);
  const bands = useMemo(() => enabledAudienceProfiles(audience), [audience]);
  const suggested = resolveAudienceProfile(bandId, audience);
  const bandText = (band: AudienceProfile): string => {
    if (band.maxMonths < 24) return t("bandMonths", { min: band.minMonths, max: band.maxMonths });
    const min = Math.floor(band.minMonths / 12);
    const max = Math.floor(band.maxMonths / 12);
    return min === max ? t("bandYear", { n: min }) : t("bandYears", { min, max });
  };
  const pick = (band: AudienceProfile, text: string) =>
    void tap(text, () => chooseAudience(band.id), { undoable: true });
  const yes = () => pick(suggested, t("audienceYes", { band: bandText(suggested) }));
  useDefault(onDefault, yes);
  const current = resolveAudienceProfile(currentId, audience);
  const turningBand = turningBandId && turningBandId !== suggested.id ? bands.find((band) => band.id === turningBandId) : undefined;
  const others = bands.filter((band) => band.id !== suggested.id && band.id !== turningBand?.id);
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <Quiet onClick={yes}>{t("audienceYes", { band: bandText(suggested) })}</Quiet>
        {turningBand ? <Quiet kind="option" onClick={() => pick(turningBand, bandText(turningBand))}>{bandText(turningBand)}</Quiet> : null}
        {differ ? (
          <Quiet subtle onClick={() => void tap(t("audienceKeep", { band: bandText(current) }), keepOwnAudience, { undoable: true })}>
            {t("audienceKeep", { band: bandText(current) })}
          </Quiet>
        ) : null}
        {optional ? (
          <Quiet subtle onClick={() => void tap(label("skip"), skipOwnAudience, { undoable: true })}>
            {label("skip")}
          </Quiet>
        ) : null}
      </div>
      {others.length > 0 ? (
        <div className="flex w-full flex-col items-start gap-1.5">
          <span className="px-1 text-xs text-ink-500">{t("audienceOther")}</span>
          <div className="flex flex-wrap gap-1.5">
            {others.map((band) => (
              <WellChip key={band.id} onClick={() => pick(band, bandText(band))}>
                {bandText(band)}
              </WellChip>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** A started job answers the skill's well; the journey's own well takes over from here. */
async function startedFromWell(started: Promise<boolean>): Promise<boolean> {
  const ok = await started;
  if (ok) useChatStudio.getState().clearAgentWell();
  return ok;
}

/** A paid button that started its job is the reader's answer, so it joins the conversation. */
function echoWhenStarted(
  label: string,
  start: (quote: GenerationQuote) => Promise<boolean | void>,
  reply?: (quote: GenerationQuote) => GuideLineCandidate[],
): (quote: GenerationQuote) => Promise<boolean | void> {
  return async (quote) => {
    const started = await start(quote);
    if (started !== false) {
      void useChatStudio.getState().tap(label, async () => {}, reply ? { reply: reply(quote) } : undefined);
    }
    return started;
  };
}

/** Said once drawing starts: how long, and that the email goes out on its own. */
function drawingStarted(): (quote: GenerationQuote) => GuideLineCandidate[] {
  return (quote) => [
    {
      key: "pagesStarted",
      priority: "result",
      vars: { what: bookDrawDuration(quote.units, useAppConfigStore.getState().latencyStats) },
    },
  ];
}

/**
 * The pages' frozen price, while it holds for exactly what the book still
 * needs ("Start with the cover"). Re-checked each minute, so the card falls
 * back to a fresh price the moment the freeze ends.
 */
function useFrozenPages(project: Project, units?: GenerationQuoteUnit[]): GenerationQuote | null {
  const [now, setNow] = useState(() => Date.now());
  const freeze = authoringOf(project).pagesFreeze;
  useEffect(() => {
    if (!freeze) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [freeze]);
  const wanted = units ?? drawBookUnits(project);
  const key = wanted.map((unit) => unit.id).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => frozenPagesQuote(freeze, wanted, now), [freeze?.until, freeze?.quote.id, key, now >= (freeze?.until ?? Infinity)]);
}

/** The same units keep the same array, so a book edit that doesn't change them doesn't re-quote. */
function useStableUnits(units: GenerationQuoteUnit[]): GenerationQuoteUnit[] {
  const key = units.map((unit) => `${unit.id}:${unit.action}:${unit.kind}:${unit.refs ?? ""}`).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => units, [key]);
}

function useDefault(onDefault: ((run: (() => void) | null) => void) | undefined, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!onDefault) return;
    onDefault(() => latest.current());
    return () => onDefault(null);
  }, [onDefault]);
}

function PortraitsAction({
  project,
  castIds,
  label,
  onDefault,
}: {
  project: Project;
  castIds: string[];
  label: string;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const units = useStableUnits(portraitUnits(project, castIds));
  const cast = namedCast(briefOf(project.config)).filter(
    (member) => castIds.includes(member.id) && isPerson(member),
  );
  return (
    <div className="flex w-full flex-col gap-3">
      {cast.length > 0 && (
        <WellPanel className="p-3">
          <WellLabel className="mb-2.5 px-0">{t("ageForPortrait")}</WellLabel>
          <div className="flex flex-col gap-2">
            {cast.map((member) => (
              <PortraitAgeRow key={member.id} project={project} member={member} />
            ))}
          </div>
        </WellPanel>
      )}
      <PaidAction
        purpose="portraits"
        units={units}
        label={label}
        start={echoWhenStarted(label, (quote) => startedFromWell(startPortraits(quote)))}
        onDefault={onDefault}
      />
    </div>
  );
}

/**
 * Pictures still to draw. After "Start with the cover" these are the pages, at
 * the price frozen for them while the freeze lasts.
 */
function BookFinishWell({
  project,
  error,
  missing,
  onDefault,
}: {
  project: Project;
  error?: string;
  missing: number;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const frozenPages = useFrozenPages(project);
  return (
    <div className="flex w-full flex-col items-start gap-2">
      {frozenPages && !error ? (
        <FrozenPagesNote
          pages={frozenPages.units.length}
          sparks={frozenPages.maximumSparks}
          until={frozenPages.frozenUntil ?? frozenPages.expiresAt}
        />
      ) : (
        <WellNote className="px-1">
          {error ? t("bookRefused", { error }) : t("bookMissing", { count: missing })}
        </WellNote>
      )}
      {/* Always a way forward. A run the server gave up on (`settled`) still
          leaves pictures undrawn, and the reader must be able to ask again;
          only what comes out is ever charged. */}
      <BookUpdateAction project={project} label={t("finishBook")} onDefault={onDefault} />
    </div>
  );
}

function DrawBookAction({
  project,
  label,
  onDefault,
}: {
  project: Project;
  label: string;
  onDefault?: (run: (() => void) | null) => void;
}) {
  const stable = useStableUnits(useMemo(() => drawBookUnits(project), [project]));
  const coversLabel = useGuideT("chrome")("coversFirst");
  const locale = useLocale();
  return (
    <PaidAction
      purpose="book"
      units={stable}
      label={label}
      start={echoWhenStarted(label, (quote) => startedFromWell(startDrawBook(quote)), drawingStarted())}
      onDefault={onDefault}
      whenShort={({ quote, balance, starting, run }) => (
        <CoversFirstOption
          quote={quote}
          balance={balance}
          starting={starting}
          onStart={() =>
            run(echoWhenStarted(coversLabel, (q) => startedFromWell(startCoversFirst(q)), coversStarted(locale)))
          }
        />
      )}
    />
  );
}

/** Said once the covers start: the pages wait at their price, until when. */
function coversStarted(locale: string): (quote: GenerationQuote) => GuideLineCandidate[] {
  return (quote) => {
    const freeze = authoringOf(useProjectsStore.getState().current() ?? { authoringState: undefined }).pagesFreeze;
    const pages = freeze?.quote ?? coversFirstSplit(quote)?.pages;
    return [
      {
        key: "coversStarted",
        priority: "result",
        vars: {
          count: pages?.units.length ?? 0,
          sparks: String(pages?.maximumSparks ?? 0),
          what: freeze ? freezeEndLabel(freeze.until, locale) : "",
        },
      },
    ];
  };
}

function BookUpdateAction({
  project,
  label,
  onDefault,
}: {
  project: Project;
  label: string;
  onDefault: (run: (() => void) | null) => void;
}) {
  const stable = useStableUnits(useMemo(() => drawBookUnits(project), [project]));
  const frozen = useFrozenPages(project, stable);
  return (
    <PaidAction
      purpose="book"
      units={stable}
      preset={frozen}
      extraKey={frozen ? "book-frozen" : "book-update"}
      label={label}
      start={echoWhenStarted(label, startBookUpdate, drawingStarted())}
      onDefault={onDefault}
    />
  );
}

function ManuscriptChoice({ onDefault }: { onDefault: (run: (() => void) | null) => void }) {
  const label = useGuideLabel();
  const keep = useChatStudio((s) => s.keepManuscript);
  const asIdea = useChatStudio((s) => s.useManuscriptAsIdea);
  const pending = useChatStudio((s) => s.pendingManuscript);
  const tap = useChatStudio((s) => s.tap);
  return (
    <div className="flex flex-wrap gap-2">
      <Quiet onClick={() => void tap(label("useMyStory"), () => keep(pending ?? ""), { undoable: true })} onDefault={onDefault}>
        {label("useMyStory")}
      </Quiet>
      <Quiet onClick={() => void tap(label("useAsIdea"), asIdea, { undoable: true })} subtle>
        {label("useAsIdea")}
      </Quiet>
    </div>
  );
}

function PeopleRow({
  project,
  selectedId,
  onSelect,
  onReview,
}: {
  project: Project;
  selectedId: string | null;
  onSelect: (member: { id: string; name: string }) => void;
  onReview: () => void;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const cast = namedCast(briefOf(project.config)).filter((member) => member.name.trim());
  if (cast.length === 0) return null;
  const places = (project.anchors ?? []).filter((anchor) => anchor.include && anchor.type === "place");
  return (
    <div className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1">
        <span className="block text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">{t("people")}</span>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {cast.map((member) => {
            const picked = selectedId === member.id;
            return (
              <button
                key={member.id}
                type="button"
                aria-pressed={picked}
                onClick={() => onSelect(member)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-0.5 text-xs font-medium text-ink-800 ring-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400",
                  picked
                    ? "bg-magic-50 text-magic-900 ring-2 ring-magic-500"
                    : "bg-white ring-ink-900/10 hover:ring-magic-300",
                )}
              >
                <CharacterAvatar
                  project={project}
                  characterId={member.id}
                  name={member.name}
                  className="size-6 text-[10px]"
                />
                <span className="max-w-24 truncate">{member.name}</span>
              </button>
            );
          })}
        </div>
        {places.length > 0 && (
          <span className="mt-1 block truncate text-xs text-ink-500">
            {t("places")}: <span className="font-medium text-ink-800">{places.map((place) => place.name).join(", ")}</span>
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={onReview}
        className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-magic-700 ring-1 ring-magic-200 transition hover:bg-magic-50 hover:ring-magic-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
      >
        {label("reviewPeople")}
      </button>
    </div>
  );
}

function BookLookRow({ project, onChange }: { project: Project; onChange: () => void }) {
  const t = useGuideT("chrome");
  const artStyles = useAppConfigStore((s) => s.artStyles);
  const styles = useMemo(() => resolveArtStyles(artStyles), [artStyles]);
  const current = styles.find((style) => style.id === project.config.artStyle.presetId);
  const referenceUrl = useBlobUrl(project.config.artStyle.referenceArt?.[0]?.blobId);
  // Without a drawing to show, the look's own picture: the admin's, or the first
  // cover this reader drew in it.
  const lookStrip = useStyleStrip({
    key: project.config.artStyle.customStyle?.id ?? project.config.artStyle.presetId,
    adminExamples: current?.examples,
    limit: 1,
  });
  const [lookUrl] = useStylePreviewUrls(lookStrip);
  const imageUrl = referenceUrl ?? lookUrl;
  const styleName =
    referenceUrl && project.config.artStyle.derivedFromNames?.[0]
      ? project.config.artStyle.derivedFromNames.join(", ")
      : current?.label ?? t("look");
  return (
    <div className="flex w-full items-center justify-between gap-3 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-paper-300 ring-1 ring-ink-900/8">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={t("look")}
              className={cn(
                "size-full bg-white",
                referenceUrl ? "object-contain p-0.5" : "object-cover",
              )}
            />
          ) : (
            <ImagePlus className="size-4 text-ink-400" aria-hidden />
          )}
        </span>
        <div className="min-w-0">
          <span className="block text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">{t("look")}</span>
          <span className="mt-0.5 block truncate text-sm font-medium text-ink-900">{styleName}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onChange}
        className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-magic-700 ring-1 ring-magic-200 transition hover:bg-magic-50 hover:ring-magic-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
      >
        {t("changeLook")}
      </button>
    </div>
  );
}

function PageRetryAction({
  unitId,
  label,
  onDefault,
}: {
  unitId: string;
  label: string;
  onDefault: (run: (() => void) | null) => void;
}) {
  const project = useProjectsStore((s) => s.current());
  const units = useStableUnits(project ? pageRetryUnits(project, unitId) : []);
  return (
    <PaidAction
      purpose="redraw"
      units={units}
      extraKey="retry"
      label={label}
      start={echoWhenStarted(label, startPageRetry)}
      onDefault={onDefault}
    />
  );
}

/**
 * A page that would print wrong, with its one fix: text near the edge moves
 * inward in place (free, nothing is redrawn); a page with nothing on it is drawn.
 */
function PrintFixAction({
  unitId,
  page,
  code,
  onOpenUnit,
  onOrder,
  onDefault,
}: {
  unitId: string;
  page: number | null;
  code: PreflightCode;
  onOpenUnit: (unitId: string) => void;
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const tap = useChatStudio((s) => s.tap);
  const { pages, design } = useStudio();
  const setDesign = useProjectsStore((s) => s.setDesign);
  const where = page ? t("printPage", { n: page }) : t("printThisPage");

  if (code === "page-has-no-artwork") {
    return (
      <div className="flex w-full flex-col items-start gap-2">
        <WellNote className="px-1">{t("printBlank", { where })}</WellNote>
        <PageRetryAction unitId={unitId} label={t("drawThisPage")} onDefault={onDefault} />
      </div>
    );
  }

  const moveInward = async () => {
    const target = pages.find((p) => p.id === unitId);
    const current = design.pages[unitId];
    if (!target || !current) {
      useChatStudio.setState({ error: "That page isn't in the book any more, so there's no text to move." });
      return;
    }
    await setDesign({ ...design, pages: { ...design.pages, [unitId]: insetPageText(target, current, true) } });
  };
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <WellNote className="px-1">{t("printTextEdge", { where })}</WellNote>
      <div className="flex flex-wrap gap-2">
        <Quiet
          onClick={() => void tap(t("moveTextInward"), moveInward, { undoable: true })}
          onDefault={onDefault}
        >
          {t("moveTextInward")}
        </Quiet>
        <Quiet subtle onClick={() => onOpenUnit(unitId)}>
          {label("showMe")}
        </Quiet>
        {/* Text near the edge is a judgment call, as the order screen says too: never a wall. */}
        <Quiet subtle onClick={onOrder}>
          {t("orderAnyway")}
        </Quiet>
      </div>
    </div>
  );
}

function BookPrepRetryAction({
  unitIds,
  label,
  onDefault,
}: {
  unitIds: string[];
  label: string;
  onDefault: (run: (() => void) | null) => void;
}) {
  const project = useProjectsStore((s) => s.current());
  const units = useStableUnits(project ? anchorRetryUnits(project, unitIds) : []);
  return (
    <PaidAction
      purpose="book"
      units={units}
      extraKey="preparation-retry"
      label={label}
      start={echoWhenStarted(label, startAnchorRetry)}
      onDefault={onDefault}
    />
  );
}

function RedrawAction({
  request,
  onDefault,
}: {
  request: RedrawRequest;
  onDefault: (run: (() => void) | null) => void;
}) {
  const label = useGuideLabel();
  const { target } = request;
  const project = useProjectsStore((s) => s.current());
  const parts = project ? redrawQuoteParts(project, request) : null;
  const units = useStableUnits(parts?.units ?? []);
  // One button for everyone the sentence named: one price, one tap.
  const text =
    target.kind === "person" || request.pages?.length ? label("redrawTarget", { names: redrawNames(request) }) : label("redrawPage");
  return (
    <PaidAction
      purpose="redraw"
      units={units}
      extraKey={parts?.extraKey ?? ""}
      label={text}
      start={echoWhenStarted(text, async (quote) => {
        const started = await startRedraw(quote, redrawInstructions(request), request.region);
        // This card's own request is done once it has started; other redraws leave it alone.
        if (started !== false) useChatStudio.getState().clearRedraw();
        return started;
      })}
      onDefault={onDefault}
    />
  );
}

/**
 * The way out once the book is ordered: when, and where to follow it, with more
 * copies a quiet step away. Enter no longer opens the checkout. Before any
 * order, the Order button as always.
 */
function OrderedOrAction({
  onOrder,
  onDefault,
}: {
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
}) {
  const t = useGuideT("chrome");
  const locale = useLocale();
  const projectId = useProjectsStore((s) => s.current()?.id ?? null);
  const full = useAuthStore((s) => s.accessLevel === "full");
  const watchOrders = useOrdersStore((s) => s.watch);
  const openOrders = useAccountUiStore((s) => s.openOrders);
  useEffect(() => {
    if (full) watchOrders();
  }, [full, watchOrders]);
  const ordered = useOrdersStore((s) =>
    projectId
      ? s.orders
          .filter((order) => order.projectId === projectId && order.stage !== "cancelled")
          .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null
      : null,
  );
  useEffect(() => {
    if (ordered) onDefault(null);
  }, [ordered, onDefault]);
  if (!ordered) return <OrderAction onOrder={onOrder} onDefault={onDefault} quiet />;
  const date = new Date(ordered.createdAt ?? Date.now()).toLocaleDateString(locale, { day: "numeric", month: "long" });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-success-50 px-3 text-xs font-semibold text-success-700 ring-1 ring-success-200">
        <Check className="size-3.5" aria-hidden />
        {t("orderedOn", { date })}
      </span>
      <Button type="button" variant="secondary" size="sm" onClick={openOrders}>
        {t("trackOrder")}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onOrder}>
        {t("orderMore")}
      </Button>
    </div>
  );
}

function OrderAction({
  onOrder,
  onDefault,
  quiet = false,
}: {
  onOrder: () => void;
  onDefault: (run: (() => void) | null) => void;
  quiet?: boolean;
}) {
  const label = useGuideLabel();
  const t = useGuideT("chrome");
  const price = useOrderPrice();
  useDefault(onDefault, onOrder);
  return (
    <Button
      type="button"
      onClick={onOrder}
      variant={quiet ? "secondary" : "primary"}
      size={quiet ? "sm" : "md"}
    >
      {label("orderBook")}
      {price && (
        <span className={quiet ? "font-normal text-ink-500" : "font-normal text-white/85"}>
          · {price.exact ? price.text : t("orderFrom", { price: price.text })}
        </span>
      )}
      <ArrowRight className="size-4" />
    </Button>
  );
}

/**
 * "from" the cheapest format printed at this book's size, until checkout knows
 * the binding. When only one format prints at this size, its price is exact.
 */
export function useOrderPrice(): { text: string; exact: boolean } | null {
  const project = useProjectsStore((s) => s.current());
  const { sizes, currency } = useOfferableFormats();
  if (!project) return null;
  const size = sizes.find((option) => option.key === trimKey(bookProductForConfig(project.config)));
  if (!size || size.cheapest == null) return null;
  return {
    text: formatMoney(typeof navigator === "undefined" ? "en" : navigator.language, size.cheapest, currency),
    exact: size.formats.length === 1,
  };
}


