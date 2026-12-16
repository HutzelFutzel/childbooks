"use client";

/**
 * The Chat studio: one conversation and the book it is making.
 *
 * Where everything sits is a pure function of the book and the window
 * (`core/guide/layout.ts`): the chat alone in the middle until the book has
 * something to show, then the chat on the left — the wider side while a choice
 * is still open — and the book on the right. Once the pages are the work, the
 * book takes the room back. Page focus opens a page for direct edits. On a
 * phone the live choice fills the screen; otherwise the book does, with the
 * composer docked at the bottom.
 *
 * Nothing here decides what happens next. The journey is derived from the book
 * and its live jobs (`useChatJourney`), the background work follows the book
 * (`useChatDrivers`), and every edit on the book pane goes through the same
 * project store the rest of the studio uses.
 */
import { EditStage } from "./edit/EditStage";
import type { AgentWell as ChatStudioAgentWell } from "../../state/guideAgent";
import { BusyPill, showBusy, useBusyPhrase } from "./book/BusyPill";
import { useBookBusy } from "../../state/useBookBusy";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bookProductForConfig } from "../../core/book";
import { bindingNoun } from "../../core/fulfillment/lulu/products";
import { describePages, interiorUnitIds, pagesNamedIn } from "../../core/book/pageRefs";
import { COVER_BACK_ID, COVER_FRONT_ID, SPINE_ID } from "../../core/types";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { ArrowRight, Loader2, MessageCircle, MessagesSquare, PenLine, Wand2, X } from "lucide-react";
import { activityInThread, cardPlaceholderKind, ENTER_NEVER_ACCEPTS, guideActivity, type GuideActivity } from "../../core/guide/activity";
import { currentPortrait } from "../../core/guide/portrait";
import { authoringOf } from "../../core/guide/projectState";
import type { BookViewId } from "../../core/guide/journey";
import type { GuideIdea } from "../../core/guide/agent/ideas";
import { guideLayout, type GuideLayout } from "../../core/guide/layout";
import type { GuideTarget } from "../../core/guide/target";
import type { GuideMessage } from "../../core/guide/session";
import type { Project } from "../../core/types";
import { briefOf, namedCast } from "../../core/story/brief";
import { wantsVerse } from "../../core/story/verseBrief";
import { anchorImageIsCurrent } from "../../core/book/anchorFreshness";
import { guideCopy } from "../../core/guide/copy";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useCheckoutReturn } from "../../state/checkoutReturn";
import { useCheckoutUiStore } from "../../state/checkoutUiStore";
import { chatLocaleOf, messageText, useChatStudio } from "../../state/chatStudio";
import { markExcerpt } from "../../core/story/storyMark";
import { useRevisionActivity } from "./useRevisionActivity";
import { takeMark, useStoryMark } from "../../state/storyMark";
import { setProjectConflictResolver, useProjectsStore } from "../../state/projectsStore";
import { mergeBooks } from "../../core/guide/merge";
import { CheckoutStage, type EbookAccess } from "../checkout/CheckoutStage";
import { useMilestoneReached, usePreviewReached } from "../studio/useMilestoneReached";
import { reportGuideEventRemote } from "../../platform/aiClient";
import { useAuthStore } from "../../state/authStore";
import { Drawer } from "../components/Drawer";
import { cn } from "../lib/cn";
import { StudioProvider, useStudio } from "../studio/StudioContext";
import { rememberPreviewBook } from "../studio/editEntry";
import { CastView } from "./book/CastView";
import { PageFocus } from "./book/PageFocus";
import { PagesView } from "./book/PagesView";
import { useBookRemaining } from "./book/useUnitDrawState";
import { DrawLockVoice } from "./book/DrawLockVoice";
import { StoryView } from "./book/StoryView";
import { StyleView } from "./book/StyleView";
import { dispIndexOf, dispUnitIds, unitTarget } from "./book/units";
import { usePrintCheck } from "./book/usePrintCheck";
import { ModeSwitch, type BookMode } from "./book/ModeSwitch";
import { ViewSwitch } from "./book/ViewSwitch";
import {
  barDivider,
  bookBarSurface,
  magicTone,
  primaryAction,
  segmentItem,
  segmentTrack,
  statusPill,
} from "../layout/chrome";
import { ChatThread } from "./chat/ChatThread";
import { Composer } from "./chat/Composer";
import { ComposerWell, useOrderPrice } from "./chat/ComposerWell";
import { activeQuestion } from "../../core/guide/questions";
import { IdeaChips, useIdeaPlaceholder } from "./chat/IdeaChips";
import { IdeaMenu } from "./chat/IdeaMenu";
import { HeldQuestions } from "./chat/HeldQuestions";
import { ChatErrorLine } from "./chat/ChatErrorLine";
import { ConflictCard } from "./chat/ConflictCard";
import { GuideAvatar } from "./chat/GuideAvatar";
import { GuideCharacter } from "./chat/GuideCharacter";
import { useJobsStore } from "../../state/jobsStore";
import { WorkingCard } from "./chat/WorkingCard";
import { poseForActivity, type GuidePose } from "../../core/guide/poses";
import { JourneyStrip, useChapterArrival } from "./chat/JourneyStrip";
import { OpeningScene } from "./chat/OpeningScene";
import { GuideIntl, useGuideLabel, useGuideList, useGuideT } from "./intl";
import { useHandOverStory } from "./useHandOverStory";
import { fadeFast, layoutMove, moveBase, moveSlow, paneIn } from "./motion";
import { useChatDrivers } from "./useChatDrivers";
import { useChatJourney, type ChatJourney, type ChatWell } from "./useChatJourney";
import { useGuideMemory } from "./useGuideMemory";
import { useCardHold, useWellConversation } from "./useWellConversation";
import { isQuietMessage, latestTurn } from "../../core/guide/conversation";
import { Button } from "../components/Button";

export function GuideStudio() {
  const project = useProjectsStore((s) => s.current());
  const open = useChatStudio((s) => s.open);
  const close = useChatStudio((s) => s.close);
  const projectId = project?.id ?? null;

  useEffect(() => {
    if (!projectId) return;
    void open(projectId);
    return () => close();
  }, [projectId, open, close]);

  // Two devices on one book: independent changes merge, the same change asks once.
  useEffect(() => {
    setProjectConflictResolver(({ base, mine, theirs }) => {
      const { project: merged, conflicts } = mergeBooks(base, mine, theirs);
      return conflicts.length > 0 ? { kind: "choose", conflicts, merged } : { kind: "merged", project: merged };
    });
    return () => setProjectConflictResolver(null);
  }, []);

  if (!project) return null;
  return (
    <GuideIntl>
      <DrawLockVoice />
      <StudioShell project={project} />
    </GuideIntl>
  );
}

function StudioShell({ project }: { project: Project }) {
  const journey = useChatJourney(project);
  const [ordering, setOrdering] = useState(false);
  // The editor's "order" button opens checkout here; everything else stays on
  // the conversation.
  const openOrder = useCallback(() => setOrdering(true), []);
  // Picking another binding at checkout changes the book's format; leaving
  // without ordering keeps it, so the chat says so instead of leaving it unnoticed.
  const skuAtOpen = useRef<string | null>(null);
  useEffect(() => {
    const live = useProjectsStore.getState().current();
    if (ordering) {
      skuAtOpen.current = live?.config.productSku ?? "";
      return;
    }
    const before = skuAtOpen.current;
    skuAtOpen.current = null;
    if (!before || !live?.config.productSku) return;
    const was = bookProductForConfig({ productSku: before }).binding;
    const now = bookProductForConfig(live.config).binding;
    if (was === now) return;
    useChatStudio
      .getState()
      .say([{ key: "formatChangedAtCheckout", priority: "result", vars: { what: bindingNoun(now) } }], { unprompted: true });
  }, [ordering]);
  // Paid in place: the confirmation takes over, and the checkout behind it closes.
  const confirming = useCheckoutUiStore((s) => s.confirmation?.kind === "order");
  useEffect(() => {
    if (confirming) setOrdering(false);
  }, [confirming]);
  // Back from a payment that wasn't completed: the checkout as it was left.
  const reopenCheckout = useCheckoutReturn((s) => s.reopen);
  useEffect(() => {
    if (reopenCheckout && useCheckoutReturn.getState().takeReopen()) setOrdering(true);
  }, [reopenCheckout]);
  return (
    <StudioProvider project={project} pagesOpen={journey.locked} onOpenOrder={openOrder}>
      <ChatShell project={project} journey={journey} ordering={ordering} onOrdering={setOrdering} />
    </StudioProvider>
  );
}

/** The step card's Enter default while a reply beside it takes Enter. */
function ignoreDefault(): void {}

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth));
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

function ChatShell({
  project,
  journey,
  ordering,
  onOrdering,
}: {
  project: Project;
  journey: ChatJourney;
  ordering: boolean;
  onOrdering: (open: boolean) => void;
}) {
  useChatDrivers(project, journey);
  // What only the browser can see, for the flow comparison: the setup was locked,
  // the book became finished, and the reader opened the order panel. The last is
  // reported from `ordering` — what they opened — not from the journey, which only
  // says the book is ready for it.
  useMilestoneReached(project.id, journey.locked, "setupLocked");
  useMilestoneReached(project.id, journey.phase === "order", "finished");
  usePreviewReached(project.id, ordering);
  // Every opening, not just the first: coming back to the order panel after
  // thinking about it is itself something the funnel should see. (The milestone
  // above keeps only the first, which is what the arm comparison needs.)
  useEffect(() => {
    if (ordering) reportGuideEventRemote({ projectId: project.id, kind: "orderOpened" });
  }, [ordering, project.id]);
  usePrintCheck(project, journey.locked && journey.pages.total > 0 && journey.pages.done === journey.pages.total);
  // The unsent sentence: while there is one, a question on another subject waits (`questionFocus.ts`).
  const memory = useGuideMemory(project.id);
  const { holding, hold } = useCardHold();
  const talk = useWellConversation(project, journey, holding, { drafting: Boolean(memory.draft.trim()) });
  // The latest card: a reply beside the step card, else the step card.
  const liveWell = talk.beside ?? talk.well;

  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const { displays, pages, design, editingDispId, setEditingDisp } = useStudio();
  // The digital edition is sold from the same stage as the printed one, as an
  // equal choice at the top. Buying it needs a verified account; anyone else is
  // shown the choice with what unlocks it, instead of not seeing it at all.
  const ebookEnabled = useAppConfigStore((s) => s.pricingSettings.ebook.enabled);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const ebookAccess: EbookAccess = !ebookEnabled
    ? "off"
    : accessLevel === "full"
      ? "available"
      : accessLevel === "guest"
        ? "guest"
        : accessLevel === "unverified"
          ? "unverified"
          : "off";
  const session = useChatStudio((s) => s.session);
  const loaded = useChatStudio((s) => s.loaded);
  const sending = useChatStudio((s) => s.sending);
  const storyFocus = useChatStudio((s) => s.storyFocus);
  const chosenView = useChatStudio((s) => s.view);
  const chip = useChatStudio((s) => s.chip);
  const away = useChatStudio((s) => s.away);
  const wording = useAppConfigStore((s) => s.guide.wording);
  const store = useChatStudio.getState;

  const width = useWindowWidth();
  const [focusUnit, setFocusUnit] = useState<string | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [spread, setSpread] = useState(0);
  const layout: GuideLayout = guideLayout({ hasBook: journey.hasBook, width, focusRequested: focusUnit !== null });
  const locale = chatLocaleOf(project);

  const view: BookViewId | null =
    (chosenView && journey.views.includes(chosenView) ? chosenView : journey.suggestedView) ??
    journey.views[0] ??
    null;
  const bookLeads = journey.phase === "pages" || journey.phase === "order";
  // A finished book opens at its front cover.
  const finished = journey.phase === "order";
  // Only when nothing of the pages is on screen: a reader looking at a page, in Preview or Edit, is never moved.
  useEffect(() => {
    if (finished && view !== "pages" && focusUnit === null) setSpread(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);
  const selectionOnStage =
    layout === "mobile" &&
    (talk.well?.kind === "styleChoice" ||
      talk.well?.kind === "bookSetup" ||
      talk.well?.kind === "formatChoice" ||
      talk.well?.kind === "layoutChoice");

  const defaultRun = useRef<(() => void) | null>(null);
  const registerDefault = useCallback((run: (() => void) | null) => {
    defaultRun.current = run;
  }, []);

  const openUnit = useCallback(
    (unitId: string, target: BookViewId = "pages") => {
      store().setView(target);
      if (target === "pages") {
        const index = dispIndexOf(displays, unitId);
        if (index >= 0) setSpread(index);
        // In Edit the page on the canvas is the page: take it there, or the button seems to do nothing.
        if (focusUnit) {
          setFocusUnit(unitId);
          if (index >= 0) setEditingDisp(displays[index]!.id);
        }
      } else if (focusUnit) {
        setFocusUnit(null);
        setOverlay(false);
        store().setFocus(false);
      }
    },
    [displays, store, focusUnit, setEditingDisp],
  );

  // What "@" names in the message field: the finished book's pages, in the words the chat reads back.
  const mentions = useMemo(
    () =>
      journey.locked
        ? [
            ...interiorUnitIds(project).map((id, index) => ({
              id,
              label: t("page", { n: index + 1 }),
              text: t("page", { n: index + 1 }).toLowerCase(),
            })),
            { id: COVER_FRONT_ID, label: t("mentionFrontCover"), text: t("mentionFrontCover") },
            { id: COVER_BACK_ID, label: t("mentionBackCover"), text: t("mentionBackCover") },
          ]
        : undefined,
    [journey.locked, project, t],
  );

  // "Order the book", typed: the order screen opens here. The price and the buy button are on it.
  const orderRequest = useChatStudio((s) => s.orderRequest);
  const lastOrder = useRef(orderRequest);
  useEffect(() => {
    if (orderRequest === lastOrder.current) return;
    lastOrder.current = orderRequest;
    onOrdering(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderRequest]);

  // A reference in the chat ("show me page 12", a page the reader named) brings that page into view.
  const pageJump = useChatStudio((s) => s.pageJump);
  const lastJump = useRef(0);
  useEffect(() => {
    if (!pageJump || pageJump.nonce === lastJump.current) return;
    lastJump.current = pageJump.nonce;
    // A page that is already in front of the reader needs no move (and Edit stays Edit).
    if (store().looking.includes(pageJump.unitId)) return;
    openUnit(pageJump.unitId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageJump]);

  const send = (text: string) => {
    // A turn is still being answered: `send` would drop this message, so keep
    // it in the field (the composer holds its send button for the same reason).
    if (store().sending) return;
    memory.setDraft("");
    void store().send(text);
  };
  const edit = (message: GuideMessage) => {
    void store()
      .undo(message.id, { quiet: true })
      .then(() => memory.setDraft(message.text));
  };

  const opening = journey.phase === "opening";
  const cast = namedCast(briefOf(project.config));
  const activePortraitNames = cast
    .filter((member) => journey.activeUnitIds.has(member.id))
    .map((member) => member.name.trim())
    .filter(Boolean);
  const portraitActive = activePortraitNames.length > 0;
  // While the pictures draw the field stays open for questions, and says so.
  const drawingNow =
    authoringOf(project).drawBook?.phase === "cast" ||
    authoringOf(project).drawBook?.phase === "pages" ||
    portraitActive;
  // The pill follows the reader: what they selected; else the pages their sentence names, live as they type
  // (a typo like "page 18" with page 4 selected shows page 18, which is what will happen); else the pages in view.
  const looking = useChatStudio((s) => s.looking);
  const typedPages =
    journey.locked && view === "pages" && chip?.kind !== "person" && memory.draft.trim()
      ? pagesNamedIn(memory.draft, project).ids
      : [];
  const pagesLabel = (ids: readonly string[]) => {
    const text = describePages(project, ids);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const followingPages = journey.locked && view === "pages" && !chip && looking.length > 0;
  const chipTone: "pinned" | "typed" | "following" =
    typedPages.length > 0 ? "typed" : chip ? "pinned" : "following";
  const chipLabel =
    typedPages.length > 0
      ? pagesLabel(typedPages)
      : chip
        ? targetLabel(chip, t)
        : followingPages
          ? pagesLabel(looking)
          : null;
  const ideaPlaceholder = useIdeaPlaceholder(project, view, session.messages);
  // On the Story tab the composer says where its words go: the story. The
  // manuscript is where it is read and typed; changes are asked for here.
  const storyContext =
    view === "story" && !journey.locked && !opening && project.config.storyText.trim().length > 0;
  const composerFocus = useChatStudio((s) => s.composerFocus);
  // A marked passage is what the next message is about; it shows in the composer
  // and on the chips, and goes away with the message.
  const storyMark = useStoryMark((s) => s.mark);
  const markedPassage = storyContext && !chip ? storyMark : null;
  const bookDrawing =
    authoringOf(project).drawBook?.phase === "cast" || authoringOf(project).drawBook?.phase === "pages";
  // With a card open, the card asks; the field never repeats its question. It
  // says what a typed line would do beside this card instead.
  const cardOpen = !opening && liveWell !== null;
  // Nobody is in the book yet and the guide asked who: the field shows what an answer looks like.
  const question = useMemo(() => activeQuestion(journey, liveWell), [journey, liveWell]);
  const questionName =
    liveWell?.kind === "castLooks"
      ? chip?.kind === "person"
        ? chip.name
        : liveWell.name
      : cast[0]?.name.trim();
  const pictureChosen =
    journey.locked && chip !== null && chip.kind !== "person" && Boolean(project.illustrations?.[chip.unitId]);
  const answeringWho =
    !opening && journey.entry === "guided" && !journey.hasBook && journey.missing[0] === "names";
  const placeholder = opening
    ? t("startAnywhere")
    : sending
      ? t("sendingPlaceholder")
      : (drawingNow ? t(bookDrawing ? "drawingBookPlaceholder" : "drawingPeoplePlaceholder") : null) ??
        (markedPassage ? t("markedPlaceholder") : null) ??
        // A face is selected: what is typed is about them, and the field says so.
        (chip?.kind === "person" ? t("personPlaceholder", { name: chip.name }) : null) ??
        // A drawn picture is selected: the field shows how to say what is wrong with it, in plain words.
        (pictureChosen && (!cardOpen || liveWell.kind === "order") ? t("pictureFixPlaceholder") : null) ??
        (cardOpen
          ? liveWell.kind === "storyBrief"
            ? t("briefPlaceholder")
            : t(cardPlaceholderKind(liveWell.kind) === "type" ? "cardTypePlaceholder" : "cardPickPlaceholder")
          : null) ??
        (answeringWho ? t("namesPlaceholder") : null) ??
        livePlaceholder(session.messages, locale) ??
      (storyContext ? t("storyPlaceholder") : null) ??
      ideaPlaceholder ??
      t("askGuide");
  const revisionRunning = useRevisionActivity(project.id);
  const working = journey.working || sending || revisionRunning;
  const extractionRunning = useChatStudio((s) => s.extractionRunning);
  const analysisRunning = useChatStudio((s) => s.analysisRunning);
  const starting = useChatStudio((s) => s.starting);
  const quotes = useChatStudio((s) => s.quotes);
  // The plan starts while the people are drawn: its time runs from the asking.
  const planSince = useJobsStore((s) => {
    const job = s.screenplayJob;
    return job && (job.status === "pending" || job.status === "running") && !job.id.startsWith("starting-")
      ? job.createdAt
      : undefined;
  });
  const portraitProgress = {
    done: cast.filter((member) => Boolean(currentPortrait(project, member.id))).length,
    total: cast.length,
  };
  const requiredAnchors = (project.anchors ?? []).filter((anchor) => anchor.include);
  const preparationProgress = {
    done: requiredAnchors.filter((anchor) =>
      anchorImageIsCurrent(project, anchor),
    ).length,
    total: requiredAnchors.length,
  };
  const drawPhase = authoringOf(project).drawBook?.phase ?? null;
  // After "Start with the cover" the pages wait on purpose: count only what is
  // being drawn, and nothing at all once it is done.
  const pagesLater = Boolean(authoringOf(project).pagesFreeze);
  const coversDrawing = [COVER_FRONT_ID, COVER_BACK_ID, SPINE_ID].filter((id) => journey.activeUnitIds.has(id)).length;
  // What the reader waits on once nothing is left for them to answer.
  const waitingOn = journey.chatWell ? null : journey.waiting;
  const activity = guideActivity({
    sending,
    extractionRunning,
    analysisRunning,
    planRunning: journey.planRunning,
    planSince,
    waiting: waitingOn,
    storyRunning: journey.storyStatus === "running",
    storyVerse: wantsVerse(briefOf(project.config)),
    revisionRunning,
    estimating: Object.values(quotes).some((quote) => quote.status === "loading"),
    startingBook: Boolean(starting),
    drawPhase,
    preparingBook: drawPhase === "cast",
    preparation: preparationProgress,
    portraitsRunning: portraitActive,
    portraits: portraitProgress,
    pagesRunning: journey.phase === "pages" && journey.pages.done < journey.pages.total && (!pagesLater || coversDrawing > 0),
    pages: pagesLater ? { done: journey.pages.done, total: journey.pages.done + coversDrawing } : journey.pages,
  });

  // Work the parent waits on shows in the thread; drawing, and planning while
  // something else is open, run in the background and keep the compact row
  // above the field. A message in flight is the typing indicator, not a card.
  const foregroundActivity = activityInThread(activity, waitingOn) ? activity : null;

  // What the guide is doing, for the character on the journey strip: an error
  // outranks everything, a new chapter gets a cheer, work shows as work, and a
  // parent typing gets the guide's attention.
  const chatError = useChatStudio((s) => s.error);
  const arrived = useChapterArrival(journey.phase);
  const guidePose: GuidePose = chatError
    ? "oops"
    : arrived
      ? "celebrating"
      : activity
        ? poseForActivity(activity)
        : memory.draft.trim()
          ? "listening"
          : "idle";
  const journeyStrip = opening ? null : <JourneyStrip phase={journey.phase} pose={guidePose} className="shrink-0" />;

  // The book turns to what the conversation just discussed. An edit on the
  // book changes the card without a new line, and leaves the open tab alone.
  const blockedWell = useChatStudio((s) => s.agentWell);
  const focusContext = contextualBookFocus(liveWell, activity, blockedWell);
  const lastMessageId = session.messages[session.messages.length - 1]?.id ?? "";
  const followedTurn = useRef<string | null>(null);
  useEffect(() => {
    const token = focusContext ? `${lastMessageId}:${focusContext.key}` : null;
    if (!focusContext || !token || followedTurn.current === token) return;
    followedTurn.current = token;
    // Never pull the book away from the story the reader is typing or reviewing.
    if (storyFocus) return;
    if (journey.views.includes(focusContext.view) && chosenView !== focusContext.view) {
      store().setView(focusContext.view);
    }
  }, [chosenView, focusContext, journey.views, lastMessageId, store, storyFocus]);

  // On a phone the conversation is a sheet. Selecting a face opens it, because
  // that is where their photo, drawing, and description choices are.
  useEffect(() => {
    if (layout === "mobile" && chip?.kind === "person") setSheet(true);
  }, [chip, layout]);

  const conflict = useProjectsStore((s) => s.bookConflict?.projectId === project.id);
  // A save conflict is asked above the card, never in its place: the card and
  // what was typed into it stay where they are.
  const well = opening ? (
    <EntryShortcuts
      guideLabel={label("guideMe")}
      ownLabel={label("ownWords")}
      onChoose={(entry) =>
        void store().tap(label(entry === "guided" ? "guideMe" : "ownWords"), () => store().chooseEntry(entry))
      }
    />
  ) : (
    <div className="flex flex-col gap-3">
      {conflict && <ConflictCard key="conflict" />}
      <ChatErrorLine />

      {/* A reply to the reader, or a failure, comes in above the step card; the
          step card stays where it is until it is answered. */}
      {talk.beside && (
        <ComposerWell
          key="beside"
          well={talk.beside}
          cardKey={talk.besideId}
          person={false}
          project={project}
          onView={(v) => store().setView(v)}
          onOpenUnit={(unitId) => openUnit(unitId)}
          onOrder={() => onOrdering(true)}
          onDefault={registerDefault}
        />
      )}
      <div key="well" {...hold}>
        <ComposerWell
          well={talk.well}
          cardKey={talk.wellId}
          project={project}
          onView={(v) => store().setView(v)}
          onOpenUnit={(unitId) => openUnit(unitId)}
          onOrder={() => onOrdering(true)}
          onDefault={talk.beside ? ignoreDefault : registerDefault}
          onLater={talk.putOff}
        />
      </div>
    </div>
  );

  // A suggestion that runs is the reader's own line, like any tap: the thread
  // keeps the record, and the skill answers it the same way as a typed sentence.
  const runIdea = (idea: GuideIdea, text: string) => {
    const chat = store();
    // An idea about the marked passage never runs without it: a chip that was
    // showing when the mark went away would otherwise rework the whole story.
    const mark = idea.marked ? takeMark() : null;
    if (idea.marked && !mark) return;
    memory.setDraft("");
    if (idea.command === "reviseStory") {
      void chat.tap(text, () => chat.runSkill({ id: "reviseStory", args: { instruction: text } }, { mark }), { mark });
    } else if (idea.command === "checkStory") {
      void chat.tap(text, () => chat.runSkill({ id: "checkStory", args: {} }));
    } else {
      send(text);
    }
  };

  const composer = (
    <div className="flex flex-col gap-2">
      <ActivityStatus
        activity={activity}
        inThread={foregroundActivity !== null}
        activePortraitNames={activePortraitNames}
        project={project}
      />
      {/* Questions the guide holds back while the reader is busy elsewhere: kept, and a tap away. */}
      {!opening && <HeldQuestions count={talk.waiting} onShow={talk.summon} />}
      {/* Once the pages exist, what can be typed stays in view whatever else is
          open: there is no next step to protect, and it is how a reader finds the
          chat can change the text, not only the picture. */}
      {talk.composer &&
        !opening &&
        !conflict &&
        !memory.draft.trim() &&
        (journey.locked ||
          (!working && !journey.chatWell) ||
          // Looking at drawn people: what the chat can change about them is
          // worth showing even while a card asks its own question.
          (!working && view === "cast" && portraitProgress.done > 0) ||
          // The guide is waiting on an answer, even with a card up: what one looks like helps.
          (!working && question !== null)) && (
          <IdeaChips
            project={project}
            view={view}
            question={question}
            questionName={questionName}
            messages={session.messages}
            marked={Boolean(markedPassage)}
            onPick={memory.setDraft}
            onRun={runIdea}
          />
        )}
      {!opening &&
        journey.entry === "own" &&
        !journey.handedOver &&
        project.config.storyText.trim() &&
        talk.well?.kind !== "storyDone" &&
        talk.beside?.kind !== "storyDone" && <StoryReadyBar waiting={sending || storyFocus === "reviewing"} />}
      {talk.composer ? (
        <Composer
            value={memory.draft}
            onChange={memory.setDraft}
            onSend={send}
            onAcceptDefault={() => {
              // Enter on an empty field takes a free recommended choice; a card that
              // spends Sparks or changes the book runs on a tap and nothing else.
              if (liveWell && ENTER_NEVER_ACCEPTS.has(liveWell.kind)) return;
              defaultRun.current?.();
            }}
            placeholder={placeholder}
            chip={chipLabel}
            chipTone={chipTone}
            onClearChip={() => store().setChip(null)}
            context={storyContext ? t("storyContext") : null}
            mentions={mentions}
            quote={markedPassage ? markExcerpt(markedPassage.text, 60) : null}
            onClearQuote={() => useStoryMark.getState().setMark(null)}
            tools={
              <IdeaMenu
                project={project}
                view={view}
                question={question}
                questionName={questionName}
                onPick={(text) => {
                  memory.setDraft(text);
                  useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
                }}
                onRun={runIdea}
              />
            }
            focusSignal={composerFocus}
            working={working}
            sending={sending}
            quiet={cardOpen}
            autoFocus={layout !== "mobile"}
          />
      ) : journey.entry === "own" && !activity ? (
        <button
          type="button"
          onClick={() => void store().askGuide()}
          className="inline-flex items-center gap-2 self-start rounded-full px-3 py-2 text-sm font-medium text-ink-600 transition hover:bg-white hover:text-ink-900 hover:shadow-soft"
        >
          <MessageCircle className="size-4" />
          {t("askGuide")}
        </button>
      ) : (
        null
      )}
    </div>
  );

  const failedCount = journey.pages.failed.length;
  const awayText = away
    ? [away, failedCount > 0 ? guideCopy(wording, "awayPages", { count: failedCount }) : null].filter(Boolean).join(" ")
    : null;
  const awayRow = awayText ? <AwayRow text={awayText} onDismiss={() => store().dismissAway()} /> : null;

  const thread = (
    <ChatThread
      messages={session.messages}
      project={project}
      locale={locale}
      sending={sending}
      onUndo={(id) => void store().undo(id)}
      onEdit={edit}
      onRetry={() => void store().retry()}
      onOpenCast={() => store().setView("cast")}
      onOpenUnit={(unitId, target) => openUnit(unitId, target)}
      away={awayRow}
      working={foregroundActivity ? <WorkingCard key={foregroundActivity.id} activity={foregroundActivity} /> : null}
      pose={guidePose}
      scrollKey={project.id}
      task={selectionOnStage ? null : well}
      taskKey={opening ? "entry" : `${talk.wellId ?? "none"}|${talk.besideId ?? ""}:${chip?.kind === "person" ? chip.castId : ""}`}
      className={opening ? "flex-none overflow-visible px-5 pt-2 pb-1" : undefined}
      wideTask={
        talk.well?.kind === "styleChoice" ||
        talk.well?.kind === "bookSetup" ||
        talk.well?.kind === "formatChoice" ||
        talk.well?.kind === "layoutChoice"
      }
    />
  );

  const center = composer;

  const enterFocus = (unitId: string) => {
    // Edit opens from where the book is now, so it can be seen to stay (ui/studio/editEntry).
    rememberPreviewBook();
    setFocusUnit(unitId);
    store().setFocus(true);
  };

  const leaveFocus = useCallback(() => {
    setFocusUnit(null);
    setOverlay(false);
    store().setFocus(false);
  }, [store]);

  // Preview | Edit. Edit is page focus on the spread that is open; the switch
  // is the way in and the way out. It exists once there is a page to work on.
  const canEdit = journey.locked && displays.length > 0;
  const changeMode = (next: BookMode) => {
    if (next === "preview") {
      leaveFocus();
      return;
    }
    // Edit opens the page the reader pointed at, else the spread that is open. From another tab (Story,
    // Style) nothing is open, so it starts at the first inside page rather than the front cover.
    const isInside = (id: string) => id !== COVER_FRONT_ID && id !== COVER_BACK_ID;
    const chip = store().chip;
    const chipUnit = chip && chip.kind !== "person" && dispIndexOf(displays, chip.unitId) >= 0 ? chip.unitId : undefined;
    const disp = displays[Math.min(Math.max(0, spread), displays.length - 1)];
    const openIds = disp ? dispUnitIds(disp) : [];
    const fromBook = view === "pages";
    const firstInside = displays.flatMap((d) => dispUnitIds(d)).find(isInside);
    const unitId = fromBook
      ? chipUnit && openIds.includes(chipUnit)
        ? chipUnit
        : openIds[0]
      : (chipUnit ?? firstInside ?? openIds[0]);
    if (!unitId) return;
    store().setView("pages");
    const index = dispIndexOf(displays, unitId);
    if (index >= 0) setSpread(index);
    enterFocus(unitId);
  };
  useEffect(() => {
    if (!canEdit && focusUnit) leaveFocus();
  }, [canEdit, focusUnit, leaveFocus]);

  // What "this page" means for a sentence about the finished pages: the page in
  // Edit, else the spread that is open.
  const openDisp = displays[Math.min(Math.max(0, spread), Math.max(0, displays.length - 1))];
  // In Edit, the spread open on the canvas: the reader pages through it there, not through `focusUnit`.
  const editingDisp = focusUnit
    ? displays.find((d) => d.id === editingDispId && dispUnitIds(d).length > 0) ??
      displays[Math.max(0, dispIndexOf(displays, focusUnit))]
    : undefined;
  const lookingAt = focusUnit
    ? editingDisp
      ? dispUnitIds(editingDisp)
      : [focusUnit]
    : openDisp && journey.locked
      ? dispUnitIds(openDisp)
      : [];
  const lookingKey = lookingAt.join("|");
  useEffect(() => {
    const now = lookingKey ? lookingKey.split("|") : [];
    store().setLooking(now);
    // A page the reader selected follows them when they turn to another: the reference in the field
    // is never about a page that is no longer in front of them.
    const pinned = store().chip;
    if (pinned && pinned.kind !== "person" && now.length > 0 && !now.includes(pinned.unitId)) {
      const next = now.length === 1 ? unitTarget(project, now[0]!) : null;
      store().setChip(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookingKey, store]);

  const bookPane = (
    <BookPane
      project={project}
      journey={journey}
      view={view}
      spread={spread}
      onSpread={setSpread}
      onFocus={enterFocus}
      onMode={canEdit ? changeMode : null}
      statusInBar={layout === "mobile"}
    />
  );

  if (!loaded) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas text-ink-500"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="size-6 animate-spin text-brand-400" />
        <p className="text-sm font-medium">Opening your conversation…</p>
      </div>
    );
  }

  return (
    <LayoutGroup>
      <div className={cn("relative flex min-h-0 flex-1 overflow-hidden bg-canvas", opening && "bg-aurora")}>
        {layout === "centered" || (layout === "mobile" && !journey.hasBook) ? (
          <motion.section
            layout
            transition={layoutMove}
            className="mx-auto flex min-h-0 w-full max-w-[42rem] flex-1 flex-col px-2 sm:px-4"
          >
            {journeyStrip}
            <div className="flex min-h-0 flex-1 flex-col justify-end">
              {opening && <OpeningScene />}
              {thread}
            </div>
            <div className="shrink-0 px-3 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-10">{center}</div>
          </motion.section>
        ) : layout === "mobile" ? (
          <MobileLayout
            journey={journey}
            view={view}
            stage={selectionOnStage ? well : null}
            book={focusUnit ? null : bookPane}
            focus={
              focusUnit ? (
                <PageFocus
                  project={project}
                  unitId={focusUnit}
                  onLeave={leaveFocus}
                  composer={composer}
                  conversation={thread}
                  overlayOpen={overlay}
                  onOverlay={setOverlay}
                  showConversationToggle
                />
              ) : null
            }
            composer={center}
            lastLine={lastGuideLine(session.messages, locale)}
            hasTask={Boolean(talk.well || talk.beside) || opening || conflict}
            onOpenSheet={() => setSheet(true)}
          />
        ) : layout === "focus" ? (
          <motion.div layout transition={layoutMove} className="flex min-h-0 flex-1 flex-col">
            <PageFocus
              project={project}
              unitId={focusUnit}
              onLeave={leaveFocus}
              composer={composer}
              conversation={thread}
              overlayOpen={overlay}
              onOverlay={setOverlay}
              showConversationToggle
            />
          </motion.div>
        ) : (
          <>
            <motion.aside
              layout
              transition={layoutMove}
              className={cn(
                "flex min-h-0 shrink-0 flex-col border-r border-ink-900/8",
                bookLeads ? "w-84 lg:w-96 xl:w-112" : "w-[min(38rem,50%)] min-w-80",
              )}
            >
              <ChatHead project={project} journey={journey} />
              {journeyStrip}
              {thread}
              <div className="shrink-0 px-4 pt-2 pb-5">{center}</div>
            </motion.aside>
            <motion.main
              variants={paneIn}
              initial="hidden"
              animate="show"
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col",
                bookLeads
                  ? "bg-[radial-gradient(ellipse_at_top,rgba(20,22,58,0.03),rgba(20,22,58,0.065))]"
                  : "bg-canvas",
              )}
            >
              {focusUnit ? (
                <PageFocus
                  project={project}
                  unitId={focusUnit}
                  onLeave={leaveFocus}
                  composer={null}
                  conversation={null}
                  overlayOpen={false}
                  onOverlay={() => {}}
                  showConversationToggle={false}
                />
              ) : (
                bookPane
              )}
            </motion.main>
          </>
        )}

        <Drawer open={sheet && layout === "mobile"} onClose={() => setSheet(false)} side="bottom" title={t("conversation")}>
          <div className="flex max-h-[70vh] min-h-[40vh] flex-col">
            {journeyStrip}
            {thread}
          </div>
        </Drawer>

        <AnimatePresence>
          {ordering && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={moveBase}
              data-checkout-scroller
              className="absolute inset-0 z-40 overflow-y-auto bg-canvas"
            >
              <CheckoutStage
                onBack={() => onOrdering(false)}
                project={project}
                pages={pages}
                design={design}
                ebookAccess={ebookAccess}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}

function EntryShortcuts({
  guideLabel,
  ownLabel,
  onChoose,
}: {
  guideLabel: string;
  ownLabel: string;
  onChoose: (entry: "guided" | "own") => void;
}) {
  const t = useGuideT("chrome");
  const tile =
    "group relative flex min-h-[4.5rem] items-center gap-3.5 overflow-hidden rounded-2xl px-4 py-3.5 text-left transition duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400 focus-visible:ring-offset-2";
  return (
    <section aria-label={t("chooseHowToStart")} className="grid gap-2.5 sm:grid-cols-2">
      <button
        type="button"
        onClick={() => onChoose("guided")}
        className={cn(
          tile,
          "bg-linear-to-b from-ink-800 to-ink-900 text-white shadow-[0_14px_32px_-14px_rgba(20,22,58,0.6),inset_0_1px_0_rgba(255,255,255,0.14)] ring-1 ring-ink-900 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-14px_rgba(76,29,149,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]",
        )}
      >
        {/* A violet glow that wakes up on hover */}
        <span
          aria-hidden
          className="pointer-events-none absolute -top-10 -right-8 size-32 rounded-full bg-magic-500/25 blur-2xl transition-opacity duration-300 group-hover:opacity-100 sm:opacity-60"
        />
        <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-linear-to-b from-magic-400 to-magic-600 shadow-[0_6px_14px_-6px_rgba(124,58,237,0.9),inset_0_1px_0_rgba(255,255,255,0.3)]">
          <Wand2 className="size-[18px] text-white transition-transform duration-300 group-hover:-rotate-12" aria-hidden />
        </span>
        <span className="relative flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-display text-base font-semibold tracking-tight">{guideLabel}</span>
          <span className="text-xs leading-snug text-white/70">{t("guideMeHint")}</span>
        </span>
        <ArrowRight
          className="relative size-4 shrink-0 text-white/60 transition duration-200 group-hover:translate-x-0.5 group-hover:text-white"
          aria-hidden
        />
      </button>
      <button
        type="button"
        onClick={() => onChoose("own")}
        className={cn(
          tile,
          "bg-[linear-gradient(180deg,#fff_0%,#fdfbf7_100%)] text-ink-900 shadow-[0_10px_28px_-16px_rgba(20,22,58,0.3)] ring-1 ring-ink-900/10 hover:-translate-y-0.5 hover:ring-magic-300 hover:shadow-[0_14px_30px_-14px_rgba(124,58,237,0.35)]",
        )}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-50 ring-1 ring-accent-900/10">
          <PenLine className="size-[18px] text-accent-600 transition-transform duration-300 group-hover:-rotate-12" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-display text-base font-semibold tracking-tight">{ownLabel}</span>
          <span className="text-xs leading-snug text-ink-500">{t("ownWordsHintEntry")}</span>
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-ink-300 transition duration-200 group-hover:translate-x-0.5 group-hover:text-magic-600"
          aria-hidden
        />
      </button>
    </section>
  );
}

function contextualBookFocus(
  chatWell: ChatWell | null,
  activity: GuideActivity | null,
  agentWell: ChatStudioAgentWell | null = null,
): { key: string; view: BookViewId } | null {
  const well = chatWell?.kind;
  // A blocked request turns the book to where its way forward is, even when it shows no card.
  if (agentWell?.kind === "agentBlocked" && agentWell.remedy.view) {
    return { key: `blocked-${agentWell.remedy.requirement}`, view: agentWell.remedy.view };
  }
  if (well === "styleChoice") return { key: "look-choice", view: "style" };
  if (well === "drawingAssign" || well === "castFix" || well === "portraits") {
    return { key: `people-${well}`, view: "cast" };
  }
  if (well === "pageFix" || well === "printFix" || well === "order") {
    return { key: `pages-${well}`, view: "pages" };
  }
  if (well === "storyRetry" || well === "manuscriptChoice") {
    return { key: `story-${well}`, view: "story" };
  }
  // The people are what just arrived, so the book opens on them.
  if (well === "drawBook") return { key: "draw-book", view: "cast" };
  if (activity?.id === "drawingPeople") {
    return { key: "drawing-people", view: "cast" };
  }
  if (activity?.id === "preparingBook") {
    return { key: "preparing-book", view: "cast" };
  }
  if (activity?.id === "drawingPages") {
    return { key: "drawing-pages", view: "pages" };
  }
  // Planning the pages is silent work with nothing to show on the story: it
  // must not take the book away from the people who were just drawn.
  if (
    activity?.id === "readingStory" ||
    activity?.id === "writingStory" ||
    activity?.id === "revisingStory"
  ) {
    return { key: activity.id, view: "story" };
  }
  return null;
}

/**
 * Own words: the way on, always beside the message field until the story is
 * handed over. Asking a question or a change in between never removes it.
 */
function StoryReadyBar({ waiting }: { waiting: boolean }) {
  const label = useGuideLabel();
  const handOver = useHandOverStory();
  return (
    <Button
      type="button"
      onClick={handOver}
      disabled={waiting}
      variant="dark" size="sm" className="self-start"
    >
      {label("storyIsReady")}
      <ArrowRight className="size-4" aria-hidden />
    </Button>
  );
}

function BookPane({
  project,
  journey,
  view,
  spread,
  onSpread,
  onFocus,
  onMode,
  statusInBar,
}: {
  project: Project;
  journey: ChatJourney;
  view: BookViewId | null;
  spread: number;
  onSpread: (index: number) => void;
  onFocus: (unitId: string) => void;
  /** The Preview | Edit switch, once there is a page to edit. */
  onMode: ((mode: BookMode) => void) | null;
  /** Show the drawing status here; beside the chat it sits in the chat head instead. */
  statusInBar: boolean;
}) {
  const setView = useChatStudio((s) => s.setView);
  const orderLabel = useGuideLabel();
  const orderT = useGuideT("chrome");
  const busy = useBookBusy(project);
  const price = useOrderPrice();
  const viewKey = journey.views.join("\0");
  const seenViews = useRef<string | null>(null);
  const [arrivedKey, setArrivedKey] = useState<string | null>(null);
  if (seenViews.current !== viewKey) {
    const previous = seenViews.current;
    seenViews.current = viewKey;
    if (previous !== null) {
      const before = new Set(previous ? previous.split("\0") : []);
      const fresh = viewKey.split("\0").filter((id) => id && !before.has(id));
      const key = fresh.join("\0");
      if (key && key !== arrivedKey) setArrivedKey(key);
    }
  }
  const arrived = useMemo(
    () => new Set((arrivedKey ? arrivedKey.split("\0") : []) as BookViewId[]),
    [arrivedKey],
  );
  useEffect(() => {
    if (!arrivedKey) return;
    const fresh = arrivedKey.split("\0");
    const newest = fresh[fresh.length - 1];
    // A new tab is shown, never pulled to while the reader types or reviews the
    // story: it arrives highlighted and waits to be opened.
    if (newest && !useChatStudio.getState().storyFocus) setView(newest as BookViewId);
    const timer = window.setTimeout(() => setArrivedKey(null), 1400);
    return () => window.clearTimeout(timer);
  }, [arrivedKey, setView]);
  const attention = useMemo(() => {
    const out = new Set<BookViewId>();
    if (journey.pages.failed.length > 0 || journey.stalePages.length > 0) out.add("pages");
    if (journey.chatWell?.kind === "castFix") out.add("cast");
    return out;
  }, [journey.pages.failed.length, journey.stalePages.length, journey.chatWell]);

  // Once the pages have started, the look, cast and story are locked in:
  // those steps are done, and the bar says so with a quiet tick.
  const settled = useMemo(
    () => new Set<BookViewId>(journey.locked ? ["story", "style", "cast"] : []),
    [journey.locked],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Book bar — the lower of the two workspace bars (see layout/chrome.ts). */}
      <div className={cn("flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 sm:px-3.5", bookBarSurface)}>
        <ViewSwitch
          views={journey.views}
          active={view}
          onChange={setView}
          attention={attention}
          arrived={arrived}
          done={settled}
        />
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {!journey.locked && journey.storyStatus === "none" && journey.entry && (
            <StorySourceSwitch value={journey.entry} onChange={(entry) => void useChatStudio.getState().chooseEntry(entry)} />
          )}
          {statusInBar && <BookStatus project={project} journey={journey} />}
          {onMode && <ModeSwitch mode="preview" onChange={onMode} />}
          {journey.locked && journey.pages.total > 0 && (
            <>
              <span aria-hidden className={barDivider} />
              <button
                type="button"
                disabled={busy.busy}
                title={busy.busy ? orderT("busyOrderWait") : undefined}
                onClick={() => useChatStudio.getState().requestOrder()}
                className={cn(primaryAction, "relative active:scale-[0.99] disabled:pointer-events-auto")}
              >
                {!busy.busy && journey.phase === "order" && (
                  <span
                    aria-hidden
                    className="size-1.5 rounded-full bg-success-300 shadow-[0_0_6px_rgba(110,231,183,0.95)]"
                    title={orderT("statusReady")}
                  />
                )}
                <span className="hidden sm:inline">{orderLabel("orderBook")}</span>
                <span className="sm:hidden">{orderT("orderShort")}</span>
                {price && (
                  <span className="hidden font-normal text-white/80 tabular-nums lg:inline">
                    · {price.exact ? price.text : orderT("orderFrom", { price: price.text })}
                  </span>
                )}
                <ArrowRight className="hidden size-3.5 opacity-80 xl:block" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view ?? "none"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={fadeFast}
            className="absolute inset-0"
          >
            {view === "style" && <StyleView project={project} locked={journey.locked} />}
            {view === "cast" && <CastView project={project} locked={journey.locked} />}
            {view === "story" && <StoryView project={project} locked={journey.locked} drawOffered={journey.chatWell?.kind === "bookFinish"} />}
            {view === "pages" && (
              <PagesView
                project={project}
                index={spread}
                onIndex={onSpread}
                onFocus={onFocus}
                stalePages={journey.stalePages}
                canEditPages={journey.locked}
              />
            )}
          </motion.div>
        </AnimatePresence>
        <EditStage />
      </div>
    </div>
  );
}

/** What the AI is doing to the book right now: pages being drawn, or a single job. Violet. */
function BookStatus({ project, journey }: { project: Project; journey: ChatJourney }) {
  const t = useGuideT("chrome");
  const busy = useBookBusy(project);
  if (!journey.locked) return null;
  if (journey.pages.total > 0 && journey.pages.done < journey.pages.total) {
    return (
      <PagesProgress
        done={journey.pages.done}
        total={journey.pages.total}
        onClick={busy.items.length > 0 ? () => showBusy(busy.items) : undefined}
        title={t("busyHold")}
      />
    );
  }
  return <BusyPill project={project} />;
}

/**
 * The chat pane's head: the left half of the book bar's tier, on the same
 * paper, height and hairline, so the second bar runs across the whole window.
 * It names the conversation and carries the AI's live status (violet).
 */
function ChatHead({ project, journey }: { project: Project; journey: ChatJourney }) {
  const t = useGuideT("chrome");
  return (
    <div className={cn("flex h-12 shrink-0 items-center justify-between gap-2 px-3.5", bookBarSurface)}>
      <span className="inline-flex min-w-0 items-center gap-2 font-display text-sm font-medium tracking-[-0.01em] text-ink-800">
        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-magic-100 text-magic-700 ring-1 ring-inset ring-magic-300/60">
          <MessagesSquare className="size-3.5" />
        </span>
        <span className="truncate">{t("conversation")}</span>
      </span>
      <BookStatus project={project} journey={journey} />
    </div>
  );
}

function StorySourceSwitch({
  value,
  onChange,
}: {
  value: "guided" | "own";
  onChange: (value: "guided" | "own") => void;
}) {
  const t = useGuideT("chrome");
  return (
    <div className={segmentTrack} aria-label={t("storySource")}>
      {(["guided", "own"] as const).map((entry) => (
        <button
          key={entry}
          type="button"
          aria-pressed={value === entry}
          onClick={() => onChange(entry)}
          className={cn(
            segmentItem,
            value === entry
              ? "bg-white text-ink-900 shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)]"
              : "text-ink-500 hover:text-ink-800",
          )}
        >
          {entry === "guided" ? t("guidedSource") : t("ownSource")}
        </button>
      ))}
    </div>
  );
}

function PagesProgress({
  done,
  total,
  onClick,
  title,
}: {
  done: number;
  total: number;
  onClick?: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      title={title}
      className={cn(statusPill, magicTone, "gap-2 transition enabled:hover:bg-magic-100 disabled:cursor-default")}
      aria-live="polite"
    >
      <span className="relative flex size-1.5 shrink-0" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-magic-500/70 motion-reduce:hidden" />
        <span className="relative size-1.5 rounded-full bg-magic-500" />
      </span>
      <span className="relative block h-1.5 w-14 overflow-hidden rounded-full bg-magic-300/50">
        <motion.span
          className="absolute inset-y-0 left-0 rounded-full bg-magic-500"
          initial={false}
          animate={{ width: `${Math.max(8, Math.round((done / Math.max(1, total)) * 100))}%` }}
          transition={moveSlow}
        />
      </span>
      <span className="tabular-nums">
        {done}/{total}
      </span>
    </button>
  );
}

function MobileLayout({
  journey,
  view,
  stage,
  book,
  focus,
  composer,
  lastLine,
  hasTask,
  onOpenSheet,
}: {
  journey: ChatJourney;
  view: BookViewId | null;
  /** A choice that fills the screen until it is made. The book waits. */
  stage: React.ReactNode;
  book: React.ReactNode;
  focus: React.ReactNode;
  composer: React.ReactNode;
  lastLine: string | null;
  hasTask: boolean;
  onOpenSheet: () => void;
}) {
  const t = useGuideT("chrome");
  if (focus) return <div className="flex min-h-0 min-w-0 flex-1 flex-col">{focus}</div>;
  if (stage) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas" data-phase={journey.phase}>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3">
          {lastLine && (
            <div className="mb-3 flex items-start gap-2.5">
              <GuideAvatar size="sm" className="mt-0.5" />
              <p className="font-display text-base leading-7 text-ink-900 [text-wrap:pretty]">
                {lastLine}
              </p>
            </div>
          )}
          {stage}
        </div>
        <div className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{composer}</div>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-view={view ?? undefined} data-phase={journey.phase}>
      {/* A flex column, so the book pane's flex-1 fills it: as a plain block the
          pane shrinks to its bar and every view below it is 0px tall. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{book}</div>
      <div className="shrink-0 rounded-t-3xl bg-canvas px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.18)] ring-1 ring-ink-900/5">
        {(lastLine || hasTask) && (
          <button
            type="button"
            onClick={onOpenSheet}
            aria-label={t("conversation")}
            className="mb-2 flex w-full flex-col items-stretch gap-2 rounded-xl px-1 pb-1 text-left transition active:bg-ink-50"
          >
            <span aria-hidden className="mx-auto block h-1 w-8 rounded-full bg-ink-200" />
            <span className="flex items-start justify-between gap-2.5">
              <span className="flex min-w-0 items-start gap-2">
                <GuideAvatar size="xs" className="mt-0.5" />
                <span className="line-clamp-2 font-display text-base leading-snug text-ink-900">
                  {lastLine ?? t("continueInConversation")}
                </span>
              </span>
              {hasTask && (
                <span className="shrink-0 rounded-full bg-magic-50 px-2 py-1 text-xs font-semibold text-magic-700">
                  {t("actionWaiting")}
                </span>
              )}
            </span>
          </button>
        )}
        {composer}
      </div>
    </div>
  );
}

const SLOW_ACTIVITY_MS = 15_000;

function ActivityStatus({
  activity,
  inThread,
  activePortraitNames = [],
  project,
}: {
  activity: GuideActivity | null;
  /** The activity shows as the working card in the thread, so this row stays out of its way. */
  inThread: boolean;
  activePortraitNames?: readonly string[];
  project: Project;
}) {
  const t = useGuideT("chrome");
  const list = useGuideList();
  const busy = useBookBusy(project);
  const phrase = useBusyPhrase();
  const remaining = useBookRemaining(project);
  const id = activity?.id ?? null;
  // A wait that runs long says so, so a quiet minute doesn't read as a failure.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    // Counted work already shows its own progress.
    if (!id || id === "drawingPages" || id === "drawingPeople" || id === "preparingBook") return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_ACTIVITY_MS);
    return () => window.clearTimeout(timer);
  }, [id]);

  // A message in flight shows in the thread (TypingDots) + the send button spinner,
  // unless it runs past the slow threshold. If background drawing is happening at the
  // same time, keep showing the background drawing status instead of flickering.
  const effectiveActivity =
    activity?.id === "understanding" && !slow ? null : activity;

  if (!effectiveActivity && !busy.busy) return null;

  // Background work (portraits, book preparation, pages, single-unit redraws, or
  // planning while something else is open): the reader does NOT need to wait and
  // can freely chat, flip pages, or edit text.
  const isBackgroundDrawing =
    !effectiveActivity ||
    effectiveActivity.id === "drawingPages" ||
    effectiveActivity.id === "drawingPeople" ||
    effectiveActivity.id === "preparingBook" ||
    (effectiveActivity.id === "planningPages" && !inThread);

  if (isBackgroundDrawing) {
    const text = effectiveActivity
      ? effectiveActivity.id === "drawingPages" && effectiveActivity.total > 0
        ? // Pages are drawn side by side, not one after another: say how many are ready.
          t("picturesReady", { done: effectiveActivity.done, total: effectiveActivity.total })
        : effectiveActivity.id === "drawingPeople" && activePortraitNames.length > 0
          ? t("drawingPeopleNamed", { names: list(activePortraitNames) })
          : t(effectiveActivity.id)
      : phrase(busy);
    const hint =
      effectiveActivity?.id === "drawingPeople"
        ? t("drawingPeopleHint")
        : effectiveActivity?.id === "preparingBook"
          ? t("preparingBookHint")
          : effectiveActivity?.id === "planningPages"
            ? t("planningPagesHint")
          : effectiveActivity?.id === "drawingPages"
            ? remaining
              ? t("drawingPagesRemaining", { time: remaining })
              : t("drawingPagesHint")
            : null;
    const determinate =
      effectiveActivity &&
      (effectiveActivity.id === "drawingPages" ||
        effectiveActivity.id === "drawingPeople" ||
        effectiveActivity.id === "preparingBook")
        ? effectiveActivity
        : null;
    const progress =
      determinate && determinate.total > 0
        ? Math.max(6, Math.min(100, (determinate.done / determinate.total) * 100))
        : null;

    return (
      <motion.div
        role="status"
        aria-live="polite"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-2.5 rounded-xl bg-white/90 px-3 py-2 text-xs shadow-2xs ring-1 ring-ink-900/8"
      >
        {effectiveActivity ? (
          <GuideCharacter pose={poseForActivity(effectiveActivity)} size="xs" className="-my-1" />
        ) : (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-magic-600 motion-reduce:animate-none" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-ink-800">{text}</span>
            <div className="flex shrink-0 items-center gap-2">
              {progress !== null && (
                <span className="tabular-nums font-semibold text-magic-700">
                  {determinate!.done}/{determinate!.total}
                </span>
              )}
              {busy.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => showBusy(busy.items)}
                  className="font-medium text-ink-600 underline-offset-2 hover:text-ink-900 hover:underline"
                >
                  {t("busyShow")}
                </button>
              )}
            </div>
          </div>
          {hint && <p className="mt-0.5 truncate text-xs text-ink-500">{hint}</p>}
          {progress !== null && (
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-magic-100">
              <motion.span
                className="block h-full rounded-full bg-magic-500"
                initial={false}
                animate={{ width: `${progress}%` }}
                transition={moveSlow}
              />
            </span>
          )}
        </div>
      </motion.div>
    );
  }

  // Foreground work (reading, writing, planning) is shown in the thread as the
  // guide's working card (`WorkingCard`), where the answer will appear.
  return null;
}

function AwayRow({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-start gap-3 rounded-2xl bg-white px-4 py-3 text-sm text-ink-700 shadow-soft ring-1 ring-ink-900/5"
    >
      <span className="flex-1">{text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="-mr-1 flex size-6 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-800"
      >
        <X className="size-3.5" />
      </button>
    </motion.div>
  );
}

function targetLabel(target: GuideTarget, t: ReturnType<typeof useGuideT>): string {
  if (target.kind === "person") return target.name;
  if (target.kind === "cover") return t("cover");
  return t("page", { n: target.page });
}

function lastGuideLine(messages: readonly GuideMessage[], locale: string): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.pending) continue;
    if (message.role === "guide" && !isQuietMessage(message)) return messageText(message, locale);
  }
  return null;
}

/** The live question as the placeholder, when the guide's last line asks one. */
function livePlaceholder(messages: readonly GuideMessage[], locale: string): string | null {
  const last = latestTurn(messages);
  if (!last || last.role !== "guide" || last.pending) return null;
  const text = messageText(last, locale).trim();
  if (!text.endsWith("?")) return null;
  const sentence = text.split(/(?<=[.!])\s+/).pop() ?? text;
  return sentence.length <= 80 ? sentence : null;
}
