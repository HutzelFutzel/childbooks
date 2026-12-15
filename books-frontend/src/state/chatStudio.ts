/**
 * The Chat studio's conversation.
 *
 * Holds one book's transcript and the few things that are genuinely the
 * conversation's rather than the book's: which view the reader is looking at,
 * the context chip, a change waiting for its target, and the quotes behind the
 * paid buttons. Where the book is comes from `deriveJourney` against the live
 * project every time, so a render landing, a second tab or an edit on the book
 * moves the conversation without this store being told.
 *
 * The book is written only through `projectsStore.patchCurrent` — the
 * interpreter's proposals via `sendGuideTurn`, and the trusted actions here.
 * The transcript is stored beside the book (`repos.guide`), never in it.
 */
"use client";

import { create } from "zustand";
import type { GenerationQuote, GenerationQuoteUnit } from "../core/billing/generationQuote";
import { getBookLanguage } from "../core/config/bookLanguages";
import { resolveAudienceProfile } from "../core/config/audience";
import { describeError } from "../core/errors";
import { guideCopy, joinGuideNames, type GuideCopyVars, type GuideLineKey } from "../core/guide/copy";
import { changeKey, personChangeKey, withChanges } from "../core/guide/changeLog";
import { readerCanShorten } from "../core/guide/failure";
import {
  GUIDE_FACTS,
  broadFacts,
  factsToConfirm,
  missingGuideFacts,
  type GuideFactId,
  type GuideFactPolicies,
} from "../core/guide/factPolicy";
import type { GuideComponentId } from "../core/guide/components";
import {
  audienceQuestion,
  journeyEntry,
  openAskedFacts,
  pagesStarted,
  readyToDraft,
  storyBegun,
  storyBriefWell,
  type BookViewId,
  type PrintIssue,
} from "../core/guide/journey";
import {
  audienceAnswerMarks,
  ownAudienceQuestion,
  readingAgeAskLine,
  readingAgeExpectation,
  readingAgeSource,
  suggestedAudience,
  withChosenAudience,
  withLinkedAudience,
} from "../core/guide/readingAge";
import { briefStage, detailQuestion } from "../core/guide/briefPolicy";
import type { DetailPatch, StoryDetailId } from "../core/guide/storyDetails";
import { decideOpeningText, quickOpeningKind } from "../core/guide/manuscript";
import { storyHandedOver, withAnalysisCharacters } from "../core/guide/ownWords";
import { statedCast } from "../core/guide/castList";
import { EMPTY_DECK, type CardDeck } from "../core/guide/cardDeck";
import { applyGuidePatch, captureGuideFacts, guidePatchContext } from "../core/guide/patch";
import { authoringOf, withAuthoring, withFactMarks } from "../core/guide/projectState";
import { stamp } from "../core/guide/planBasis";
import type { StoryFocus } from "../core/guide/attention";
import {
  appendGuideMessage,
  createGuideSession,
  guideMessage,
  guideTranscriptWindow,
  rewoundGuideSession,
  GUIDE_RESTORE_MAX_CHARS,
  type GuideMessage,
  type GuideReceipt,
  type GuideSession,
} from "../core/guide/session";
import { GUIDE_SLOTS, GUIDE_SLOT_IDS, type GuideSlotId } from "../core/guide/slots";
import { factEvents, storedEdits, type EditEvent } from "../core/guide/edit/events";
import { rewinding, useEditStage } from "./editStage";
import { acceptGuideQuestion, assumesAnotherChild, arbitrateGuideLines, needsGuideSpeech, type GuideLineCandidate } from "../core/guide/speech";
import { asksForEarlierPicture, pictureSubject } from "../core/guide/history";
import { asksForNewPicture, isBareRestart, type RedrawMode } from "../core/guide/redrawMode";
import {
  chipForView,
  describeSelectedPerson,
  resolveGuideTarget,
  targetHomeView,
  type GuideTarget,
  type TargetPerson,
} from "../core/guide/target";
import { currentPortrait } from "../core/guide/portrait";
import { statedAgeCalls } from "../core/guide/statedAges";
import { CAST_KIND_SPECS, castKindOf, missingDetails } from "../core/story/castKinds";
import { isStoryTelling, withSourceText } from "../core/story/sourceText";
import { isBareGoAhead } from "../core/guide/goAhead";
import { claimsUnsavedPeople, likelyPeople } from "../core/guide/mentions";
import {
  joinedPeople,
  keepDraftCurrent,
  missingFromStory,
  peopleToAdd,
  roleOfMember,
  stampDraftCurrent,
  storyOwedStatus,
  storyRewritable,
  wasDraftCurrent,
  withAnchorsLinked,
  withoutStoryOwed,
  withStoryOwed,
  wordsMentioned,
  type MentionedPerson,
} from "../core/guide/people";
import { addMentionedPeople } from "../core/guide/peopleAdd";
import { foldName } from "../core/guide/agent/resolve";
import { reviseStoryForPeople } from "./storyAutoRevision";
import { placedLooks, unaskedPendingLooks, withPendingLooksAsked } from "../core/guide/pending";
import {
  briefOf,
  PICTURE_NOTES_MAX,
  isBriefReady,
  namedCast,
  storyBriefSignature,
  withGuidedBriefIfMissing,
  createDefaultStoryBrief,
  wordCount,
} from "../core/story/brief";
import type { GuideEntry, Project } from "../core/types";
import {
  guideAskNextRemote,
  guideReadOpeningRemote,
  type OpeningReadingResult,
  guideSpeakRemote,
  reportGuideEventRemote,
  reportGuideTurnOutcomeRemote,
  storyDraftRemote,
  type StoryDraftResult,
} from "../platform/aiClient";
import type { GuideEventDetail, GuideEventKind } from "../core/guide/events";
import { peopleNeedingStatedAge } from "../core/guide/agent/requirements";
import { updateCastMember } from "../ui/guide/bookActions";
import { unitTarget } from "../ui/guide/book/units";
import { useRedrawHold } from "./redrawHold";
import { changesTheScene } from "../core/pipeline/editScope";
import { useAppConfigStore } from "./appConfigStore";
import { quoteFor } from "./chatGeneration";
import { sendGuideTurn } from "./guideTurn";
import { withLanguageRemembered } from "../core/guide/storyVersions";
import { forgetThumbs, rememberThumbs } from "./messageThumbs";
import { isEagerStoryEdit } from "../core/story/revision";
import { markExcerpt, selectionForMark, type StoryMark } from "../core/story/storyMark";
import { takeMark } from "./storyMark";
import { endStoryStream, ideaStoryStream, useStoryStream, polishStoryStream, settleStoryStream, startStoryStream, stepStoryStream, summaryStoryStream, thinkStoryStream, updateStoryStream } from "./storyStream";
import { prefetchPremise, takePrefetchedPremise } from "./premisePrefetch";
import { bindCastLikenesses, quietWrites, useProjectsStore, whenProjectStored, withStoryAnalysis } from "./projectsStore";
import {
  beginEagerStoryRevision,
  cancelEagerStoryRevision,
  startStoryRevision,
  StoryRevisionOpenError,
  takeStoryChangesAfterDraft,
} from "../platform/storyRevisions";
import { getRepos } from "./repos";
import {
  agentConfig,
  agentWellTopic,
  applyRestore,
  composeUtterance,
  confirmAgentCalls,
  executeAgentCalls,
  skipPersonAsk,
  snapshot,
  utteranceFor,
  type AgentPending,
  type AgentTurn,
  type AgentWell,
} from "./guideAgent";
import { floorIsOpen, wellForKeys } from "../core/guide/conversation";
import { defaultChatLocale, nextChatLocale } from "../core/guide/agent/language";
import { isPublished } from "../core/i18n/publish";
import { validateComposed } from "../core/guide/agent/compose";
import type { AskOption, Beat, CommandArgs, CommandCall } from "../core/guide/agent/types";
import { beat } from "../core/guide/agent/commands/shared";
import { guideAnswerRemote } from "../platform/aiClient";
import { describePages, pagesNamedIn } from "../core/book/pageRefs";
import { castNamedForChange, withPageCast } from "../core/book/pageCast";
import { illustrationUnits } from "../core/book/units";
import { pictureRectOnPage, regionOnPicture } from "../core/book/regionPicture";
import type { NormRect } from "../core/design";
import { diffDesign, labelForOps, newestApplied, EMPTY_LOG, type ChangeEntry } from "../core/book/changeLog";
import { useBookHistory } from "./bookHistory";

const TRANSCRIPT_WINDOW = 8;
/** Longest a line waits for its phrasing before the configured sentence is shown instead. */
const REVEAL_BUDGET_MS = 3500;
/**
 * Longest a typed turn may take to be read. Above a long pasted story's reading,
 * well below the API's five-minute limit: past it the message is marked failed
 * with its retry, and the composer is free again.
 */
const TURN_TIMEOUT_MS = 120_000;
/** How long the parent waits for "story or idea?" before being asked instead. */
// Covers the decision model's 2.5 s and the LLM's 4 s behind it (admin defaults).
const OPENING_READ_TIMEOUT_MS = 7_000;
/** A quote closer than this to expiry is renewed before a job is started against it. */
const QUOTE_START_MARGIN_MS = 10 * 60_000;

/** A short agreement, in the languages the Chat speaks. */
const AGREES =
  /^\s*(yes|yeah|yep|yup|sure|ok(ay)?|right|correct|exactly|agreed?|fine|perfect|sounds good|that's right|ja|jo|jep|klar|genau|stimmt|richtig|passt|gut|einverstanden|oui|sí|si)\b/i;

/** Components the interpreter may decline, and the fact each one stands for. */
const SKIP_FACT: Partial<Record<GuideComponentId, GuideFactId>> = {
  "story-idea": "idea",
  audience: "readingAge",
};

export type QuoteSlot =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; quote: GenerationQuote }
  | { key: string; status: "error"; error: string };

/** A typed change that names nobody while several people are in view. */
export interface PendingTarget {
  instruction: string;
  people: TargetPerson[];
}

/** A typed change with exactly one target, waiting for its scoped redraw tap. */
export interface RedrawRequest {
  target: GuideTarget;
  instruction: string;
  /** "new" when the reader asked for a new picture; absent edits the picture that is there. */
  mode?: RedrawMode;
  /** More people changed by the same message ("Aren and Amira"): drawn together with `target`, quoted and started as one. */
  more?: { castId: string; name: string; instruction: string; mode?: RedrawMode }[];
  /** More pages or covers changed by the same message ("make the sky pink on pages 3 to 5"): same sentence, quoted and started as one with `target`. */
  pages?: Extract<GuideTarget, { kind: "page" | "cover" }>[];
  /** A spot the reader marked on this picture: only there may it change. */
  region?: NormRect;
}

export interface SayExtra {
  marks?: string[];
  receipt?: GuideReceipt;
  /** The well this line introduces. Lines in `WELL_INTRO_LINES` carry theirs already. */
  well?: string;
  /** Said because the book moved on, not in reply: waits for the turn, and is quiet while the guide waits on the reader. */
  unprompted?: boolean;
  /** A model is rewording this line (`refineNextLine`): it is held back until then. */
  refine?: boolean;
}

interface ChatStudioState {
  projectId: string | null;
  session: GuideSession;
  loaded: boolean;
  sending: boolean;
  error: string | null;
  /** The view the reader chose. Null follows the guide. */
  view: BookViewId | null;
  chip: GuideTarget | null;
  /**
   * The pages open in front of the reader (page ids). Not saved: it is what "this
   * page" means when they ask for a change to the finished pages without a chip.
   */
  looking: string[];
  /** Which step card is on screen and what may show beside it (`core/guide/cardDeck.ts`). */
  cardDeck: CardDeck;
  focus: boolean;
  /**
   * What the reader is doing on the Story tab. While they type in the
   * manuscript or weigh a proposed change, the chat holds back choices that
   * can wait (`core/guide/attention.ts`), so the book and the chat never ask
   * for attention at once.
   */
  storyFocus: StoryFocus | null;
  /** When `storyFocus` last changed: an answer in the chat after it means the reader is with the guide again. */
  storyFocusAt: number;
  /** Bumped to move the cursor to the composer (the story's hint row does). */
  composerFocus: number;
  pendingTarget: PendingTarget | null;
  redraw: RedrawRequest | null;
  quotes: Record<string, QuoteSlot>;
  /** Quote key whose paid action is being started. */
  starting: string | null;
  /** The reopen summary, shown once per open when something changed. */
  away: string | null;
  /** The first blocking print problem, reported by the book pane's preflight. */
  printIssue: PrintIssue | null;
  /** Story analysis (who is in it) is running for the text on screen. */
  analysisRunning: boolean;
  /** Own-words cast extraction is running. */
  extractionRunning: boolean;
  /** Last own-words extraction failure. Kept visible until retry or story change. */
  extractionError: string | null;
  /** Which step that failure came from: reading the story, or planning its pages. */
  extractionStage: "reading" | "planning";
  /** A message that might be a story or an idea, waiting for the reader to say. */
  pendingManuscript: string | null;
  /** Chat skills: a confirmation, a question, a remedy or an offer the reader asked for. */
  agentWell: AgentWell | null;
  /** Chat skills: the follow-up the guide just asked, for the next short reply. */
  agentPending: AgentPending | null;
  /** Tap on a confirmation card: run it (with a choice's args), or say it went stale. */
  confirmAgent: (choice: CommandArgs | null) => Promise<void>;
  cancelAgent: () => void;
  /** Tap on an option the guide offered for a missing argument. */
  answerAgentAsk: (option: AskOption) => Promise<void>;
  /** Run one skill from a button (a remedy, a suggestion). */
  runSkill: (
    call: Omit<CommandCall, "source" | "evidence" | "confidence">,
    /** The passage marked when the reader tapped. Without it the skill works on the whole book. */
    options?: { mark?: StoryMark | null },
  ) => Promise<void>;
  clearAgentWell: () => void;
  clearError: () => void;
  setPrintIssue: (issue: ChatStudioState["printIssue"]) => void;
  setAnalysisRunning: (running: boolean) => void;
  /** Work the story into the book for whoever it still owes a place, when what it needs of them is known. */
  settleStory: () => Promise<void>;
  setExtractionRunning: (running: boolean) => void;
  setExtractionError: (error: string | null, stage?: "reading" | "planning") => void;
  retryExtraction: () => Promise<void>;
  /** Save the reader's words as the manuscript. Never drafts over them. */
  keepManuscript: (text: string) => Promise<void>;
  /** The pending message is a brief, so the guide may write from it. */
  useManuscriptAsIdea: () => Promise<void>;

  open: (projectId: string) => Promise<void>;
  close: () => void;
  chooseEntry: (entry: GuideEntry) => Promise<void>;
  /**
   * Send a typed message. The story passage the reader has marked goes with it,
   * taken now; `options.mark` replaces that for a retry.
   */
  send: (text: string, options?: { mark?: StoryMark | null }) => Promise<void>;
  retry: () => Promise<void>;
  /**
   * Rewinds the book and the thread to before this message. A reader taking a
   * message back to edit it (`quiet`) gets no "Undone." line; any other rewind
   * says so, so the thread never just carries on as if nothing happened.
   */
  /**
   * Take back one message's change. `mode` answers the conflict card: only that
   * change (`force`), or it and everything after it (`through`).
   */
  undo: (messageId: string, options?: { quiet?: boolean; mode?: "force" | "through" }) => Promise<void>;
  /** Put back a change that was undone. */
  redo: (messageId: string) => Promise<void>;
  skipFact: (fact: GuideFactId) => Promise<void>;
  retryStory: () => Promise<void>;
  /** Stop the draft that is being written; the page goes back to how it was. */
  stopStory: () => Promise<void>;
  /** "Write the story": the reader is done shaping it. */
  startStory: () => Promise<void>;
  /** Record the go-ahead without running the turn's follow-up (the caller does). */
  markStoryStart: () => Promise<void>;
  /** A tap on the story card: set, change or clear one story detail. */
  setStoryDetail: (id: StoryDetailId, patch: DetailPatch | null) => Promise<void>;
  /** The answer to "is it for 3-year-olds?": this age group, then the next step. */
  chooseAudience: (ageRangeId: string) => Promise<void>;
  /** Own words: skip the optional age-group question and keep the current one. */
  skipOwnAudience: () => Promise<void>;
  /** Own words: keep the chosen age group when a stated age points somewhere else. */
  keepOwnAudience: () => Promise<void>;
  /** Write stated ages for people the story left undated, then move on. */
  confirmCastAges: (ages: { id: string; years: number }[]) => Promise<void>;
  say: (candidates: GuideLineCandidate[], extra?: SayExtra) => string | undefined;
  /**
   * Turns in progress. While one runs, lines nobody asked for (a job finished)
   * wait, and the wells hold still, so the reply is what the reader sees next.
   */
  floor: number;
  /**
   * Record a tap as the reader's line, then run it. With `undoable`, the line's
   * undo puts the book back, unless the run reports it spent Sparks
   * ({@link TapOutcome}); its reply lines follow `reply`.
   */
  tap: (
    label: string,
    run: () => Promise<unknown>,
    options?: {
      undoable?: boolean;
      reply?: GuideLineCandidate[];
      /** Object URLs of the pictures the reader chose, shown in their line for this visit. */
      thumbs?: string[];
      /** The marked passage this tap acts on, quoted in the reader's line. */
      mark?: StoryMark | null;
    },
  ) => Promise<void>;
  /** Whether a line (or a marker saved with one) was already said on this book. */
  said: (mark: string) => boolean;
  setView: (view: BookViewId | null) => void;
  setChip: (target: GuideTarget | null) => void;
  /** Bring a page into view on the right (and select it). The book pane answers each new request once. */
  pageJump: { unitId: string; nonce: number } | null;
  /** The page a chat chip is pointing at while the pointer is on it: the book rings it. */
  hoverUnit: string | null;
  setHoverUnit: (unitId: string | null) => void;
  /**
   * A spot the reader marked on a picture ("put it here"). The next typed change
   * to that picture is limited to it; it is dropped when used, when another
   * picture is picked, or when the reader clears it.
   */
  pictureRegion: { unitId: string; rect: NormRect } | null;
  setPictureRegion: (region: { unitId: string; rect: NormRect } | null) => void;
  jumpToPage: (unitId: string) => void;
  /**
   * The reader tapped "Draw this page" on a page's card, which showed the price: draw it from what the page
   * says happens on it. Nothing dearer than `upToSparks` starts; anything else leaves the priced button here.
   */
  /** Draw several pages in one go, at the price a tapped button showed (the same gate as `drawPage`). */
  drawPages: (unitIds: string[], upToSparks: number) => Promise<void>;
  drawPage: (
    unitId: string,
    upToSparks: number,
    /** What should change in the picture there, and how: a plain redraw when nothing is given. */
    change?: { instruction: string; mode: RedrawMode },
  ) => Promise<void>;
  /** The order screen was asked for in a message. The studio answers each new request once. */
  orderRequest: number;
  requestOrder: () => void;
  setLooking: (pageIds: readonly string[]) => void;
  setCardDeck: (deck: CardDeck) => void;
  setFocus: (focus: boolean) => void;
  setStoryFocus: (focus: StoryFocus | null) => void;
  /** Put the cursor in the message field, showing it first when an own-words book keeps it away. */
  focusComposer: () => Promise<void>;
  chooseTargetPerson: (person: TargetPerson) => Promise<void>;
  clearRedraw: () => void;
  /**
   * The estimate behind a paid button. `preset` is a price the reader already
   * holds (the pages of a frozen book): used as it is while it lasts.
   */
  ensureQuote: (
    key: string,
    purpose: GenerationQuote["purpose"],
    units: GenerationQuoteUnit[],
    preset?: GenerationQuote | null,
  ) => Promise<void>;
  /** Tap a paid button: start exactly the quoted batch, once. */
  confirm: (key: string, start: (quote: GenerationQuote) => Promise<boolean | void>) => Promise<void>;
  setChatLocale: (locale: string) => Promise<void>;
  /** Own words: the reader asked the guide for something, so the composer shows. */
  askGuide: () => Promise<void>;
  /** Own words: the story is done. The guide reads it and the book carries on from here. */
  finishManuscript: () => Promise<void>;
  /** Own words: what the pictures should show that the text doesn't say. Empty: skipped. */
  savePictureNotes: (text: string) => Promise<void>;
  dismissAway: () => void;
}

// --- Book-side helpers --------------------------------------------------------

function policies(): GuideFactPolicies {
  return useAppConfigStore.getState().guide.facts;
}

function wording() {
  return useAppConfigStore.getState().guide.wording;
}

function briefConfig() {
  return useAppConfigStore.getState().guide.brief;
}

function audienceConfig() {
  return useAppConfigStore.getState().audience;
}

function patchContext() {
  const { audience, artStyles, storyCraft } = useAppConfigStore.getState();
  return guidePatchContext({ audience, artStyles, storyCraft });
}

/** A bare go-ahead typed while the story card is open. Anything longer goes to the interpreter. */
const TYPED_START = { test: (text: string): boolean => isBareGoAhead(text) };

function live(): Project | null {
  return useProjectsStore.getState().current();
}

/**
 * Whether a turn that was meant to state or change a fact left the book untouched.
 *
 * The old guide composed "I didn't quite catch that" itself and could test for
 * it; this studio's reply comes from the model, so there is no sentence to match.
 * What is observable, and what the sentence stood for, is the result: a message
 * the interpreter read as an answer or a revision, that wrote nothing and
 * restated nothing. Questions, chat and skips are not failures to land a fact.
 */
function landedNothing(
  intent: string,
  applied: readonly string[],
  unchanged: readonly string[],
): boolean {
  return (intent === "answer" || intent === "revise") && applied.length === 0 && unchanged.length === 0;
}

/**
 * Change the book in memory now; the save follows on its own.
 *
 * The store applies the change synchronously and queues the save (debounced,
 * retried, kept on this device until the cloud has it). Waiting for that save
 * here cost every turn a debounce plus a whole-book transaction per change, one
 * after another, while the composer showed "sending". Nothing in the
 * conversation reads the book back from the server; anything that hands the
 * saved book to the server waits with `flushProjectSaves` itself. A mutator that
 * throws still rejects, as before.
 */
function patchBook(mutator: (project: Project) => Project): Promise<void> {
  let failure: { error: unknown } | null = null;
  const saved = useProjectsStore.getState().patchCurrent((project) => {
    try {
      return mutator(project);
    } catch (error) {
      failure = { error };
      return project;
    }
  });
  saved.catch(() => undefined);
  const thrown = failure as { error: unknown } | null;
  return thrown ? Promise.reject(thrown.error) : Promise.resolve();
}

/** The language the app is shown in: the browser's, limited to published locales. */
function uiLanguage(): string {
  const language = typeof navigator === "undefined" ? "en" : (navigator.language?.slice(0, 2).toLowerCase() ?? "en");
  return isPublished(language) ? language : "en";
}

/**
 * The chat language: stored, else the language the app is shown in. Not the book language, which
 * starts from the country and says nothing of the language the reader writes in.
 */
export function chatLocaleOf(project: Project): string {
  return authoringOf(project).chatLocale ?? defaultChatLocale({ ui: uiLanguage(), bookLocale: project.config.contentLocale });
}

/**
 * Store the chat language the book has been using, so it stops depending on the browser. Until the
 * story begins the book's language follows the chat, as it does when the chat changes language.
 */
function withPinnedChatLocale(book: Project, extra: Parameters<typeof withAuthoring>[1] = {}): Project {
  const state = authoringOf(book);
  const locale = chatLocaleOf(book);
  const follow =
    !state.chatLocale && !storyBegun(book) && !state.languageSaid && !state.lockedAt && getBookLanguage(locale).id === locale;
  const config = follow ? { ...book.config, contentLocale: locale as typeof book.config.contentLocale } : book.config;
  return withAuthoring({ ...book, config }, { ...extra, chatLocale: locale });
}

function languageName(id: string | undefined): string {
  return getBookLanguage(id).endonym;
}

function castNames(project: Project): string[] {
  return namedCast(briefOf(project.config)).map((m) => m.name.trim());
}

/** People who still have no age. A same-age group is listed together. */
function ageQuestionNames(project: Project): string[] {
  const missing = namedCast(briefOf(project.config))
    .filter((m) => missingDetails(m).includes("age"))
    .map((m) => m.name.trim());
  const missingKeys = new Set(missing.map((name) => name.toLowerCase()));
  const used = new Set<string>();
  const out: string[] = [];
  for (const group of authoringOf(project).sameAge ?? []) {
    for (const name of group) {
      const key = name.trim().toLowerCase();
      if (!missingKeys.has(key) || used.has(key)) continue;
      used.add(key);
      out.push(name.trim());
    }
  }
  for (const name of missing) {
    if (used.has(name.toLowerCase())) continue;
    out.push(name);
  }
  return out;
}

/** The first animal, toy or creature nobody has said the kind of, with its kind noun. */
function kindQuestion(project: Project): { name: string; what: string } | null {
  const member = namedCast(briefOf(project.config)).find((m) => missingDetails(m).includes("species"));
  return member ? { name: member.name.trim(), what: CAST_KIND_SPECS[castKindOf(member)].noun } : null;
}

function describeOpenFacts(project: Project, missing: readonly GuideFactId[]): string {
  return missing
    .map((id) => {
      if (id !== "ages") return `- ${id}: ${GUIDE_FACTS[id].label}. ${GUIDE_FACTS[id].help}`;
      const names = joinGuideNames(ageQuestionNames(project));
      const groups = (authoringOf(project).sameAge ?? []).map((group) => group.join(" and ")).join("; ");
      const kinds = namedCast(briefOf(project.config))
        .filter((m) => missingDetails(m).includes("species"))
        .map((m) => `what kind of ${CAST_KIND_SPECS[castKindOf(m)].noun} ${m.name.trim()} is`);
      const parts = [
        ...(names ? [`an age for ${names}${groups ? `. Same age: ${groups}` : ""}`] : []),
        ...kinds,
      ];
      return `- ages: still need ${parts.join("; ") || "an age for the children"}`;
    })
    .join("\n");
}

/** The one-row receipt for what a turn changed, read from the book after the patch. */
function receiptFor(project: Project, applied: readonly GuideSlotId[]): GuideReceipt | undefined {
  const parts: GuideReceipt["parts"] = [];
  for (const slot of applied) {
    if (slot === "storyText") continue;
    const value = GUIDE_SLOTS[slot].describe(project);
    if (!value) continue;
    const inferred = slot === "audience" && project.config.audienceFromCast !== "custom";
    parts.push({ value, ...(inferred ? { inferred: true } : {}) });
  }
  return parts.length > 0 ? { parts } : undefined;
}

/** A receipt that also carries the turn's changes to the book (or the changes alone). */
function withEdits(receipt: GuideReceipt | undefined, edits: readonly EditEvent[], from: string | undefined): GuideReceipt | undefined {
  if (edits.length === 0) return receipt;
  return {
    parts: receipt?.parts ?? [],
    ...(receipt?.thumbs ? { thumbs: receipt.thumbs } : {}),
    edits: storedEdits(edits),
    ...(from ? { from } : {}),
  };
}

/** Facts a set of applied or restated slots resolves. */
function factsOf(slots: readonly GuideSlotId[]): GuideFactId[] {
  return (Object.keys(GUIDE_FACTS) as GuideFactId[]).filter(
    (id) => slots.includes(GUIDE_FACTS[id].slot) || (id === "ages" && slots.includes("castKinds")),
  );
}

// --- Story draft ------------------------------------------------------------

/**
 * The run whose result may still land. A newer detail starts a newer run;
 * the older one is dropped when it finishes, however late.
 */
let storyToken = 0;
/** Stops the request of the draft being written, when the reader stops it or a newer run replaces it. */
let storyAbort: AbortController | null = null;
/** The run the reader stopped: its abort is not a failure to report. */
let storyStopped: number | null = null;
/**
 * Hands the draft on screen to the run that is polishing it, when the reader
 * keeps it: Stop during the polish means "this one is good", never "throw it
 * away". Set only while a run is waiting for its draft.
 */
let storyKeep: { startedAt: number; keep: (draft: StoryDraftResult) => void } | null = null;

async function draftStory(): Promise<void> {
  let project = live();
  if (!project) return;
  let brief = briefOf(project.config);
  // A pasted manuscript is the story. Drafting would replace the reader's words.
  if (journeyEntry(project) === "own" || brief.mode === "own") return;
  if (!isBriefReady(brief)) return;
  // Until the reader picks an age group, the story is written for the first child's.
  if (withLinkedAudience(project, audienceConfig()) !== project) {
    await patchBook((p) => withLinkedAudience(p, audienceConfig()));
    project = live() ?? project;
  }
  // A picked idea card is for one story. It goes once the parent tells the plot
  // themselves, and when they ask for another story from the same brief: written
  // again on the same idea, "another one" would be the same plot.
  if (brief.premise) {
    const sameBrief =
      brief.generatedSignature ===
      storyBriefSignature(brief, project.config.ageRangeId, project.config.readingModeId, project.config.contentLocale);
    if (brief.customTheme?.trim() || (sameBrief && project.config.storyText.trim())) {
      await patchBook((p) => {
        const { premise: _dropped, ...rest } = briefOf(p.config);
        void _dropped;
        return { ...p, config: { ...p.config, storyBrief: rest } };
      });
      project = live() ?? project;
      brief = briefOf(project.config);
    }
  }
  watchSupersededDraft();
  // Writing over a story the reader has: what they had stays one Undo away, on
  // the message that asked for the new one.
  const replacing = project.config.storyText.trim() ? project : null;
  const askedBy = replacing
    ? useChatStudio.getState().session.messages.findLast((m) => m.role === "reader")?.id
    : undefined;
  const token = ++storyToken;
  const { ageRangeId, readingModeId, contentLocale } = project.config;
  const signature = storyBriefSignature(brief, ageRangeId, readingModeId, contentLocale);
  const startedAt = Date.now();
  storyAbort?.abort();
  const abort = new AbortController();
  storyAbort = abort;
  const projectId = project.id;
  startStoryStream(projectId, startedAt);
  /** The page finishes revealing the draft and ends the stream itself. */
  let revealing = false;
  await patchBook((p) => withAuthoring(p, { storyRun: { signature, startedAt, status: "running" } }));
  try {
    const prefetchedPremise = await takePrefetchedPremise(projectId, signature, abort.signal);
    // The reader may keep the finished first draft while it is polished (`stopStoryDraft`).
    const kept = new Promise<StoryDraftResult>((resolve) => {
      storyKeep = { startedAt, keep: resolve };
    });
    const written = storyDraftRemote(project, brief, {
      signal: abort.signal,
      ...(prefetchedPremise ? { prefetchedPremise } : {}),
      thoughtLocale: chatLocaleOf(project).slice(0, 2).toLowerCase(),
      onProgress: (event) => {
        if (token !== storyToken) return;
        if (event.type === "polishing") polishStoryStream(startedAt, event.reason);
        else if (event.type === "idea") ideaStoryStream(startedAt, event.hook);
        else if (event.type === "step") stepStoryStream(startedAt, event);
        else if (event.type === "summary") summaryStoryStream(startedAt, event.summary);
        else if (event.type === "thinking") thinkStoryStream(startedAt, event.headline);
        else updateStoryStream(startedAt, { title: event.title, story: event.story });
      },
    });
    // A kept draft ends the request; what it then says is nobody's business.
    written.catch(() => undefined);
    const draft = await Promise.race([written, kept]);
    if (token !== storyToken) return;
    const current = live();
    if (!current || current.id !== project.id || authoringOf(current).storyRun?.startedAt !== startedAt) return;
    // A newer detail landed while this was writing: its run replaces this one.
    const now = briefOf(current.config);
    const nowSignature = storyBriefSignature(now, current.config.ageRangeId, current.config.readingModeId, current.config.contentLocale);
    if (nowSignature !== signature) {
      // Not every change comes by the chat (an age typed on a plate, a kind on the cast),
      // so nothing else may restart the draft: this run hands over to one from the
      // latest facts, or ends, rather than leave the story "writing" for good.
      const ownWords = journeyEntry(current) === "own" || now.mode === "own";
      if (!ownWords && isBriefReady(now)) {
        sayRewriting();
        void draftStory();
        return;
      }
      await patchBook((p) =>
        authoringOf(p).storyRun?.startedAt === startedAt ? withAuthoring(p, { storyRun: undefined }) : p,
      );
      return;
    }
    revealing = settleStoryStream(startedAt, draft.title, draft.story);
    // The draft came back read: who is in it is saved with its words, in the same
    // write, so the story is never read a second time just to find them.
    const read = draft.analysis;
    const withRead = (p: Project): Project =>
      read
        ? withAnalysisCharacters(
            withStoryAnalysis(
              p,
              { summary: read.summary, generatedAt: Date.now(), model: read.model, sourceStoryText: draft.story },
              read.anchors,
              read.embeddings,
            ),
            read.anchors,
          )
        : p;
    await patchBook((p) =>
      withRead(withLanguageRemembered(
        withAuthoring(
          {
            ...p,
            config: {
              ...p.config,
              storyText: draft.story,
              storyBrief: {
                ...briefOf(p.config),
                generatedAt: Date.now(),
                generatedSignature: signature,
                generatedForAge: ageRangeId,
                generatedForLocale: contentLocale,
              },
            },
            ...(draft.title && !authoringOf(p).cover?.titleEdited ? { title: draft.title } : {}),
          },
          {
            storyRun: { signature, startedAt, status: "done" },
            // A new story brings new subtitle ideas, and its cover words are asked about again.
            cover: {
              ...authoringOf(p).cover,
              subtitleIdeas: draft.subtitles?.length ? draft.subtitles : undefined,
              confirmedAt: undefined,
            },
          },
        ),
      )),
    );
    const saved = read ? live() : undefined;
    if (saved?.id === projectId) void bindCastLikenesses(saved);
    if (replacing && askedBy) keepUndoOfReplacedStory(askedBy, replacing);
    useChatStudio.getState().say([{ key: "storyReady", priority: "result" }], { unprompted: true });
    if (read && saved?.id === projectId) {
      const { sayFoundCast } = await import("./chatPipeline");
      sayFoundCast(draft.story, read.anchors);
    }
    // What the reader asked to change while it was written, made on the draft now.
    const asked = takeStoryChangesAfterDraft(projectId);
    if (asked) {
      const { reviseStoryFor } = await import("../ui/guide/bookActions");
      await reviseStoryFor(asked);
    }
  } catch (err) {
    if (token !== storyToken || storyStopped === startedAt) return;
    takeStoryChangesAfterDraft(projectId);
    await patchBook((p) =>
      authoringOf(p).storyRun?.startedAt === startedAt
        ? withAuthoring(p, { storyRun: { signature, startedAt, status: "failed", error: describeError(err) } })
        : p,
    );
    useChatStudio.getState().say([{ key: "storyFailed", priority: "blocking" }], { unprompted: true });
  } finally {
    if (storyAbort === abort) storyAbort = null;
    if (storyKeep?.startedAt === startedAt) storyKeep = null;
    if (!revealing) endStoryStream(startedAt);
  }
}

/** Put the story a new draft replaced behind Undo on the reader's message that asked for it. */
function keepUndoOfReplacedStory(messageId: string, before: Project): void {
  const after = live();
  if (!after || after.id !== before.id) return;
  const restore = snapshot(before, after);
  if (!restore || restore.length > GUIDE_RESTORE_MAX_CHARS) return;
  useChatStudio.setState((state) => ({
    session: {
      ...state.session,
      messages: state.session.messages.map((m) =>
        m.id === messageId && m.role === "reader" && !m.restore ? { ...m, restore } : m,
      ),
    },
  }));
}

/**
 * Stop the draft being written. Nothing of it is kept: the story it was about
 * to replace (or the empty page) stays, and the next detail or go-ahead in the
 * chat writes a new one.
 */
async function stopStoryDraft(): Promise<void> {
  const project = live();
  const run = project ? authoringOf(project).storyRun : undefined;
  if (!project || run?.status !== "running" || run.translating) return;
  // The whole draft is on screen and only being polished: keep it as it is.
  const stream = useStoryStream.getState();
  if (
    storyKeep?.startedAt === run.startedAt &&
    stream.startedAt === run.startedAt &&
    stream.polishing &&
    stream.previous.trim()
  ) {
    const { keep } = storyKeep;
    storyKeep = null;
    keep({ title: stream.title, story: stream.previous.trim() });
    storyAbort?.abort();
    return;
  }
  storyStopped = run.startedAt;
  storyToken += 1;
  // A change asked for during this draft has nothing left to be made on.
  takeStoryChangesAfterDraft(project.id);
  storyAbort?.abort();
  storyAbort = null;
  endStoryStream(run.startedAt);
  // Remember what it was stopped on: the next message that changes nothing
  // (a question, a thank-you) must not start the same draft again.
  await patchBook((p) =>
    authoringOf(p).storyRun?.startedAt === run.startedAt
      ? withAuthoring(p, { storyRun: undefined, storyStoppedFor: stamp(run.signature) })
      : p,
  );
  useChatStudio.getState().say([{ key: "storyStopped", priority: "result" }], { unprompted: true });
}

function sayRewriting(): void {
  useChatStudio.getState().say([{ key: "storyRewriting", priority: "result" }], { unprompted: true });
}

let supersededWatch: (() => void) | null = null;
let supersededTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * A fact changed outside the chat (an age typed on a plate, a kind on the
 * cast) while the draft is written: start again from it now, and say so,
 * rather than finish a draft that is thrown away the moment it lands. A
 * change made in the chat is the turn's own to restart.
 */
function watchSupersededDraft(): void {
  if (supersededWatch) return;
  supersededWatch = useProjectsStore.subscribe(() => {
    if (supersededTimer) return;
    supersededTimer = setTimeout(() => {
      supersededTimer = null;
      const project = live();
      if (!project || useChatStudio.getState().sending || !storyRunSuperseded(project)) return;
      const brief = briefOf(project.config);
      if (journeyEntry(project) === "own" || brief.mode === "own" || !isBriefReady(brief)) return;
      sayRewriting();
      void draftStory();
    }, 1200);
  });
}

/** Whether the reader stopped a draft of these very facts, and gave no new one since. */
function stoppedOnTheseFacts(project: Project): boolean {
  const stopped = authoringOf(project).storyStoppedFor;
  if (!stopped) return false;
  const c = project.config;
  return stopped === stamp(storyBriefSignature(briefOf(c), c.ageRangeId, c.readingModeId, c.contentLocale));
}

/** Whether the story was written from facts that have since changed. */
function storyRunSuperseded(project: Project): boolean {
  const run = authoringOf(project).storyRun;
  if (run?.status !== "running" || run.translating) return false;
  const c = project.config;
  return storyBriefSignature(briefOf(c), c.ageRangeId, c.readingModeId, c.contentLocale) !== run.signature;
}

// --- Store --------------------------------------------------------------------

let saveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Store a book's transcript. A new book's is held until the book itself is
 * stored, so a book that is left empty leaves no conversation behind either.
 */
function saveTranscript(projectId: string, session: GuideSession): Promise<void> {
  rememberMessages(projectId, session);
  return whenProjectStored(projectId, "guide", () =>
    getRepos()
      .then((repos) => repos.guide.saveMerged(projectId, session, knownMessagesOf(projectId)))
      .then(() => undefined)
      .catch(() => {}),
  );
}

/**
 * Every message id this tab has held, per book. A stored message outside it was
 * written by another tab or device and is kept when this tab saves; one inside
 * it that this tab no longer has was removed here on purpose.
 */
const knownMessages = new Map<string, Set<string>>();
function knownMessagesOf(projectId: string): Set<string> {
  let known = knownMessages.get(projectId);
  if (!known) knownMessages.set(projectId, (known = new Set()));
  return known;
}
function rememberMessages(projectId: string, session: GuideSession): void {
  const known = knownMessagesOf(projectId);
  for (const message of session.messages) known.add(message.id);
}
/** React Strict Mode and fast remounts may ask to open the same book twice. */
const openTasks = new Map<string, Promise<void>>();
/**
 * The marks of recent reader lines, for a retry of one that failed to send. Kept
 * for this visit only: after a reload the line still shows its quote, but the
 * exact span is gone and the reader marks it again.
 */
const failedMarks = new Map<string, StoryMark>();
function rememberMarkFor(messageId: string, mark: StoryMark): void {
  failedMarks.set(messageId, mark);
  while (failedMarks.size > 8) failedMarks.delete(failedMarks.keys().next().value as string);
}

export const useChatStudio = create<ChatStudioState>((set, get) => {
  const persist = (): void => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const { projectId, session } = get();
      if (!projectId) return;
      void saveTranscript(projectId, session);
    }, 300);
  };

  const append = (message: GuideMessage): void => {
    set((state) => ({ session: appendGuideMessage(state.session, message) }));
    // The reader writing in a new book's chat is its first information: the book is stored from here.
    const projectId = get().projectId;
    if (message.role === "reader" && projectId) useProjectsStore.getState().keepDraft(projectId);
    persist();
  };

  const patchMessage = (messageId: string, patch: Partial<GuideMessage>): void => {
    set((state) => ({
      session: {
        ...state.session,
        messages: state.session.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
      },
    }));
    persist();
  };

  // A line being phrased is held back (with everything after it) and revealed
  // once, so nothing the reader is already reading changes under them.
  const phrasing = new Map<string, number>();
  const refined = new Set<string>();
  const isPending = (messageId: string): boolean =>
    get().session.messages.some((m) => m.id === messageId && m.pending);
  const reveal = (messageId: string): void => {
    phrasing.delete(messageId);
    if (isPending(messageId)) patchMessage(messageId, { pending: undefined });
  };
  const holdLine = (messageId: string): void => {
    phrasing.set(messageId, (phrasing.get(messageId) ?? 0) + 1);
  };
  const releaseLine = (messageId: string, patch?: Partial<GuideMessage>): void => {
    if (!isPending(messageId)) {
      phrasing.delete(messageId);
      // Late phrasing is dropped in an English chat: the reader already has the
      // configured line, in their language. In any other chat that line is the
      // English meaning, so the phrasing still replaces it, once.
      if (patch && showsConfiguredMeaning(messageId)) patchMessage(messageId, patch);
      return;
    }
    if (patch) patchMessage(messageId, patch);
    const left = (phrasing.get(messageId) ?? 1) - 1;
    if (left <= 0) reveal(messageId);
    else phrasing.set(messageId, left);
  };
  /** A guide line still showing its configured (English) meaning in a chat that speaks another language. */
  const showsConfiguredMeaning = (messageId: string): boolean => {
    const project = live();
    if (!project || !needsGuideSpeech(chatLocaleOf(project))) return false;
    const message = get().session.messages.find((m) => m.id === messageId);
    return Boolean(message && message.role === "guide" && !message.localized && !refined.has(messageId));
  };
  const appendHeld = (message: GuideMessage, held: boolean): void => {
    append(held ? { ...message, pending: true } : message);
    if (held) setTimeout(() => reveal(message.id), REVEAL_BUDGET_MS);
  };

  // The reader just told the story in words the guide kept. The next question
  // says so first (and, for ages, why it asks), once.
  /** What the facts of the turn in progress changed on the book, as the studio played it. */
  let turnFactEdits: EditEvent[] = [];
  let heardStory = false;
  /** The parent's own words were saved with the book this turn (whether or not they were read). */
  let keptWords = false;
  // People the reader named that nothing saved: the next line offers them instead of asking "who?".
  let peopleToConfirm: string[] | null = null;
  // People the guide already said the story is being rewritten for, so it does not say it twice.
  let announcedStory = new Set<string>();
  let settling = false;
  // Looks given earlier that found their person this turn.
  let placedNow: { name: string; look: string }[] = [];

  // Lines nobody asked for wait while a turn is running, then follow its reply.
  const queued: (() => void)[] = [];
  const enterFloor = (): void => set((state) => ({ floor: state.floor + 1 }));
  const leaveFloor = (): void => {
    set((state) => ({ floor: Math.max(0, state.floor - 1) }));
    if (get().floor > 0) return;
    for (const run of queued.splice(0)) run();
    void settleStoryOwed().catch(() => undefined);
  };
  const withFloor = async <T>(run: () => Promise<T>): Promise<T> => {
    enterFloor();
    try {
      return await run();
    } finally {
      leaveFloor();
    }
  };
  const whenFloorFree = (run: () => void): void => {
    if (get().floor > 0) queued.push(run);
    else run();
  };

  /**
   * Log something the reader did that is not a typed message.
   *
   * The turn log only ever sees sentences, so a book answered by tapping looked
   * like it never happened. Never given free text or a name: a tap's label can be
   * a child's name or a pasted note, so callers pass ids, counts and kinds only.
   * Fire-and-forget — the reader's action does not wait on its own bookkeeping.
   */
  const track = (kind: GuideEventKind, detail?: GuideEventDetail): void => {
    const projectId = get().projectId;
    if (!projectId) return;
    reportGuideEventRemote({ projectId, kind, ...(detail ? { detail } : {}) });
  };

  const localize = (messageId: string, meaning: string, names: string[]): void => {
    const project = live();
    if (!project) return;
    const locale = chatLocaleOf(project);
    if (!needsGuideSpeech(locale)) return;
    const language = `${getBookLanguage(locale).endonym} (${locale})`;
    holdLine(messageId);
    void guideSpeakRemote({
      projectId: project.id,
      language,
      names,
      lines: [{ id: "line", meaning }],
    })
      .then(({ lines }) => {
        const text = lines.line?.trim();
        const phrased = text && text !== meaning && !refined.has(messageId);
        releaseLine(messageId, phrased ? { localized: { locale, text } } : undefined);
      })
      .catch(() => releaseLine(messageId));
  };

  /**
   * After the reader's turn, or whenever the book moved on: start the story if
   * this patch resolved the last item; otherwise ask the one thing still missing.
   */
  const afterTurn = async (answer: GuideLineCandidate | null, receipt?: GuideReceipt): Promise<void> => {
    const project = live();
    if (!project) return;
    const lines: GuideLineCandidate[] = answer ? [answer] : [];
    const marks: string[] = [];
    const p = policies();
    const clarificationOpen = Boolean(get().pendingTarget);
    const brief = briefConfig();

    if (storyRunSuperseded(project)) {
      void draftStory();
    } else if (storyBriefWell(project, p, { clarificationOpen, brief })) {
      const stage = briefStage(project, brief);
      if (stage.kind === "ask") {
        const names = joinGuideNames(castNames(project));
        lines.push({ key: "briefAsk", priority: "question", vars: { what: detailQuestion(stage.detail, names) } });
        await patchBook((b) =>
          withAuthoring(b, { briefAsked: [...(authoringOf(b).briefAsked ?? []), stage.detail], briefOpen: stage.detail }),
        );
        set({ agentPending: { expects: `the story detail "${stage.detail}" (write it under storyIdea), or a go-ahead (draftStory)` } });
      } else if (stage.kind === "review") {
        // The brief is complete: pick the story's idea now, so the writer starts the moment they say go.
        void prefetchPremise(project);
        if (!get().said("briefOffer")) lines.push({ key: "briefOffer", priority: "question" });
        else if (receipt?.parts.length) lines.push({ key: "briefMore", priority: "question" });
      }
    } else if (readyToDraft(project, p, { clarificationOpen, brief }) && !stoppedOnTheseFacts(project)) {
      // Confirm-once facts are said with the start of the work they confirm.
      for (const fact of factsToConfirm(project, p)) {
        if (fact === "readingAge") {
          const first = readingAgeSource(project);
          const age = first?.age;
          if (first && age !== undefined) {
            lines.push({ key: "readingAgeNote", priority: "confirm", vars: { names: first.name.trim(), n: age } });
          }
        }
      }
      const said = factsToConfirm(project, p);
      const chat = chatLocaleOf(project);
      const book = project.config.contentLocale;
      const noteLanguage = !authoringOf(project).languageSaid && book && book.slice(0, 2) !== chat.slice(0, 2);
      if (noteLanguage) lines.push({ key: "languageNote", priority: "confirm", vars: { language: languageName(book) } });
      lines.push({ key: "storyStarting", priority: "result" });
      await patchBook((b) =>
        withAuthoring(withFactMarks(b, "saidFacts", said), noteLanguage ? { languageSaid: true } : {}),
      );
      void draftStory();
    } else if (journeyEntry(project) === "guided" && !project.config.storyText.trim()) {
      const missing = missingGuideFacts(project, p);
      const askedBroad = get().said("broadQuestion");
      if (peopleToConfirm && missing.includes("names")) {
        // They did name people. Say what was heard and let them confirm, never a blank "who?".
        lines.push({ key: "confirmPeople", priority: "question", vars: { names: joinGuideNames(peopleToConfirm) } });
        set({
          agentPending: {
            expects: `a yes or no to "is the book about ${peopleToConfirm.join(", ")}?" (a yes: write them under heroes; otherwise the people they name instead)`,
            people: peopleToConfirm,
          },
        });
        await patchBook((b) => withFactMarks(b, "askedFacts", [...broadFacts(p), "names"]));
      } else if (!askedBroad) {
        lines.push({ key: "broadQuestion", priority: "question" });
        await patchBook((b) => withFactMarks(b, "askedFacts", broadFacts(p)));
      } else if (missing.includes("names")) {
        lines.push({ key: "missingNames", priority: "question" });
        await patchBook((b) => withFactMarks(b, "askedFacts", ["names"]));
      } else if (missing.includes("ages")) {
        const names = ageQuestionNames(project);
        const kind = kindQuestion(project);
        if (names.length > 0) {
          // The first time, say why: ages draw people right and set the reading age.
          const explained = get().said("missingAgesWhy") || get().said("missingAgesWhyMany");
          const many = names.length > 1;
          lines.push({
            key: explained ? (many ? "missingAgesMany" : "missingAges") : many ? "missingAgesWhyMany" : "missingAgesWhy",
            priority: "question",
            vars: { names },
          });
        } else if (kind) {
          lines.push({ key: "missingKind", priority: "question", vars: { names: kind.name, what: kind.what } });
        }
        await patchBook((b) => withFactMarks(b, "askedFacts", ["ages"]));
      } else {
        const question = audienceQuestion(project, p, { clarificationOpen, audience: audienceConfig() });
        if (question) {
          // Asked once; after that the well holds it, and a turn that changed something repeats it.
          const asked = get().said("readingAgeAsk") || get().said("readingAgeAskMonths");
          if (!asked || receipt?.parts.length) lines.push(readingAgeAskLine(question));
          if (!asked) await patchBook((b) => withFactMarks(b, "askedFacts", ["readingAge"]));
          set({ agentPending: { expects: readingAgeExpectation(question) } });
        }
      }
    } else if (
      journeyEntry(project) === "own" &&
      !project.config.storyText.trim() &&
      !get().said("ownWordsOpen")
    ) {
      lines.push({ key: "ownWordsOpen", priority: "question" });
    }
    // A look given before its person was in the book has found them: say who has it now.
    if (placedNow.length > 0) {
      lines.push({
        key: "lookPlaced",
        priority: "result",
        vars: { names: joinGuideNames(placedNow.map((item) => item.name)), what: placedNow.map((item) => item.look).join("; ") },
      });
    }
    placedNow = [];
    // A described look still has no person: ask once, rather than keep it quietly or guess.
    const heldLooks = unaskedPendingLooks(project);
    if (
      heldLooks.length > 0 &&
      castNames(project).length > 0 &&
      !lines.some((line) => line.priority === "question" || line.key === "storyStarting")
    ) {
      lines.push({ key: "lookPendingAsk", priority: "question", vars: { what: heldLooks.map((item) => item.look).join("; ") } });
      set({
        agentPending: {
          expects: `describePerson with the look "${heldLooks[0]!.look}" for the person they name`,
        },
      });
      await patchBook((b) => withPendingLooksAsked(b));
    }
    // The reader told the story and a question follows: a short "noted" comes first, once.
    // (Not when the story starts right away: that line already says everything is known.)
    const heardNow = heardStory;
    if (
      heardStory &&
      !get().said("heardStory") &&
      lines.some((line) => line.priority === "question") &&
      !lines.some((line) => line.key === "storyStarting")
    ) {
      lines.push({ key: "heardStory", priority: "result" });
    }
    heardStory = false;
    peopleToConfirm = null;
    const followUp = lines.some(
      (line) =>
        line.key === "missingNames" ||
        line.key === "missingAges" ||
        line.key === "missingAgesMany" ||
        line.key === "missingAgesWhy" ||
        line.key === "missingAgesWhyMany" ||
        line.key === "missingKind",
    );
    const transcript = guideTranscriptWindow(get().session, 8)
      .map((turn) => `${turn.role === "reader" ? "Reader" : "Guide"}: ${turn.text}`)
      .join("\n");
    const learned = [...(receipt?.parts.map((part) => part.value) ?? []), ...(heardNow ? ["their story, kept in their own words"] : [])].join(" · ");
    let messageId: string | undefined;
    if (lines.length > 0 || receipt) messageId = get().say(lines, { marks, refine: followUp, ...(receipt ? { receipt } : {}) });
    if (messageId && followUp) refineNextLine(messageId, project, transcript, learned);
  };

  const refineNextLine = (messageId: string, project: Project, transcript: string, learned: string): void => {
    const p = policies();
    const missing = missingGuideFacts(project, p);
    const locale = chatLocaleOf(project);
    holdLine(messageId);
    void guideAskNextRemote({
      projectId: project.id,
      language: `${getBookLanguage(locale).endonym} (${locale})`,
      names: [...new Set([...castNames(project), ...ageQuestionNames(project)])],
      learned,
      open: describeOpenFacts(project, missing),
      transcript,
    })
      .then((result) => {
        const current = live();
        if (!current) return releaseLine(messageId);
        const stillMissing = missingGuideFacts(current, policies());
        const accepted = acceptGuideQuestion({
          text: result.text,
          asks: result.asks,
          missing: stillMissing,
          requiredMissing: stillMissing.filter((id) => policies()[id].required),
          ageNames: [...ageQuestionNames(current), ...(kindQuestion(current) ? [kindQuestion(current)!.name] : [])],
          sameAgeGroups: authoringOf(current).sameAge ?? [],
          knownNames: castNames(current),
          agedNames: namedCast(briefOf(current.config))
            .filter((m) => !missingDetails(m).includes("age"))
            .map((m) => m.name.trim()),
        });
        const patch = accepted ? { text: result.text, localized: undefined } : undefined;
        releaseLine(messageId, patch);
        // After the release: a late one is applied only while the line still shows the configured meaning.
        if (accepted) refined.add(messageId);
      })
      .catch(() => releaseLine(messageId));
  };

  return {
    projectId: null,
    session: createGuideSession(),
    loaded: false,
    sending: false,
    error: null,
    view: null,
    chip: null,
    looking: [],
    cardDeck: EMPTY_DECK,
    focus: false,
    storyFocus: null,
    storyFocusAt: 0,
    composerFocus: 0,
    pendingTarget: null,
    redraw: null,
    quotes: {},
    starting: null,
    away: null,
    printIssue: null,
    analysisRunning: false,
    extractionRunning: false,
    extractionError: null,
    extractionStage: "reading",
    pendingManuscript: null,
    agentWell: null,
    agentPending: null,

    floor: 0,

    tap: (label, run, options = {}) =>
      withFloor(async () => {
        // The label is deliberately not recorded: it can be a child's name or a
        // note the reader pasted. What is safe, and still countable, is that a tap
        // happened and what kind it was.
        track("tap", { undoable: Boolean(options.undoable), marked: Boolean(options.mark) });
        const before = options.undoable ? live() : null;
        const restore = before ? snapshot(before) : null;
        const message = guideMessage("reader", label, {
          keys: ["tap"],
          ...(restore && restore.length <= GUIDE_RESTORE_MAX_CHARS ? { restore } : {}),
          ...(options.mark ? { quote: markExcerpt(options.mark.text, 240) } : {}),
        });
        append(message);
        if (options.thumbs?.length) rememberThumbs(message.id, options.thumbs);
        if (restore) trimRestores();
        const outcome = tapOutcomeOf(await run());
        // A tap that changed the page design (move the text inward) keeps the
        // earlier version of just those pages, so Undo puts them back too.
        if (before && restore) {
          const after = live();
          const ops = after ? diffDesign(before.design, after.design) : [];
          if (after && ops.length > 0) {
            const entry = useBookHistory.getState().recordDesign({
              projectId: before.id,
              source: "chat",
              label: label.slice(0, 120) || labelForOps(ops),
              before: before.design,
              after: after.design,
            });
            if (entry) {
              set((state) => ({
                session: {
                  ...state.session,
                  messages: state.session.messages.map((m) => (m.id === message.id ? { ...m, changeId: entry.id } : m)),
                },
              }));
              persist();
            }
          }
        }
        // Work already paid for can't be taken back by putting the book back.
        if (outcome.spent && restore) dropRestore(message.id);
        const reply = [...(options.reply ?? []), ...(outcome.reply ?? [])];
        if (reply.length) get().say(reply);
      }),

    confirmAgent: (choice) =>
      withFloor(async () => {
        const well = get().agentWell;
        if (well?.kind !== "agentConfirm" || get().sending) return;
        track("agentConfirm");
        set({ agentWell: null, sending: true, error: null });
        try {
          const turn = await confirmAgentCalls(well.confirm, choice, speakLater);
          if (!turn) {
            await speak([{ key: "confirmExpired", priority: "blocking" }]);
            return;
          }
          await finishAgentTurn(turn, undefined);
        } catch (err) {
          track("error", { where: "agentConfirm" });
          set({ error: describeError(err) });
        } finally {
          set({ sending: false });
        }
      }),

    cancelAgent: () => {
      if (get().agentWell?.kind !== "agentConfirm") {
        set({ agentWell: null });
        return;
      }
      track("agentCancel");
      set({ agentWell: null });
      void withFloor(() => speak([{ key: "confirmCancelled", priority: "result" }]));
    },

    answerAgentAsk: (option) =>
      withFloor(async () => {
        const well = get().agentWell;
        if (well?.kind !== "agentAsk" || get().sending) return;
        // The option's id (a catalog value), never its label.
        track("askAnswer", { skill: well.call.id, arg: well.arg, option: String(option.id).slice(0, 60) });
        append(guideMessage("reader", option.label, { keys: ["tap"] }));
        set({ agentWell: null, sending: true, error: null });
        try {
          await runAgentCalls([{ ...well.call, args: { ...well.call.args, [well.arg]: option.id }, source: "tap" }], [], undefined);
        } catch (err) {
          track("error", { where: "askAnswer" });
          set({ error: describeError(err) });
        } finally {
          set({ sending: false });
        }
      }),

    runSkill: (call, options = {}) =>
      withFloor(async () => {
        if (get().sending) return;
        track("skill", { skill: call.id });
        set({ agentWell: null, sending: true, error: null });
        try {
          await runAgentCalls(
            [{ ...call, evidence: "", confidence: 1, source: "tap" }],
            [],
            undefined,
            null,
            options.mark ?? null,
          );
        } catch (err) {
          track("error", { where: "skill", skill: call.id });
          set({ error: describeError(err) });
        } finally {
          set({ sending: false });
        }
      }),

    clearAgentWell: () => set({ agentWell: null }),

    clearError: () => set({ error: null }),

    setPrintIssue: (issue) => {
      const current = get().printIssue;
      if (current?.unitId === issue?.unitId && current?.code === issue?.code) return;
      set({ printIssue: issue });
    },
    setAnalysisRunning: (running) => set({ analysisRunning: running }),
    settleStory: () => settleStoryOwed(),
    setExtractionRunning: (running) => set({ extractionRunning: running }),
    setExtractionError: (error, stage = "reading") => set({ extractionError: error, extractionStage: stage }),
    retryExtraction: async () => {
      const projectId = get().projectId;
      if (!projectId || get().extractionRunning) return;
      set({ extractionError: null });
      const { advanceStoryPipeline } = await import("./chatPipeline");
      await advanceStoryPipeline(projectId, { retryPlan: true });
    },

    keepManuscript: (text) => withFloor(async () => {
      const story = text.trim();
      if (!story) return;
      await patchBook((book) => {
        const brief = book.config.storyBrief ?? createDefaultStoryBrief("own");
        return withPinnedChatLocale(
          {
            ...book,
            config: {
              ...book.config,
              storyText: story,
              storyBrief: { ...brief, mode: "own" as const },
              styleReady: book.config.styleReady ?? false,
            },
          },
          {
            entry: "own",
            // Pasted as the finished story: nothing left to wait for.
            manuscriptReadyAt: authoringOf(book).manuscriptReadyAt ?? Date.now(),
          },
        );
      });
      set({ pendingManuscript: null, view: "story", sending: false });
      get().say([{ key: "keptStory", priority: "result" }]);
    }),

    useManuscriptAsIdea: () => withFloor(async () => {
      const text = get().pendingManuscript?.trim();
      const project = live();
      if (!text || !project) {
        set({ pendingManuscript: null });
        return;
      }
      set({ pendingManuscript: null, sending: true, error: null });
      const history = guideTranscriptWindow(get().session, TRANSCRIPT_WINDOW);
      try {
        await interpretMessage(text, history, project, { forceBrief: true, cast: namedCast(briefOf(project.config)).map((m) => ({ id: m.id, name: m.name.trim() })) });
      } catch (err) {
        set({ sending: false, error: describeError(err) });
      }
    }),

    open: (projectId) => {
      if (get().projectId === projectId && get().loaded) return Promise.resolve();
      const pending = openTasks.get(projectId);
      if (get().projectId === projectId && pending) return pending;
      set({
        projectId,
        session: createGuideSession(),
        loaded: false,
        sending: false,
        error: null,
        view: null,
        chip: null,
        looking: [],
        cardDeck: EMPTY_DECK,
        focus: false,
        storyFocus: null,
        storyFocusAt: 0,
        pendingTarget: null,
        redraw: null,
        quotes: {},
        starting: null,
        away: null,
        pendingManuscript: null,
        extractionRunning: false,
        extractionError: null,
        analysisRunning: false,
        agentWell: null,
        agentPending: null,
      });
      if (pending) return pending;
      const task = (async () => {
        const repos = await getRepos();
        const session = await repos.guide.load(projectId).catch(() => createGuideSession());
        if (get().projectId !== projectId) return;
        rememberMessages(projectId, session);
        set({ session, loaded: true });

        const first = live();
        if (!first || first.id !== projectId) return;
        // A book drawn in the editor already has its pages, so it is locked like one drawn
        // here. Without this its chat would still be "before the pages": no page skills,
        // and a typed sentence would redraw the selected picture instead of being read.
        if (!authoringOf(first).lockedAt && pagesStarted(first)) {
          await patchBook((b) => (b.id === projectId && !authoringOf(b).lockedAt ? withAuthoring(b, { lockedAt: Date.now() }) : b));
        }
        const project = live();
        if (!project || project.id !== projectId) return;
        const state = authoringOf(project);
        // A draft that was writing when the page closed has nobody waiting for
        // it. The story is text, so writing it again costs nothing.
        // A translation that was running is not a draft: the story is still the old one, so
        // it is left as it was and the reader can ask again. Nothing is written over it.
        if (state.storyRun?.status === "running" && state.storyRun.translating) {
          await patchBook((b) =>
            authoringOf(b).storyRun?.translating ? withAuthoring(b, { storyRun: { ...authoringOf(b).storyRun!, status: "done", translating: undefined } }) : b,
          );
        } else if (state.storyRun?.status === "running") void draftStory();

        if (!journeyEntry(project) && !get().said("opening")) {
          get().say([{ key: "opening", priority: "question" }]);
          if (!state.sparksNoticeAt) {
            const notice = guideMessage("guide", guideCopy(wording(), "sparksNotice"), { keys: ["sparksNotice"] });
            append(notice);
            // Like every other line, said in the chat's language (it arrives once phrased).
            localize(notice.id, notice.text, []);
            await patchBook((b) => withAuthoring(b, { sparksNoticeAt: Date.now() }));
          }
          const openingSession = get().session;
          // The opening is navigation, not a draft. Save it before another mount
          // can load the old empty transcript and say it again.
          if (saveTimer) clearTimeout(saveTimer);
          await saveTranscript(projectId, openingSession);
        }
        if (state.seenAt) set({ away: awaySummary(project, state.seenAt) });
        await patchBook((b) => (b.id === projectId ? withAuthoring(b, { seenAt: Date.now() }) : b));
      })();
      openTasks.set(projectId, task);
      return task.finally(() => {
        if (openTasks.get(projectId) === task) openTasks.delete(projectId);
      });
    },

    close: () => {
      if (saveTimer) clearTimeout(saveTimer);
      forgetThumbs();
      set({
        projectId: null,
        session: createGuideSession(),
        loaded: false,
        looking: [],
        cardDeck: EMPTY_DECK,
        storyFocus: null,
        storyFocusAt: 0,
        pendingTarget: null,
        redraw: null,
        quotes: {},
        extractionError: null,
        agentWell: null,
        agentPending: null,
      });
    },

    chooseEntry: (entry) => withFloor(async () => {
      const project = live();
      if (!project || authoringOf(project).lockedAt || storyBegun(project)) return;
      track("entry", { entry });
      const previous = journeyEntry(project);
      await patchBook((b) => {
        const brief = b.config.storyBrief ?? createDefaultStoryBrief(entry === "own" ? "own" : "guided");
        const withBrief =
          entry === "guided"
            ? withGuidedBriefIfMissing(b)
            : { ...b, config: { ...b.config, storyBrief: { ...brief, mode: "own" as const } } };
        const guided =
          entry === "guided" && withBrief.config.storyBrief?.mode === "own"
            ? { ...withBrief, config: { ...withBrief.config, storyBrief: { ...withBrief.config.storyBrief, mode: "guided" as const } } }
            : withBrief;
        return withPinnedChatLocale({
          ...guided,
          config: { ...guided.config, styleReady: guided.config.styleReady ?? false },
        }, {
          entry,
        });
      });
      set({ view: null });
      if (entry === "own") {
        if (previous !== "own") get().say([{ key: "ownWordsOpen", priority: "question" }]);
        return;
      }
      await afterTurn(null);
    }),

    send: (text, options) => withFloor(async () => {
      const message = text.trim();
      const { projectId, sending, loaded } = get();
      if (!projectId || !loaded || !message || sending) return;
      const project = live();
      if (!project) return;

      // The passage marked in the story goes with this message and no other.
      const mark = options?.mark !== undefined ? options.mark : takeMark();
      const history = guideTranscriptWindow(get().session, TRANSCRIPT_WINDOW);
      const openWell = get().agentWell;
      // The pages the message names are read now and kept as ids, so the thread can show them as chips.
      const refs = pagesNamedIn(message, project).ids.slice(0, 12);
      const line = guideMessage("reader", message, {
        ...(mark ? { quote: markExcerpt(mark.text, 240) } : {}),
        ...(refs.length > 0 ? { pageRefs: refs } : {}),
      });
      if (mark) rememberMarkFor(line.id, mark);
      append(line);
      set({ sending: true, error: null, agentWell: null });
      // Every road below ends here: whatever throws, the message is marked failed (with its
      // retry) and the composer is given back. A turn that left `sending` set would
      // silently refuse every later message until a reload.
      try {
        // A typed answer to the one open confirmation card.
        if (openWell?.kind === "agentConfirm") {
          const typed = typedConfirmation(message);
          const reversible = openWell.confirm.impact.level !== "irreversible" && !openWell.confirm.choices;
          if (typed === "no") {
            track("typed", { route: "confirmNo" });
            set({ sending: false });
            await speak([{ key: "confirmCancelled", priority: "result" }]);
            return;
          }
          if (typed === "yes" && reversible && agentConfig().turn.typedYes) {
            track("typed", { route: "confirmYes" });
            set({ agentWell: openWell, sending: false });
            await get().confirmAgent(null);
            return;
          }
        }

        const locked = Boolean(authoringOf(project).lockedAt);
        if (
          TYPED_START.test(message) &&
          storyBriefWell(project, policies(), { clarificationOpen: Boolean(get().pendingTarget), brief: briefConfig() })
        ) {
          track("typed", { route: "startStory" });
          set({ sending: false });
          await get().startStory();
          return;
        }
        // A draft being written is the story already: a long message then is about it, not a manuscript.
        if (!locked && !project.config.storyText.trim() && authoringOf(project).storyRun?.status !== "running") {
          const entry = authoringOf(project).entry ?? null;
          // A short message is settled in code; a longer one is read by a small model, in any
          // language. A reading that fails or is late is asked about, never guessed.
          const quick = quickOpeningKind(message);
          let reading: OpeningReadingResult | null = null;
          if (!quick) {
            reading = await guideReadOpeningRemote(
              { projectId, text: message, entry },
              AbortSignal.timeout(OPENING_READ_TIMEOUT_MS),
            ).catch(() => null);
          }
          const kind = quick ?? decideOpeningText(reading, { entry });
          const why: GuideEventDetail = {
            chars: message.length,
            ...(entry ? { entry } : {}),
            ...(quick ? {} : { reading: reading?.kind ?? "failed", confidence: reading?.confidence ?? 0 }),
            ...(reading?.source ? { readBy: reading.source } : {}),
            ...(reading?.fallbackReason ? { fallback: reading.fallbackReason } : {}),
          };
          if (kind === "manuscript") {
            track("typed", { route: "manuscript", ...why });
            await get().keepManuscript(message);
            return;
          }
          if (kind === "brief" && reading) {
            // Read as a description of the book wanted: the guide writes from it, as if the
            // parent had tapped "It's an idea", and nothing of it is kept as the story's words.
            track("typed", { route: "brief", ...why });
            await interpretMessage(message, history, project, { forceBrief: true, mark });
            return;
          }
          if (kind === "ambiguous") {
            track("typed", { route: "manuscriptAsk", ...why });
            set({ sending: false, pendingManuscript: message });
            get().say([{ key: "manuscriptAsk", priority: "question" }]);
            return;
          }
          if (kind === "ownIntent" && !journeyEntry(project)) {
            track("typed", { route: "ownIntent" });
            await patchBook((book) => {
              const brief = book.config.storyBrief ?? createDefaultStoryBrief("own");
              return withPinnedChatLocale(
                {
                  ...book,
                  config: {
                    ...book.config,
                    storyBrief: { ...brief, mode: "own" as const },
                    styleReady: book.config.styleReady ?? false,
                  },
                },
                { entry: "own" },
              );
            });
            get().say([{ key: "ownWordsOpen", priority: "question" }]);
            set({ sending: false });
            return;
          }
        }

        // A change to a picture: aimed with the chip, or named in the sentence
        // once there is something drawn to change.
        const chip = get().chip;
        const cast = namedCast(briefOf(project.config)).map((m) => ({ id: m.id, name: m.name.trim() }));
        // Before the pages are drawn, a selected picture means "change this one".
        // Once the book is finished a sentence can be about the words as much as
        // the picture, so the interpreter reads it first; a picture change that
        // no skill covers still reaches the redraw below (`interpretMessage`).
        // A spot marked on a picture is the clearest aim there is: "remove that boy" is a change to that picture,
        // whatever skill the interpreter might have matched it to (it would call it a change to the cast).
        const spot = get().pictureRegion;
        if (
          locked &&
          spot &&
          chip &&
          chip.kind !== "person" &&
          chip.unitId === spot.unitId &&
          !/\?\s*$/.test(message.trim()) &&
          !/^\s*(undo|redo)\b/i.test(message) &&
          pagesNamedIn(message, project).ids.every((id) => id === spot.unitId)
        ) {
          track("typed", { route: "pictureSpot" });
          await routePictureChange(message, project, cast);
          set({ sending: false });
          return;
        }
        // A selected person is the aim, not the request: "make him 2 years old" is
        // a change of age, "make the boots red" a change of look, and only the
        // interpreter, which reads every language, can tell them apart. So a
        // person's sentence is read first (`interpretMessage`, told who is
        // selected), and goes straight to a redraw only when skills are off.
        const readsFirst = chip?.kind === "person" && agentConfig().enabled;
        if (chip && !locked && !readsFirst) {
          track("typed", { route: "pictureChip" });
          await routePictureChange(message, project, cast);
          set({ sending: false });
          return;
        }

        // A clear edit starts while the interpreter is still reading the message.
        // If that reading says it was not an edit, the queued revision is dropped.
        // Not while a person is selected: the sentence is about them.
        const selection = mark ? selectionForMark(mark, project.config.storyText) : null;
        const eager =
          !locked &&
          !openWell &&
          !readsFirst &&
          project.config.storyText.trim().length >= 20 &&
          (!mark || selection) &&
          isEagerStoryEdit(message, Boolean(mark));
        if (eager) void beginEagerStoryRevision(project, message, selection ?? undefined).catch(() => {});
        try {
          await interpretMessage(message, history, project, { cast, mark });
        } finally {
          if (eager) await cancelEagerStoryRevision();
        }
      } catch (err) {
        track("error", { where: "turn" });
        set((state) => ({
          error: describeError(err),
          session: {
            ...state.session,
            messages: state.session.messages.map((entry) => (entry.id === line.id ? { ...entry, failed: true } : entry)),
          },
        }));
        persist();
      } finally {
        set({ sending: false });
      }
    }),

    retry: async () => {
      const { session } = get();
      // The newest message that failed to send. A guide line can follow it (the turn
      // said something before it failed), so it is not always the last one.
      const last = session.messages.findLast((m) => m.role === "reader" && m.failed);
      if (!last) return;
      // A message that was about a marked passage is sent again about that same
      // passage, or not at all: never as a request about the whole story.
      const mark = last.quote ? (failedMarks.get(last.id) ?? null) : null;
      if (last.quote && !mark) {
        set({ error: "The passage you marked isn't available any more. Mark it again and send your message." });
        return;
      }
      failedMarks.delete(last.id);
      track("retry");
      set((state) => ({
        session: { ...state.session, messages: state.session.messages.filter((m) => m.id !== last.id) },
        error: null,
      }));
      await get().send(last.text, { mark: mark ?? null });
    },

    undo: async (messageId, options) => {
      if (get().sending) return;
      track("undo", { mode: options?.mode ?? "default" });
      await undoMessage(messageId, options);
    },

    redo: async (messageId) => {
      if (get().sending) return;
      track("redo");
      const project = live();
      const target = get().session.messages.find((m) => m.id === messageId);
      if (!project || !target?.changeId) {
        get().say([{ key: "nothingToRedo", priority: "result" }]);
        return;
      }
      const outcome = await rewinding(() => useBookHistory.getState().redoEntry(project.id, target.changeId!));
      if (outcome.status === "conflict") {
        await speak([{ key: "redoBlocked", priority: "result", vars: { what: pagesPhrase(project, outcome.newer) } }]);
        return;
      }
      get().say([{ key: outcome.status === "done" ? "redone" : "nothingToRedo", priority: "result" }]);
      persist();
    },

    savePictureNotes: (text) => withFloor(async () => {
      const notes = text.trim().slice(0, PICTURE_NOTES_MAX);
      if (!notes) {
        await patchBook((b) => withFactMarks(b, "skippedFacts", ["pictureNotes"]));
        await afterTurn(null);
        return;
      }
      await patchBook((b) =>
        withFactMarks(
          {
            ...b,
            config: { ...b.config, storyBrief: { ...briefOf(b.config), pictureNotes: notes } },
          },
          "answeredFacts",
          ["pictureNotes"],
        ),
      );
      await afterTurn(null);
    }),

    skipFact: (fact) => withFloor(async () => {
      track("skip", { fact });
      await patchBook((b) => withFactMarks(b, "skippedFacts", [fact]));
      await afterTurn(null);
    }),

    retryStory: async () => {
      // Started, not awaited: a tap holds the chat's turn only while it runs, and the
      // draft takes a while. It reports its own end (ready, failed) in the chat.
      void draftStory();
    },

    stopStory: async () => {
      track("storyStop");
      await stopStoryDraft();
    },

    markStoryStart: async () => {
      await patchBook((b) => withAuthoring(b, { briefStartAt: authoringOf(b).briefStartAt ?? Date.now(), briefOpen: undefined }));
    },

    startStory: () => withFloor(async () => {
      track("storyStart");
      await get().markStoryStart();
      set({ agentPending: null });
      await afterTurn(null);
    }),

    setStoryDetail: (id, patch) => withFloor(async () => {
      const context = patchContext();
      let answeredOpen = false;
      await patchBook((b) => {
        const result = applyGuidePatch(b, { storyIdea: { [id]: patch } }, context);
        answeredOpen = authoringOf(b).briefOpen === id;
        return answeredOpen ? withAuthoring(result.project, { briefOpen: undefined }) : result.project;
      });
      if (answeredOpen) {
        set({ agentPending: null });
        await afterTurn(null);
      }
    }),

    chooseAudience: (ageRangeId) => withFloor(async () => {
      const before = live();
      if (!before) return;
      const kept = suggestedAudience(before, audienceConfig()).id === ageRangeId;
      // Whether the reader took the suggestion is the useful part: it says how
      // often the guide's own proposal is right.
      track("audience", { band: ageRangeId.slice(0, 60), keptSuggestion: kept });
      const profile = resolveAudienceProfile(ageRangeId, audienceConfig());
      await patchBook((b) => withFactMarks(withChosenAudience(b, profile), "answeredFacts", audienceAnswerMarks(before)));
      set({ agentPending: null });
      await afterTurn({
        key: journeyEntry(before) === "own" ? "readingAgeSetOwn" : kept ? "readingAgeKept" : "readingAgeChanged",
        priority: "result",
        vars: { what: profile.label },
      });
    }),

    skipOwnAudience: () => withFloor(async () => {
      const before = live();
      if (!before) return;
      const label = resolveAudienceProfile(before.config.ageRangeId, audienceConfig()).label;
      await patchBook((b) => withFactMarks(b, "skippedFacts", ["readingAge"]));
      set({ agentPending: null });
      await afterTurn({ key: "readingAgeSkipOwn", priority: "result", vars: { what: label } });
    }),

    keepOwnAudience: () => withFloor(async () => {
      const before = live();
      if (!before) return;
      const profile = resolveAudienceProfile(before.config.ageRangeId, audienceConfig());
      await patchBook((b) =>
        withFactMarks(withChosenAudience(b, profile), "answeredFacts", ["readingAge", "readingAgeBand"]),
      );
      set({ agentPending: null });
      await afterTurn({ key: "readingAgeKeptOwn", priority: "result", vars: { what: profile.label } });
    }),

    confirmCastAges: (ages) => withFloor(async () => {
      const before = live();
      if (!before) return;
      const names: string[] = [];
      for (const item of ages) {
        if (!Number.isInteger(item.years) || item.years < 0 || item.years > 120) continue;
        const member = namedCast(briefOf(before.config)).find((person) => person.id === item.id);
        if (!member) continue;
        names.push(member.name.trim());
        await updateCastMember(item.id, { age: item.years, ageMonths: undefined });
      }
      set({ agentPending: null });
      const only = ages.length === 1 ? ages[0] : undefined;
      await afterTurn(
        only
          ? { key: "ageSet", priority: "result", vars: { names: names[0] ?? "", n: only.years } }
          : { key: "agesSet", priority: "result", vars: { names } },
      );
    }),

    say: (candidates, extra = {}) => {
      if (extra.unprompted && get().floor > 0) {
        queued.push(() => void get().say(candidates, extra));
        return;
      }
      const utterance = arbitrateGuideLines(candidates, wording());
      if (!utterance && !extra.receipt) return;
      // News the guide gave already, with nothing said since, is not given again: the same line twice in a
      // row tells the reader nothing new.
      if (extra.unprompted && utterance && !extra.receipt) {
        const last = get().session.messages.at(-1);
        if (last?.role === "guide" && !last.receipt && sameLine(last.keys ?? [], utterance.keys, last.text, utterance.meaning)) return last.id;
      }
      const well = extra.well ?? (utterance ? wellForKeys(utterance.keys) : undefined);
      const project = live();
      const locale = project ? chatLocaleOf(project) : "en-US";
      // News while the guide waits on the reader is reported, not spoken over them.
      const quiet =
        Boolean(extra.unprompted) &&
        !well &&
        !candidates.some((c) => c.priority === "blocking") &&
        floorIsOpen(get().session.messages, locale);
      const marks = [...(utterance?.keys ?? []), ...(extra.marks ?? []), ...(quiet ? ["notice"] : [])];
      const text =
        utterance?.meaning ??
        extra.receipt!.parts.map((part) => part.value).join(" · ");
      const message = guideMessage("guide", text, {
        keys: utterance ? marks : ["receipt", ...marks],
        ...(extra.receipt ? { receipt: extra.receipt } : {}),
        ...(well ? { well } : {}),
      });
      appendHeld(message, Boolean(utterance) && (Boolean(extra.refine) || needsGuideSpeech(locale)));
      if (utterance) localize(message.id, utterance.meaning, utterance.names);
      if (project && well === "audienceConfirm") {
        const question =
          ownAudienceQuestion(project, audienceConfig()) ??
          audienceQuestion(project, policies(), { audience: audienceConfig() });
        if (question) set({ agentPending: { expects: readingAgeExpectation(question) } });
      } else if (project && well === "castAges") {
        const names = peopleNeedingStatedAge(project).map((member) => member.name.trim());
        set({ agentPending: { expects: `setPersonAge for ${names.join(", ")}` } });
      }
      return message.id;
    },

    said: (mark) => get().session.messages.some((m) => m.role === "guide" && m.keys?.includes(mark)),

    // Leaving the tab a chip belongs to closes the card it opened.
    setView: (view) => set((state) => ({ view, chip: chipForView(state.chip, view) })),

    // A chip is set from the tab it belongs to; keeping that tab open is what lets
    // setView know to close the card when the reader leaves it.
    setChip: (target) =>
      set((state) => ({
        chip: target,
        pendingTarget: null,
        ...(target ? { view: targetHomeView(target) } : {}),
        // A marked spot belongs to the picture it was drawn on.
        ...(state.pictureRegion &&
        !(target && target.kind !== "person" && target.unitId === state.pictureRegion.unitId)
          ? { pictureRegion: null }
          : {}),
      })),

    pageJump: null,
    orderRequest: 0,
    requestOrder: () => set((state) => ({ orderRequest: state.orderRequest + 1 })),
    hoverUnit: null,
    setHoverUnit: (unitId) => set((state) => (state.hoverUnit === unitId ? state : { hoverUnit: unitId })),
    pictureRegion: null,
    setPictureRegion: (region) => set({ pictureRegion: region }),
    jumpToPage: (unitId) => {
      const project = live();
      const target = project ? unitTarget(project, unitId) : null;
      set((state) => ({
        pageJump: { unitId, nonce: (state.pageJump?.nonce ?? 0) + 1 },
        view: "pages",
        ...(target ? { chip: target, pendingTarget: null } : {}),
      }));
    },

    drawPages: async (unitIds, upToSparks) => {
      const project = live();
      if (!project || unitIds.length === 0) return;
      const targets = unitIds.map((id) => unitTarget(project, id));
      const [target, ...others] = targets as [(typeof targets)[number], ...typeof targets];
      const key = await offerRedraw(target, "", "new", [], others, false, upToSparks);
      get().say([redrawBeat(key, targets, "answer")]);
    },

    drawPage: async (unitId, upToSparks, change) => {
      const project = live();
      if (!project) return;
      const target = unitTarget(project, unitId);
      const key = await offerRedraw(target, change?.instruction ?? "", change?.mode ?? "new", [], [], false, upToSparks);
      get().say([redrawBeat(key, target, "answer")]);
    },

    setLooking: (pageIds) =>
      set((state) =>
        state.looking.length === pageIds.length && state.looking.every((id, index) => id === pageIds[index])
          ? state
          : { looking: [...pageIds] },
      ),

    setCardDeck: (cardDeck) =>
      set((state) =>
        state.cardDeck === cardDeck ||
        (state.cardDeck.shown === cardDeck.shown &&
          state.cardDeck.since === cardDeck.since &&
          state.cardDeck.missingSince === cardDeck.missingSince &&
          state.cardDeck.beside === cardDeck.beside)
          ? state
          : { cardDeck },
      ),

    setFocus: (focus) => set({ focus }),

    setStoryFocus: (storyFocus) => {
      if (get().storyFocus !== storyFocus) set({ storyFocus, storyFocusAt: Date.now() });
    },

    focusComposer: async () => {
      const project = live();
      if (project && journeyEntry(project) === "own" && authoringOf(project).ownComposer !== true) {
        await patchBook((b) => withAuthoring(b, { ownComposer: true }));
      }
      set((state) => ({ composerFocus: state.composerFocus + 1 }));
    },

    chooseTargetPerson: async (person) => {
      const pending = get().pendingTarget;
      if (!pending) return;
      const target: GuideTarget = { kind: "person", castId: person.id, name: person.name };
      set({ pendingTarget: null, chip: target });
      const project = live();
      if (project) await commitRedraw(project, [target], pending.instruction);
    },

    clearRedraw: () => set({ redraw: null }),

    ensureQuote: async (key, purpose, units, preset) => {
      const existing = get().quotes[key];
      if (existing && existing.status !== "error") {
        if (existing.status === "loading") return;
        if (existing.quote.expiresAt > Date.now() + 60_000) return;
      }
      if (preset && preset.expiresAt > Date.now() + 60_000) {
        set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "ready", quote: preset } } }));
        return;
      }
      const project = live();
      if (!project || units.length === 0) {
        // Without this the button waits on "Estimating…" forever.
        set((state) => ({
          quotes: { ...state.quotes, [key]: { key, status: "error", error: "There's nothing to draw here right now." } },
        }));
        return;
      }
      const kept = keptQuote(project.id, key);
      if (kept) {
        set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "ready", quote: kept } } }));
        return;
      }
      set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "loading" } } }));
      try {
        const quote = await quoteFor(project, purpose, units);
        keepQuote(project.id, key, quote);
        set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "ready", quote } } }));
        // A price put in front of the reader. Paired with `paidConfirm` below, the
        // difference is every price that was looked at and not paid.
        track("quoteShown", { purpose, maxSparks: quote.maximumSparks, units: units.length });
      } catch (err) {
        track("error", { where: "quote", purpose });
        set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "error", error: describeError(err) } } }));
      }
    },

    confirm: async (key, start) => {
      const slot = get().quotes[key];
      // A tap never does nothing: if another start is still on its way, say so rather than ignore it.
      if (get().starting) {
        if (get().starting !== key) set({ error: "Something else is still starting. Give it a moment, then tap again." });
        return;
      }
      if (!slot || slot.status !== "ready") return;
      set({ starting: key, error: null });
      try {
        let quote = slot.quote;
        // The worker checks the quote when it picks the job up, which can be a
        // few minutes after the tap if its first trigger is lost.
        if (quote.expiresAt < Date.now() + QUOTE_START_MARGIN_MS) {
          const project = live();
          if (!project) {
            set({ error: "This book isn't open any more. Open it again and tap once more." });
            return;
          }
          const fresh = await quoteFor(project, quote.purpose, quote.units);
          keepQuote(project.id, key, fresh);
          set((state) => ({ quotes: { ...state.quotes, [key]: { key, status: "ready", quote: fresh } } }));
          // The price shown is the price charged: a different number waits for another tap.
          if (fresh.maximumSparks !== quote.maximumSparks) {
            // Said, or the tap looks like it did nothing while the number quietly changed.
            set({ error: `The estimate changed to about ${fresh.maximumSparks} Sparks. Tap again to go ahead at that price.` });
            return;
          }
          quote = fresh;
        }
        const started = await start(quote);
        if (started !== false) track("paidConfirm", { purpose: quote.purpose, maxSparks: quote.maximumSparks });
        if (started === false) {
          set({ error: "This book changed since the price was shown. Check it and try again." });
          keepQuote(quote.projectId, key, null);
          // Refused, so the price is stale: the button offers a fresh one instead of "Estimating…" for good.
          set((state) => ({
            quotes: { ...state.quotes, [key]: { key, status: "error", error: "The book changed since this price." } },
          }));
          return;
        }
        keepQuote(slot.quote.projectId, key, null);
        set((state) => {
          const quotes = { ...state.quotes };
          delete quotes[key];
          return { quotes };
        });
      } catch (err) {
        track("error", { where: "confirm" });
        set({ error: describeError(err) });
      } finally {
        set({ starting: null });
      }
    },

    setChatLocale: async (locale) => {
      const project = live();
      if (!project) return;
      const state = authoringOf(project);
      // Before the story starts, the story is written in the chat language unless
      // the reader asked for another one.
      const followBook = !storyBegun(project) && !state.languageSaid && !state.lockedAt;
      await patchBook((b) =>
        withAuthoring(
          followBook && getBookLanguage(locale).id === locale
            ? { ...b, config: { ...b.config, contentLocale: locale as typeof b.config.contentLocale } }
            : b,
          { chatLocale: locale },
        ),
      );
    },

    askGuide: async () => {
      await patchBook((b) => withAuthoring(b, { ownComposer: true }));
      set((state) => ({ composerFocus: state.composerFocus + 1 }));
    },

    finishManuscript: async () => {
      const project = live();
      if (!project || !project.config.storyText.trim() || storyHandedOver(project)) return;
      await patchBook((b) => withAuthoring(b, { manuscriptReadyAt: Date.now() }));
      // Not awaited: the thanks comes first, then what the reading found.
      const { advanceStoryPipeline } = await import("./chatPipeline");
      void advanceStoryPipeline(project.id);
    },

    dismissAway: () => set({ away: null }),
  };

  /**
   * Put the people the parent named into the book, once the turn's own facts are saved.
   *
   * Who was named comes from the interpreter and from the one pattern that cannot be mistaken; what is done
   * about it never depends on the wording (`core/guide/people.ts`). The turn keeps one undo snapshot that
   * covers the people and the story together, so Undo takes them back as one.
   */
  async function addNamedPeople(
    message: string,
    outcome: Awaited<ReturnType<typeof sendGuideTurn>>,
    project: Project,
    turnStart: Project,
  ): Promise<boolean> {
    if (journeyEntry(project) !== "guided") return false;
    const found = peopleToAdd(
      project,
      [...outcome.mentioned, ...wordsMentioned([message, briefOf(project.config).sourceText ?? ""])],
      {
        removing: [...outcome.commands, ...outcome.overflowCommands]
          .filter((call) => call.id === "removePerson")
          .map((call) => call.args.person ?? ""),
      },
    );
    if (found.length === 0) return false;
    const before = live();
    if (!before) return false;
    let names: string[] = [];
    await patchBook((book) => {
      const result = addMentionedPeople(book, found, { now: Date.now(), guest: false, styles: [], languages: [] }, message);
      names = result.names;
      if (names.length === 0) return book;
      // A story that already speaks of them is still the story for the brief that now holds them.
      return missingFromStory(result.project, names).length === 0 ? keepDraftCurrent(book, result.project) : result.project;
    });
    if (names.length === 0) return false;
    const after = live();
    if (after) attachRestore(snapshot(before, after));
    // Said at once, not with the turn's other lines: whichever way the turn goes on, the parent hears it.
    // What the story will do is decided by the same rule that later does it (`storyOwedStatus`).
    const owed = after ? withStoryOwed(after, joinedPeople(before, after), wasDraftCurrent(before)) : null;
    const status = owed ? storyOwedStatus(owed) : { state: "none" as const };
    if (status.state === "ready") announcedStory = new Set(status.members.map((member) => member.id));
    // Everyone who joined this turn, not only the ones added here: the turn's facts may already have
    // added most of them, and "I've added Aren and Amira" then reads as if the others were left out.
    const joinedThisTurn = after ? joinedPeople(turnStart, after).map((member) => member.name) : [];
    const announced = joinedThisTurn.length > names.length ? joinedThisTurn : names;
    get().say([
      {
        key: status.state === "ready" ? "peopleAddedStory" : status.state === "waiting" ? "peopleAddedAge" : "peopleAdded",
        priority: "result",
        vars: { names: joinGuideNames(announced) },
      },
    ]);
    return true;
  }

  /**
   * Whoever joined the book this turn, by any road (a fact, a skill, or the parent's own words), and the
   * written story does not speak of them: write it down as owed. Settled by `settleStoryOwed` once the
   * turn is over and what the story needs of them is known. The one place that decides it, so no way of
   * adding a person leaves the story behind.
   */
  async function noteStoryOwed(before: Project): Promise<void> {
    const first = live();
    if (!first || first.id !== before.id) return;
    const joined = joinedPeople(before, first);
    if (joined.length === 0) return;
    // Whoever the story reading already knows is that person from now on, not only after the next reading.
    await patchBook((book) => withAnchorsLinked(book, joined));
    const after = live();
    if (!after || !storyRewritable(after)) return;
    const lacking = missingFromStory(
      after,
      joined.map((member) => member.name.trim()),
    );
    if (lacking.length === 0) {
      // The story already speaks of them: it is still the story for the brief that now holds them.
      await patchBook((book) => keepDraftCurrent(before, book));
      return;
    }
    const current = wasDraftCurrent(before);
    await patchBook((book) =>
      withStoryOwed(
        book,
        joined.filter((member) => lacking.includes(member.name.trim())),
        current,
      ),
    );
  }

  /**
   * Rewrite the story for the people it owes a place, as soon as it knows what it needs of them. Run when
   * a turn is over, whatever that turn was: the answer to an age question comes by the chat, the card or a
   * tap, and all of them end here. Runs on its own: the rewrite takes a while and the parent can go on.
   */
  async function settleStoryOwed(): Promise<void> {
    if (settling) return;
    settling = true;
    try {
      const project = live();
      if (!project) return;
      const status = storyOwedStatus(project);
      if (status.state === "none" || status.state === "busy" || status.state === "waiting") return;
      if (status.state === "settled") {
        await patchBook((book) => {
          const cleared = withoutStoryOwed(book);
          return status.covered && status.current ? stampDraftCurrent(cleared) : cleared;
        });
        return;
      }
      // Cleared first: a rewrite that fails is told to the parent, never retried behind their back.
      await patchBook(withoutStoryOwed);
      const fresh = new Set(announcedStory);
      announcedStory = new Set();
      if (status.members.some((member) => !fresh.has(member.id))) {
        get().say([{ key: "storyAddingPeople", priority: "result", vars: { names: joinGuideNames(status.names) } }]);
      }
      await rewriteStoryFor(project.id, status.current, status.members.map(roleOfMember), status.names);
    } finally {
      settling = false;
    }
  }

  /** Work new people into the written story in the background, and say how it went. */
  async function rewriteStoryFor(projectId: string, wasCurrent: boolean, added: MentionedPerson[], names: string[]): Promise<void> {
    const result = await reviseStoryForPeople(projectId, wasCurrent, added, names).catch(
      () => ({ status: "failed", reason: "the story could not be revised" }) as const,
    );
    const who = joinGuideNames(names);
    const line: GuideLineCandidate | null =
      result.status === "applied"
        ? result.stillMissing.length > 0
          ? { key: "storyPeopleMissing", priority: "result", vars: { names: joinGuideNames(result.stillMissing) } }
          : { key: "storyHasPeople", priority: "result", vars: { names: who } }
        : result.status === "failed"
          ? { key: "storyPeopleFailed", priority: "result", vars: { names: who } }
          : null;
    if (line) whenFloorFree(() => get().say([line]));
  }

  async function interpretMessage(
    message: string,
    history: ReturnType<typeof guideTranscriptWindow>,
    project: Project,
    options: { forceBrief?: boolean; cast?: TargetPerson[]; mark?: StoryMark | null } = {},
  ): Promise<void> {
    try {
      await interpretMessageInner(message, history, project, options);
    } finally {
      // Whatever road the turn took, a person who joined the book is owed a place in the story.
      await noteStoryOwed(project).catch(() => undefined);
    }
  }

  async function interpretMessageInner(
    message: string,
    history: ReturnType<typeof guideTranscriptWindow>,
    project: Project,
    options: { forceBrief?: boolean; cast?: TargetPerson[]; mark?: StoryMark | null } = {},
  ): Promise<void> {
    const cast = options.cast ?? namedCast(briefOf(project.config)).map((m) => ({ id: m.id, name: m.name.trim() }));
    heardStory = false;
    keptWords = false;
    peopleToConfirm = null;
    turnFactEdits = [];
    // The book as it looks before this message: what the facts it writes are played from.
    useEditStage.getState().capture();
    const firstTurn = !journeyEntry(project);
    let inferredEntry: GuideEntry | null = null;
    const pendingBefore = get().agentPending;
    // Bounded here: the server's own limit is minutes, and the composer waits on this.
    const outcome = await sendGuideTurn(
      message,
      history,
      AbortSignal.timeout(TURN_TIMEOUT_MS),
      pendingBefore?.expects,
      options.mark?.text,
      describeSelectedPerson(get().chip),
    ).catch((err: unknown) => {
      if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new Error("That took too long to read, so nothing was changed. Try sending it again.");
      }
      throw err;
    });
    set({ agentPending: null });
    // Nothing heard to write: the book is not waiting for a play of this message's facts.
    if (outcome.applied.length === 0) useEditStage.getState().play([]);
    placedNow = placedLooks(project, live() ?? project);
    const agent = agentConfig();
    if (agent.enabled) {
      const locale = nextChatLocale({
        current: chatLocaleOf(project),
        detected: outcome.language,
        confidence: outcome.languageConfidence,
        message,
        rule: agent.language,
        bookLocale: project.config.contentLocale,
      });
      if (locale) await get().setChatLocale(locale);
    }
    let after = live() ?? project;
    if (options.forceBrief && outcome.applied.includes("storyText")) {
      await patchBook((book) => ({ ...book, config: { ...book.config, storyText: "" } }));
      after = live() ?? after;
    }
    if (firstTurn) {
      const entry: GuideEntry = options.forceBrief
        ? "guided"
        : outcome.route === "own" || briefOf(after.config).mode === "own"
          ? "own"
          : "guided";
      inferredEntry = entry;
      await patchBook((book) => {
        const brief = book.config.storyBrief ?? createDefaultStoryBrief(entry === "own" ? "own" : "guided");
        return withPinnedChatLocale(
          {
            ...book,
            config: {
              ...book.config,
              storyBrief: { ...brief, mode: entry === "own" ? "own" : "guided" },
              styleReady: book.config.styleReady ?? false,
            },
          },
          { entry },
        );
      });
      after = live() ?? after;
    }
    // What the reader told about the story is kept in their own words too, before
    // the first draft: a fact the interpreter filed nowhere still reaches the writer.
    if (
      journeyEntry(after) === "guided" &&
      !after.config.storyText.trim() &&
      !authoringOf(after).lockedAt &&
      withSourceText(briefOf(after.config), message) !== briefOf(after.config)
    ) {
      await patchBook((book) => {
        if (!book.config.storyBrief) return book;
        const kept: Project = {
          ...book,
          config: { ...book.config, storyBrief: withSourceText(book.config.storyBrief, message) },
        };
        // A draft already being written has not heard these words, and they are in no signature:
        // marking the run as written from other facts has the existing check start it again.
        const run = authoringOf(kept).storyRun;
        return run?.status === "running" && !run.translating
          ? withAuthoring(kept, { storyRun: { ...run, signature: `${run.signature}+words` } })
          : kept;
      });
      heardStory = isStoryTelling(message) && !outcome.failure;
      keptWords = true;
      after = live() ?? after;
    }
    // "shiloh, 2" is one child aged 2. The interpreter often reads the number as
    // a second, unnamed child and then asks for them. A message that is only a
    // list is written here, and any skill call from that misreading is dropped.
    const listed =
      namedCast(briefOf(after.config)).length === 0 && !after.config.storyText.trim() && !authoringOf(after).lockedAt
        ? statedCast(message)
        : null;
    // The whole message was a list of people and it was written: understood in full,
    // whatever became of the interpreter's own reading.
    let listWritten = false;
    if (listed) {
      const beforeFacts = Object.keys(outcome.before).length > 0 ? outcome.before : captureGuideFacts(after);
      let wrote = false;
      await patchBook((book) => {
        const result = applyGuidePatch(
          book,
          {
            heroes: listed.map((person) => ({
              name: person.name,
              ...(person.age !== undefined ? { age: person.age } : {}),
              ...(person.ageMonths !== undefined ? { ageMonths: person.ageMonths } : {}),
            })),
          },
          patchContext(),
        );
        wrote = result.applied.includes("heroes");
        return wrote ? result.project : book;
      });
      if (wrote) {
        listWritten = true;
        if (!outcome.applied.includes("heroes")) outcome.applied = [...outcome.applied, "heroes"];
        if (
          listed.some((person) => person.age !== undefined || person.ageMonths !== undefined) &&
          !outcome.applied.includes("heroAges")
        ) {
          outcome.applied = [...outcome.applied, "heroAges"];
        }
        if (Object.keys(outcome.before).length === 0) outcome.before = beforeFacts;
        outcome.commands = [];
        outcome.overflowCommands = [];
        after = live() ?? after;
      }
    }
    // Nobody is in the book, yet the reader clearly named people. Never answer that with a blank
    // "who?": a plain yes to what was offered saves them, and otherwise the guide offers what it heard.
    if (
      journeyEntry(after) === "guided" &&
      !after.config.storyText.trim() &&
      !authoringOf(after).lockedAt &&
      namedCast(briefOf(after.config)).length === 0 &&
      !outcome.applied.includes("heroes")
    ) {
      const offered = pendingBefore?.people;
      if (offered?.length && AGREES.test(message)) {
        let wrote = false;
        await patchBook((book) => {
          const result = applyGuidePatch(book, { heroes: offered.map((name) => ({ name })) }, patchContext());
          wrote = result.applied.includes("heroes");
          return wrote ? result.project : book;
        });
        if (wrote) {
          outcome.applied = [...outcome.applied, "heroes"];
          outcome.rejected = outcome.rejected.filter((item) => item.key !== "heroes");
          after = live() ?? after;
        }
      } else if (wordCount(message) >= 4 && outcome.intent !== "question") {
        const heard = likelyPeople(message, { reply: outcome.reply });
        if (heard.length > 0) peopleToConfirm = heard;
      }
    }
    // Everyone the parent named belongs in the book, in whatever words they said it.
    const addedPeople = await addNamedPeople(message, outcome, live() ?? after, project);
    if (addedPeople) after = live() ?? after;
    const answered = factsOf([...outcome.applied, ...outcome.unchanged]);
    const openOptional = openAskedFacts(after);
    const skipped = outcome.skip.map((id) => SKIP_FACT[id]).filter((f): f is GuideFactId => Boolean(f));
    // The parent said what the story is about and none of it could be kept. The
    // draft is written from the saved book alone, so going on would write a story
    // that ignores what they just said, and say nothing about it.
    const ideaLost =
      outcome.rejected.some((item) => item.key === "storyIdea") &&
      !outcome.applied.includes("storyIdea") &&
      !outcome.unchanged.includes("storyIdea");
    if (ideaLost) {
      outcome.commands = outcome.commands.filter((call) => call.id !== "draftStory");
      outcome.overflowCommands = outcome.overflowCommands.filter((call) => call.id !== "draftStory");
    }
    await patchBook((b) => {
      const marked = withFactMarks(withFactMarks(b, "answeredFacts", [...answered, ...openOptional]), "skippedFacts", skipped);
      // Any reply answers the story question just asked, even "no idea": the next one follows.
      // Except one that could not be kept: that question stays open.
      return authoringOf(marked).briefOpen && !ideaLost ? withAuthoring(marked, { briefOpen: undefined }) : marked;
    });
    // A plain "yes" to the reading-age question keeps the suggestion, even when
    // the interpreter wrote nothing for it.
    const ageAsked = audienceQuestion(project, policies(), { audience: audienceConfig() });
    if (ageAsked && !answered.includes("readingAge") && outcome.applied.length === 0 && AGREES.test(message)) {
      await patchBook((b) =>
        withFactMarks(withChosenAudience(b, suggestedAudience(b, audienceConfig())), "answeredFacts", ["readingAge"]),
      );
    }

    if (outcome.applied.length > 0) {
      set((state) => {
        const messages = [...state.session.messages];
        const index = messages.findLastIndex((m) => m.role === "reader");
        if (index >= 0) messages[index] = { ...messages[index]!, before: outcome.before };
        return { session: { ...state.session, messages } };
      });
      // The facts it wrote are shown on the book like any other change, before the skills run.
      const facts = outcome.applied.filter((slot): slot is GuideSlotId => (GUIDE_SLOT_IDS as readonly string[]).includes(slot));
      turnFactEdits = factEvents(facts, project, live() ?? after, `${Date.now()}`);
      useEditStage.getState().play(turnFactEdits);
    } else useEditStage.getState().play([]);

    // The reader told the story and no idea was filed from it: not a refusal, but
    // the turn log should show it, because the draft then leans on the kept words alone.
    const unfiledIdea =
      isStoryTelling(message) &&
      !after.config.storyText.trim() &&
      !outcome.applied.includes("storyIdea") &&
      !outcome.unchanged.includes("storyIdea");
    const unfiledPeople = peopleToConfirm !== null;
    const report = (applied: string[]) => {
      if (!outcome.turnId) return;
      reportGuideTurnOutcomeRemote({
        turnId: outcome.turnId,
        applied,
        unchanged: outcome.unchanged,
        rejected: [
          ...outcome.rejected.map((r) => ({ key: r.key, reason: r.reason })),
          ...(unfiledIdea ? [{ key: "storyIdea", reason: "told the story; no idea was filed from it" }] : []),
          ...(unfiledPeople ? [{ key: "heroes", reason: "named people; none were filed, so the guide asked to confirm" }] : []),
        ],
        admittedFailure: landedNothing(outcome.intent, addedPeople ? [...applied, "people"] : applied, outcome.unchanged),
      });
    };

    // An age stated plainly is never lost, whatever the reading made of the
    // rest of the message: the one fact a picture cannot recover from.
    if (agent.enabled) {
      const chip = get().chip;
      const backstop = statedAgeCalls(
        message,
        live() ?? after,
        chip?.kind === "person" ? { castId: chip.castId, name: chip.name } : null,
        [...outcome.commands, ...outcome.overflowCommands],
      );
      if (backstop.length > 0) outcome.commands = [...backstop, ...outcome.commands];
    }

    // Skills the reader asked for. The facts above are already saved; the
    // skills run after them, so "add Brian, he's 6" finds Brian's age written.
    if (agent.enabled && (outcome.commands.length > 0 || outcome.overflowCommands.length > 0)) {
      const receipt = withEdits(receiptFor(live() ?? after, outcome.applied), turnFactEdits, lastReaderId());
      await runAgentCalls(outcome.commands, outcome.overflowCommands, receipt, pendingBefore, options.mark ?? null, project, message);
      set({ sending: false });
      report([...outcome.applied, ...outcome.commands.map((call) => `skill:${call.id}`)]);
      return;
    }
    if (outcome.intent === "skip" && pendingBefore?.person && (await skipPersonAsk(pendingBefore))) {
      await speak([{ key: "skipped", priority: "result" }]);
      set({ sending: false });
      report(outcome.applied);
      return;
    }
    if (agent.enabled && agent.answers.enabled && outcome.intent === "question" && outcome.applied.length === 0) {
      await answerQuestion(message);
      await afterTurn(null);
      set({ sending: false });
      report(["answer"]);
      return;
    }

    const drawn = cast.filter((m) => currentPortrait(after, m.id));
    // A selected picture is the target of a change no skill took ("make the sky
    // darker"); chatter ("thanks") never redraws it.
    const selected = get().chip;
    // A change to a selected person that no skill took is never drawn from the
    // raw sentence: it could be an age, a role or a question the picture can't
    // answer, and a paid redraw (with the sentence kept on the person for good)
    // is the wrong way to find out. Ask instead; nothing is spent or written.
    if (
      agent.enabled &&
      selected?.kind === "person" &&
      outcome.intent === "revise" &&
      outcome.applied.length === 0 &&
      outcome.unchanged.length === 0
    ) {
      await speak([{ key: "askWhatChange", priority: "question" }]);
      set({ sending: false });
      report(outcome.applied);
      return;
    }
    if (
      outcome.applied.length === 0 &&
      // A message nobody could read is not a request to redraw anything.
      !outcome.failure &&
      (selected
        ? outcome.intent === "revise" ||
          // A selected page and a sentence about how the people on it relate is a picture change, whatever the interpreter called it.
          (selected.kind !== "person" && changesTheScene(message, after.anchors))
        : outcome.intent === "revise" || outcome.intent === "other") &&
      ["target", "targets"].includes(resolveGuideTarget({ sentence: message, chip: selected, cast: drawn }).kind)
    ) {
      await routePictureChange(message, after, drawn);
      set({ sending: false });
      // Closed like every other branch: a picture change is the turn most likely
      // to be read as "it didn't do anything", so it is the one to record.
      report(["pictureChange"]);
      return;
    }

    if (
      outcome.applied.length === 0 &&
      outcome.intent === "revise" &&
      after.config.storyText.trim().length >= 20 &&
      !authoringOf(after).lockedAt &&
      // A draft about to replace this text would leave the change made on the old one.
      authoringOf(after).storyRun?.status !== "running"
    ) {
      try {
        await startStoryRevision(after, message);
        get().say([{ key: "storyRevising", priority: "result" }], { unprompted: true });
      } catch (err) {
        if (!(err instanceof StoryRevisionOpenError)) throw err;
        get().say([{ key: "revisionStillOpen", priority: "answer" }], { unprompted: true });
      }
      set({ sending: false, view: "story" });
      if (outcome.turnId) {
        reportGuideTurnOutcomeRemote({
          turnId: outcome.turnId,
          applied: ["storyRevision"],
          unchanged: outcome.unchanged,
          rejected: outcome.rejected.map((item) => ({
            key: item.key,
            reason: item.reason,
          })),
          admittedFailure: false,
        });
      }
      return;
    }

    // Facts the message wrote can make a picture necessary (a new age, a style
    // typed as a fact): draw it when that is cheap, and say so.
    const settled = agent.enabled && outcome.applied.length > 0
      ? await settlePictures(project, outcome.applied.includes("artStyle"))
      : null;
    const receipt = withEdits(receiptFor(live() ?? after, outcome.applied), turnFactEdits, lastReaderId());
    // A new detail, or a new reading age (the words were pitched at the old one), after the story exists.
    const rewriteWorthy = outcome.applied.includes("storyIdea") || outcome.applied.includes("audience");
    if (agent.enabled && rewriteWorthy && (await offerRewrite(receipt))) {
      if (settled) get().say([settled]);
      set({ sending: false });
      report(outcome.applied);
      return;
    }
    const needsAnswer =
      Boolean(outcome.confirm) ||
      (firstTurn && inferredEntry === "own") ||
      outcome.intent === "question" ||
      outcome.intent === "other" ||
      (outcome.applied.length === 0 && outcome.unchanged.length === 0);
    const reply = outcome.reply.trim();
    // The model's own sentence is never shown as if it were status: one that says it has people the
    // book does not hold would sit next to a question asking who is in the story.
    const savedNames = namedCast(briefOf((live() ?? after).config)).map((member) => member.name.trim());
    const claimsUnsaved = Boolean(reply) && claimsUnsavedPeople(reply, message, savedNames);
    // A message the interpreter could not read is said so, once, in words that claim nothing was understood.
    // What the parent wrote is still safe (the kept words, and the people the safety net heard), and the
    // lines that follow ask about the rest.
    const answer: GuideLineCandidate | null = addedPeople
      ? null
      : outcome.failure && !listWritten
      ? {
          key: keptWords ? "turnUnreadKept" : readerCanShorten(outcome.failure, message) ? "turnUnreadLong" : "turnUnread",
          priority: "answer",
        }
      : outcome.confirm
      ? { key: "reply", priority: "blocking", text: outcome.confirm }
      : needsAnswer && reply && !assumesAnotherChild(reply) && !claimsUnsaved
        ? { key: "reply", priority: "answer", text: reply }
        : null;
    if (ideaLost) {
      // Ask again, and write nothing until they answer: neither the story card's
      // auto-start nor a "go" in the same message gets past this.
      set({ agentPending: { expects: "what the story is about (write it under storyIdea), or a go-ahead (draftStory)" } });
      get().say([{ key: "ideaNotKept", priority: "question" }], receipt ? { receipt } : {});
    } else {
      await afterTurn(answer ?? settled, receipt);
    }
    if (answer && settled) get().say([settled]);
    set({ sending: false });

    if (outcome.turnId) {
      reportGuideTurnOutcomeRemote({
        turnId: outcome.turnId,
        applied: outcome.applied,
        unchanged: outcome.unchanged,
        rejected: [
          ...outcome.rejected.map((r) => ({ key: r.key, reason: r.reason })),
          ...(unfiledPeople ? [{ key: "heroes", reason: "named people; none were filed, so the guide asked to confirm" }] : []),
        ],
        admittedFailure: landedNothing(outcome.intent, addedPeople ? [...outcome.applied, "people"] : outcome.applied, outcome.unchanged),
      });
    }
  }

  /**
   * New story details after the story exists: offer to rewrite it with them.
   * Replacing a story always asks first, so this only ever shows the card.
   */
  async function offerRewrite(receipt: GuideReceipt | undefined): Promise<boolean> {
    const project = live();
    if (!project?.config.storyText.trim() || authoringOf(project).lockedAt || journeyEntry(project) !== "guided") return false;
    const call: CommandCall = { id: "draftStory", args: {}, evidence: "", confidence: 1, source: "tap" };
    const turn = await executeAgentCalls([call], { later: speakLater });
    if (turn.well?.kind !== "agentConfirm") return false;
    await finishAgentTurn({ ...turn, beats: [beat("briefRewriteOffer", undefined, { priority: "confirm" })] }, receipt);
    return true;
  }

  /** Say beats as one message, phrased in the persona when the composer is on. */
  async function speak(beats: readonly Beat[], receipt?: GuideReceipt, well?: string): Promise<void> {
    const project = live();
    if (!project) return;
    const utterance = utteranceFor(beats);
    const parts = [
      ...(receipt?.parts ?? []),
      ...(utterance?.receipt ?? []).map((value) => ({ value })),
    ].slice(0, 8);
    const fullReceipt =
      parts.length > 0 || receipt?.edits?.length
        ? { parts, ...(receipt?.edits?.length ? { edits: receipt.edits } : {}), ...(receipt?.from ? { from: receipt.from } : {}) }
        : undefined;
    if (!utterance) {
      if (fullReceipt) get().say([], { receipt: fullReceipt });
      return;
    }
    const locale = chatLocaleOf(project);
    const transcript = guideTranscriptWindow(get().session, 6)
      .map((turn) => `${turn.role === "reader" ? "Reader" : "Guide"}: ${turn.text}`)
      .join("\n");
    const { text, composed } = await composeUtterance(utterance, { projectId: project.id, locale, transcript });
    const introduces = well ?? wellForKeys(utterance.keys);
    const fit = beats.find((b) => b.fit && utterance.keys.includes(b.key))?.fit;
    const message = guideMessage("guide", text, {
      keys: utterance.keys,
      ...(fullReceipt ? { receipt: fullReceipt } : {}),
      ...(fit ? { fit } : {}),
      ...(introduces ? { well: introduces } : {}),
    });
    appendHeld(message, !composed && needsGuideSpeech(locale));
    if (!composed) localize(message.id, utterance.meaning, utterance.names);
  }

  /** A result that arrives after its turn (a story check) follows whatever turn is running now. */
  function speakLater(beats: Beat[]): void {
    whenFloorFree(() => void withFloor(() => speak(beats)));
  }

  /** Only the last few reader messages keep an undo snapshot. */
  function trimRestores(): void {
    set((state) => {
      const messages = [...state.session.messages];
      let kept = 0;
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (!messages[i]!.restore) continue;
        kept += 1;
        if (kept > RESTORES_KEPT) messages[i] = { ...messages[i]!, restore: undefined };
      }
      return { session: { ...state.session, messages } };
    });
    persist();
  }

  function dropRestore(messageId: string): void {
    set((state) => ({
      session: {
        ...state.session,
        messages: state.session.messages.map((m) => (m.id === messageId ? { ...m, restore: undefined } : m)),
      },
    }));
    persist();
  }

  /** Keep the undo snapshot on the reader's message. */
  function attachRestore(restore: string): void {
    if (restore.length > GUIDE_RESTORE_MAX_CHARS) return;
    set((state) => {
      const messages = [...state.session.messages];
      const index = messages.findLastIndex((m) => m.role === "reader");
      if (index < 0) return state;
      const existing = messages[index]!.restore;
      // Two skill turns on one message (a confirmation after the ask) keep the first snapshot.
      messages[index] = { ...messages[index]!, restore: existing ?? restore };
      return { session: { ...state.session, messages } };
    });
    trimRestores();
  }

  async function runAgentCalls(
    calls: readonly CommandCall[],
    overflow: readonly CommandCall[],
    receipt: GuideReceipt | undefined,
    pendingBefore: AgentPending | null = null,
    mark: StoryMark | null = null,
    since: Project | null = null,
    said?: string,
  ): Promise<void> {
    const turn = await executeAgentCalls(calls, {
      ...(said ? { said } : {}),
      ...(receipt?.parts.length ? { factsWritten: true } : {}),
      overflow,
      later: speakLater,
      mark,
      chip: get().chip,
      looking: get().looking,
      ...(since ? { since } : {}),
    });
    await finishAgentTurn(turn, receipt, pendingBefore);
  }

  /** Take back the undo of the newest reader message: work it started was paid for. */
  function dropUndo(): void {
    const last = get().session.messages.findLast((m) => m.role === "reader");
    if (!last || (!last.restore && !last.before)) return;
    set((state) => ({
      session: {
        ...state.session,
        messages: state.session.messages.map((m) => (m.id === last.id ? { ...m, restore: undefined, before: undefined } : m)),
      },
    }));
    persist();
  }

  /**
   * Draw what the message just said makes necessary, when it is cheap and
   * affordable (`autoStartAfterTurn`), and give the line that says so. Null
   * when nothing started; the book's own button covers those pictures then.
   */
  async function settlePictures(
    before: Project | null,
    chose: boolean,
    skip: readonly string[] = [],
  ): Promise<Beat | null> {
    if (!before || !agentConfig().enabled) return null;
    // Nothing drawn and no choice made: there is nothing this message could have made necessary.
    if (!chose && Object.keys(authoringOf(before).portraits ?? {}).length === 0) return null;
    const { autoStartAfterTurn } = await import("./typedPictures");
    const settled = await autoStartAfterTurn({ before, chose, skip });
    if (!settled) return null;
    // Work already paid for can't be taken back by putting the book back.
    dropUndo();
    return { key: settled.line, priority: "result", vars: { names: settled.names }, mustSay: settled.names };
  }

  async function finishAgentTurn(
    turn: AgentTurn,
    receipt: GuideReceipt | undefined,
    pendingBefore: AgentPending | null = null,
  ): Promise<void> {
    if (turn.restore) attachRestore(turn.restore);
    if (turn.changeId) attachChange(turn.changeId);
    // The reply carries every change the turn made, facts and skills, as one receipt.
    receipt = withEdits(receipt, [...(receipt?.edits ?? []), ...turn.edits], lastReaderId());
    const beats = [...turn.beats];
    let conflicted = false;
    if (turn.undo) {
      const undone = await undoLastSkillTurn();
      conflicted = undone === "conflict";
      if (!conflicted) beats.push({ key: undone === "done" ? "undone" : "nothingToUndo", priority: "result" });
    }
    if (turn.redo) {
      const redone = await redoLast();
      beats.push({ key: redone ? "redone" : "nothingToRedo", priority: "result" });
    }
    if (turn.skip && !(await skipPersonAsk(pendingBefore))) {
      const current = live();
      const open = current ? openAskedFacts(current) : [];
      if (open[0]) await patchBook((b) => withFactMarks(b, "skippedFacts", [open[0]!]));
    }
    if (turn.goToPage) get().jumpToPage(turn.goToPage);
    if (turn.openOrder) get().requestOrder();
    if (turn.pageRedraw) {
      const project = live();
      // A page that has left the book (removed since the message was read) is never drawn: it would only fail.
      const inBook = new Set(project ? illustrationUnits(project).map((unit) => unit.id) : []);
      const redrawIds = turn.pageRedraw.unitIds.filter((id) => inBook.has(id));
      const pageTargets = project ? redrawIds.map((id) => unitTarget(project, id)) : [];
      const [target, ...otherPages] = pageTargets;
      if (!target) {
        const rest = beats.filter((b) => b.key !== "redrawReady");
        beats.length = 0;
        beats.push(...rest);
      }
      if (target) {
        // The reader selected one page and typed another: look first, then pay. Nothing starts on its own.
        const pinned = get().chip;
        const disagrees = Boolean(pinned && pinned.kind !== "person" && !redrawIds.includes(pinned.unitId));
        const key = await offerRedraw(target, turn.pageRedraw.instruction, turn.pageRedraw.mode, [], otherPages, disagrees);
        // The skill said "tap redraw when you're ready"; say what actually happened instead.
        const rest = beats.filter((b) => b.key !== "redrawReady");
        beats.length = 0;
        beats.push(...rest, redrawBeat(key, pageTargets, "result"));
        // The first page stays selected, so the right side shows which picture the change is about.
        // A page the reader already has open stays where it is (and stays Edit): only the pin follows.
        const inView = redrawIds.find((id) => get().looking.includes(id));
        if (inView) get().setChip(unitTarget(project!, inView));
        else get().jumpToPage(redrawIds[0]!);
      }
    } else if (turn.redraws.length > 0) {
      const [first, ...others] = turn.redraws as [(typeof turn.redraws)[number], ...(typeof turn.redraws)[number][]];
      const targets: GuideTarget[] = turn.redraws.map((item) => ({ kind: "person", castId: item.castId, name: item.name }));
      const key = await offerRedraw(targets[0]!, first.instruction, first.mode, others);
      // The skill said "tap redraw when you're ready"; say what actually happened instead.
      const rest = beats.filter((b) => b.key !== "redrawReady");
      beats.length = 0;
      beats.push(...rest, redrawBeat(key, targets, "result"));
      set({ chip: null });
    } else if (!turn.holdsFloor && !turn.well && !turn.undo && !turn.redo) {
      // What the message changed about somebody's look or age may make a
      // picture necessary: draw it when that is cheap, as the buttons would.
      const settled = await settlePictures(turn.startedFrom, turn.chose);
      if (settled) beats.push(settled);
    }
    // A request the book could not take yet is counted, with which skill and why, never what was typed.
    if (turn.well?.kind === "agentBlocked") {
      track("blocked", {
        requirement: turn.well.remedy.requirement,
        ...(turn.well.remedy.skill ? { skill: turn.well.remedy.skill } : {}),
      });
    }
    // The redraw is started or priced by now: the page's own card may speak for itself again.
    useRedrawHold.getState().release();
    // A page that was taken out of the book can't stay selected: the next message would be about a page that isn't there.
    const after = live();
    const selected = get().chip;
    if (after && selected && selected.kind !== "person" && !illustrationUnits(after).some((unit) => unit.id === selected.unitId)) {
      set({ chip: null });
    }
    set((state) => ({
      // The conflict card the undo opened must outlive this turn's own well reset.
      agentWell: conflicted ? state.agentWell : turn.well,
      agentPending: turn.pending,
      ...(turn.view ? { view: turn.view, chip: chipForView(state.chip, turn.view) } : {}),
    }));
    if (!conflicted) await speak(beats, receipt, turn.well ? agentWellTopic(turn.well) : undefined);
    if (turn.entry) {
      await get().chooseEntry(turn.entry);
      return;
    }
    if (!turn.holdsFloor && !turn.undo && !turn.redo) await afterTurn(null);
  }

  /** The pages a list of changes touched, as one phrase. */
  function pagesPhrase(project: Project, entries: readonly ChangeEntry[]): string {
    const ids = [...new Set(entries.flatMap((entry) => entry.pages))];
    return ids.includes("*") ? "the book" : describePages(project, ids);
  }

  /** The reader message the turn in progress answers. */
  function lastReaderId(): string | undefined {
    return get().session.messages.findLast((m) => m.role === "reader")?.id;
  }

  /** Keep the change-log entry on the reader's message, so Undo and Redo find it. */
  function attachChange(changeId: string): void {
    set((state) => {
      const messages = [...state.session.messages];
      const index = messages.findLastIndex((m) => m.role === "reader");
      if (index < 0) return state;
      // Two turns on one message (a confirmation after the ask) keep the first entry.
      messages[index] = { ...messages[index]!, changeId: messages[index]!.changeId ?? changeId };
      return { session: { ...state.session, messages } };
    });
    persist();
  }

  /** What is on screen about a turn goes when the turn is taken back. */
  function clearTurnState(): void {
    set({ agentWell: null, agentPending: null, cardDeck: EMPTY_DECK, chip: null, pendingTarget: null, redraw: null });
  }

  /** An older change was touched again since: ask whether to take the newer ones back too. */
  async function offerUndoConflict(messageId: string, project: Project, newer: readonly ChangeEntry[]): Promise<void> {
    const pages = pagesPhrase(project, newer);
    set({ agentWell: { kind: "undoConflict", messageId, pages, count: newer.length } });
    await speak([{ key: "undoConflict", priority: "confirm", vars: { what: pages } }], undefined, `undoConflict:${messageId}`);
  }

  /**
   * Take back one message's change. A change made through the book's change
   * log goes back alone (the message stays and offers Redo); one made before the
   * log existed, or one that also changed the story and the people, goes back
   * from its snapshot and rewinds the thread to that message.
   */
  async function undoMessage(
    messageId: string,
    options: { quiet?: boolean; mode?: "force" | "through" } = {},
  ): Promise<"done" | "conflict" | "missing"> {
    return rewinding(() => undoMessageNow(messageId, options));
  }

  async function undoMessageNow(
    messageId: string,
    options: { quiet?: boolean; mode?: "force" | "through" },
  ): Promise<"done" | "conflict" | "missing"> {
    const session = get().session;
    const target = session.messages.find((m) => m.id === messageId);
    if (!target) return "missing";
    const project = live();
    const legacy = Boolean(target.before || target.restore);
    let logged = false;
    if (target.changeId && project) {
      const history = useBookHistory.getState();
      const entry = history.entry(project.id, target.changeId);
      if (entry && entry.state === "applied") {
        const outcome =
          options.mode === "through"
            ? await history.undoThrough(project.id, entry.id)
            : await history.undoEntry(project.id, entry.id, { force: options.mode === "force" });
        if (outcome.status === "conflict") {
          await offerUndoConflict(messageId, project, outcome.newer);
          return "conflict";
        }
        logged = outcome.status === "done";
      }
    }
    if (legacy) {
      const { audience, artStyles, storyCraft } = useAppConfigStore.getState();
      const context = guidePatchContext({ audience, artStyles, storyCraft });
      await quietWrites(() =>
        patchBook((b) => {
          const restored = target.restore ? applyRestore(b, target.restore) : b;
          return target.before ? applyGuidePatch(restored, target.before, context).project : restored;
        }),
      );
      // Everything that was about the rewound turn goes with it: the card that
      // was on screen, the picture it was aimed at, a clarification or redraw
      // waiting on an answer. The cards are then drawn again from the book.
      set({ session: rewoundGuideSession(get().session, messageId) });
      clearTurnState();
      if (!options.quiet) get().say([{ key: "undone", priority: "result" }]);
    } else if (target.changeId) {
      clearTurnState();
      // Said only when the change log really took it back: an "undone" that changed nothing misleads.
      if (!options.quiet) get().say([{ key: logged ? "undone" : "nothingToUndo", priority: "result" }]);
      if (!logged) return "missing";
    } else {
      const index = session.messages.findIndex((m) => m.id === messageId);
      set({ session: { ...session, messages: session.messages.slice(0, Math.max(0, index)) } });
    }
    persist();
    return "done";
  }

  /** "Put it back": the change that was undone last. */
  async function redoLast(): Promise<boolean> {
    const project = live();
    if (!project) return false;
    const outcome = await rewinding(() => useBookHistory.getState().redo(project.id));
    return outcome.status === "done";
  }

  /** "Undo that": take back the newest reader turn that changed the book, before this one. */
  async function undoLastSkillTurn(): Promise<"done" | "conflict" | "none"> {
    const messages = get().session.messages;
    const last = messages.findLastIndex((m) => m.role === "reader");
    const earlier = messages.slice(0, Math.max(0, last));
    const legacy = earlier.findLast((m) => m.role === "reader" && (m.before || m.restore));
    const project = live();
    const history = useBookHistory.getState();
    const newest = project ? newestApplied(history.logs[project.id] ?? EMPTY_LOG) : undefined;
    // Whoever changed the book last, the chat or the editor, is what "undo" takes back.
    if (project && newest && (!legacy || newest.at >= legacy.at)) {
      const owner = earlier.findLast((m) => m.changeId === newest.id);
      if (owner) return (await undoMessage(owner.id, { quiet: true })) === "conflict" ? "conflict" : "done";
      const outcome = await rewinding(() => history.undo(project.id));
      return outcome.status === "done" ? "done" : "none";
    }
    if (!legacy) return "none";
    return (await undoMessage(legacy.id, { quiet: true })) === "conflict" ? "conflict" : "done";
  }

  async function answerQuestion(question: string): Promise<void> {
    const project = live();
    if (!project) return;
    const config = agentConfig();
    const locale = chatLocaleOf(project);
    const transcript = guideTranscriptWindow(get().session, 6)
      .map((turn) => `${turn.role === "reader" ? "Reader" : "Guide"}: ${turn.text}`)
      .join("\n");
    try {
      const answer = await guideAnswerRemote(project, {
        question,
        language: `${getBookLanguage(locale).endonym} (${locale})`,
        locale,
        transcript,
      });
      const problems = validateComposed(answer.text, {
        meaning: "",
        mustSay: [],
        question: false,
        style: config.style.answers,
        persona: config.persona,
        locale,
        kind: "answer",
      });
      if (answer.text.trim() && problems.length === 0) {
        append(guideMessage("guide", answer.text.trim(), { keys: [answer.grounded ? "answer" : "answerUnsure"] }));
        return;
      }
    } catch {
      // The fallback line below.
    }
    await speak([{ key: "answerFallback", priority: "answer" }]);
  }

  async function routePictureChange(message: string, project: Project, cast: TargetPerson[]): Promise<void> {
    const chip = get().chip;
    const resolution = resolveGuideTarget({ sentence: message, chip, cast });
    // "Go back to the earlier picture" is not a change to draw: it is a free
    // step through the history, so it never reaches the redraw below.
    if (asksForEarlierPicture(message)) {
      const person = resolution.kind === "target" && resolution.target.kind === "person" ? resolution.target.name : "";
      const call: CommandCall = {
        id: "restorePicture",
        args: person ? { person } : {},
        evidence: message,
        confidence: 1,
        source: "model",
      };
      await runAgentCalls([call], [], undefined);
      return;
    }
    // A page the sentence names beats the one that happens to be selected: people mean what they type.
    const named = pagesNamedIn(message, project);
    if (named.ids.length > 0) {
      const pageTargets = named.ids.slice(0, 8).map((id) => unitTarget(project, id));
      const [first, ...others] = pageTargets as [GuideTarget, ...GuideTarget[]];
      const mode: RedrawMode | undefined = asksForNewPicture(message) ? "new" : undefined;
      const pinned = chip && chip.kind !== "person" && !named.ids.includes(chip.unitId);
      const key = await offerRedraw(first, isBareRestart(message) ? "" : message, mode, [], others as NonNullable<RedrawRequest["pages"]>, Boolean(pinned));
      get().say([redrawBeat(key, pageTargets, "answer")]);
      return;
    }
    if (resolution.kind === "ask") {
      set({ pendingTarget: { instruction: message, people: resolution.people } });
      get().say([{ key: "whichName", priority: "blocking" }]);
      return;
    }
    if (resolution.kind === "none") {
      get().say([{ key: "whichName", priority: "blocking" }]);
      return;
    }
    if (resolution.kind === "targets") {
      await commitRedraw(
        project,
        resolution.people.map((person): GuideTarget => ({ kind: "person", castId: person.id, name: person.name })),
        message,
      );
      return;
    }
    await commitRedraw(project, [resolution.target], message);
  }

  /** The same change for one picture or for several people, drawn and priced together. */
  async function commitRedraw(project: Project, targets: GuideTarget[], instruction: string): Promise<void> {
    // "Start over" asks for a new picture; anything else changes the one that is there.
    const mode: RedrawMode | undefined = asksForNewPicture(instruction) ? "new" : undefined;
    // A bare "start over" describes nothing, so nothing is kept on the person.
    const change = isBareRestart(instruction) ? "" : instruction;
    const people = targets.flatMap((target) => (target.kind === "person" ? [target.castId] : []));
    if (people.length > 0 && change) {
      // The change belongs to each person's plate, so their portrait redraws
      // from it and every later picture of them follows.
      await patchBook((b) => {
        const brief = briefOf(b.config);
        const cast = (brief.cast ?? []).map((m) =>
          people.includes(m.id) ? { ...m, portraitNote: [m.portraitNote, change].filter(Boolean).join("; ").slice(0, 400) } : m,
        );
        return { ...b, config: { ...b.config, storyBrief: { ...brief, cast } } };
      });
    }
    const [first, ...rest] = targets as [GuideTarget, ...GuideTarget[]];
    const more = rest.flatMap((target) =>
      target.kind === "person"
        ? [{ castId: target.castId, name: target.name, instruction: change, ...(mode ? { mode } : {}) }]
        : [],
    );
    const key = await offerRedraw(first, change, mode, more);
    get().say([redrawBeat(key, targets, "answer")]);
    void project;
  }

  /**
   * A picture change the reader typed: start it when it is cheap and affordable
   * (`typedPictures`), otherwise leave the priced button. Returns the line that
   * says which happened.
   */
  async function offerRedraw(
    target: GuideTarget,
    instruction: string,
    mode?: RedrawMode,
    more: NonNullable<RedrawRequest["more"]> = [],
    pages: NonNullable<RedrawRequest["pages"]> = [],
    /** Show the priced button even when it is cheap: the reader's words and their selection disagree. */
    hold = false,
    /** A button that showed this price was tapped: start up to it, whatever the typed-picture cap says. */
    tappedUpTo?: number,
  ): Promise<GuideLineKey> {
    const { autoStartRedraw } = await import("./typedPictures");
    // Somebody the change names who is not on the picture yet ("one of them should be Max") is put on
    // it first, so the picture is drawn from their sheet; without it the redraw has nobody to draw them from.
    const before = live();
    const unitIds = [target, ...pages].flatMap((each) => (each.kind === "person" ? [] : [each.unitId]));
    const joining = before && instruction.trim() ? castNamedForChange(before, unitIds, instruction) : [];
    if (joining.length > 0) await patchBook((book) => withPageCast(book, unitIds, joining));
    // The spot the reader marked belongs to one picture changed in place: not to
    // a new picture, and not to a message that changed several at once.
    // What the reader dragged is on the page as shown; the redraw needs it on the picture.
    const marked = get().pictureRegion;
    const project = live();
    const region =
      marked &&
      project &&
      target.kind !== "person" &&
      target.unitId === marked.unitId &&
      mode !== "new" &&
      more.length === 0 &&
      pages.length === 0
        ? regionOnPicture(marked.rect, pictureRectOnPage(project, marked.unitId))
        : null;
    if (marked && target.kind !== "person" && target.unitId === marked.unitId) set({ pictureRegion: null });
    const request: RedrawRequest = {
      target,
      instruction,
      ...(mode ? { mode } : {}),
      ...(more.length > 0 ? { more } : {}),
      ...(pages.length > 0 ? { pages } : {}),
      ...(region ? { region } : {}),
    };
    // What was asked goes in each picture's history now, whether or not it is drawn yet.
    if (tappedUpTo === undefined) {
      const words = instruction.trim();
      const kind = mode === "new" || !words ? ("new" as const) : ("change" as const);
      await patchBook((b) => {
        let book = withChanges(b, [changeKey(target), ...pages.map(changeKey)], { kind, text: words });
        for (const person of more) {
          book = withChanges(book, [personChangeKey(person.castId)], {
            kind: person.mode === "new" || !person.instruction.trim() ? "new" : "change",
            text: person.instruction,
          });
        }
        return book;
      });
    }
    const outcome = hold
      ? ("declined" as const)
      : await autoStartRedraw(request, tappedUpTo !== undefined ? { tappedUpTo } : {}).catch((err: unknown) => {
          // Shown, not swallowed: otherwise the card says "tap redraw" and the tap fails the same way, unexplained.
          set({ error: describeError(err) });
          return "declined" as const;
        });
    if (outcome === "started") return "redrawStarting";
    set({ redraw: request });
    return outcome === "needsSparks" ? "redrawNeedSparks" : "redrawReady";
  }

  function redrawBeat(key: GuideLineKey, target: GuideTarget | GuideTarget[], priority: Beat["priority"]): Beat {
    const all = Array.isArray(target) ? target : [target];
    if (all.length > 1) {
      const names = all.map(pictureSubject);
      return { key, priority, vars: { names }, mustSay: all.flatMap((each) => (each.kind === "person" ? [each.name] : [])) };
    }
    const only = all[0]!;
    return { key, priority, vars: { names: pictureSubject(only) }, ...(only.kind === "person" ? { mustSay: [only.name] } : {}) };
  }
});

/** Reader messages that keep an undo snapshot. Older ones keep only their fact patch. */
const RESTORES_KEPT = 5;

/** A typed yes or no to an open confirmation, in the languages the chat speaks most. */
export function typedConfirmation(message: string): "yes" | "no" | null {
  const text = message.trim().toLowerCase().replace(/[.!?,\s]+$/u, "");
  if (/^(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|please do|ja|jo|jap|klar|mach|mach das|mach es|ja bitte|oui|sí|si|sim|tak|evet|da)$/u.test(text)) {
    return "yes";
  }
  if (/^(no|nope|cancel|stop|don't|dont|nein|nee|abbrechen|lieber nicht|non|não|nao|nie|hayır)$/u.test(text)) return "no";
  return null;
}

/**
 * One short line when something changed or needs attention since the reader
 * last had the book open; null when nothing did.
 */
function awaySummary(project: Project, since: number): string | null {
  const w = wording();
  const parts: string[] = [];
  const brief = briefOf(project.config);
  if (project.config.storyText.trim() && (brief.generatedAt ?? 0) > since) parts.push(guideCopy(w, "awayStory"));
  const portraits = namedCast(brief).filter((m) => (currentPortrait(project, m.id)?.createdAt ?? 0) > since);
  if (portraits.length > 0) {
    parts.push(guideCopy(w, "awayPortraits", { names: portraits.map((m) => m.name.trim()) }));
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * Quotes survive a round trip to buy Sparks or sign in (same tab), so the
 * reader comes back to the same estimate rather than a new one.
 */
function keptQuote(projectId: string, key: string): GenerationQuote | null {
  try {
    const raw = window.sessionStorage.getItem(`guide:quote:${projectId}:${key}`);
    if (!raw) return null;
    const quote = JSON.parse(raw) as GenerationQuote;
    return quote.projectId === projectId && quote.expiresAt > Date.now() + 60_000 ? quote : null;
  } catch {
    return null;
  }
}

function keepQuote(projectId: string, key: string, quote: GenerationQuote | null): void {
  try {
    const id = `guide:quote:${projectId}:${key}`;
    if (quote) window.sessionStorage.setItem(id, JSON.stringify(quote));
    else window.sessionStorage.removeItem(id);
  } catch {
    // Storage blocked: a fresh estimate is fetched instead.
  }
}

/**
 * The quote now held for checkout keeps its price longer; the kept copy has to
 * say so, or the return would fetch (and show) a fresh price instead.
 */
export function holdKeptQuote(key: string, quote: GenerationQuote, expiresAt: number): void {
  keepQuote(quote.projectId, key, { ...quote, expiresAt });
}

const RESUME_DRAW_KEY = "guide:resumeDraw";
const RESUME_DRAW_MS = 2 * 60 * 60_000;

/** A paid return from checkout: start the action this quote named once affordable. */
export function rememberResumeDraw(quoteId: string): void {
  try {
    window.sessionStorage.setItem(RESUME_DRAW_KEY, JSON.stringify({ quoteId, at: Date.now() }));
  } catch {
    // Storage blocked: the reader taps the button themselves.
  }
}

/**
 * How long after a paid return the well waits for the Sparks before offering the
 * pack again. The credit comes by the payment webhook, usually in seconds.
 */
export const SPARKS_ARRIVING_MS = 3 * 60_000;

/**
 * When the Sparks bought for this quote were paid for, while they may still be on
 * their way (not consumed). Read only: the button shows "arriving" instead of
 * offering the same pack again, which invited a second purchase.
 */
export function sparksPaidAt(quoteId: string): number | null {
  try {
    const raw = window.sessionStorage.getItem(RESUME_DRAW_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as { quoteId?: string; at?: number };
    if (entry.quoteId !== quoteId || typeof entry.at !== "number") return null;
    return Date.now() - entry.at < SPARKS_ARRIVING_MS ? entry.at : null;
  } catch {
    return null;
  }
}

/** Whether this quote should start by itself now; consumed when it says yes. */
export function takeResumeDraw(quoteId: string): boolean {
  try {
    const raw = window.sessionStorage.getItem(RESUME_DRAW_KEY);
    if (!raw) return false;
    const entry = JSON.parse(raw) as { quoteId?: string; at?: number };
    if (typeof entry.at !== "number" || Date.now() - entry.at > RESUME_DRAW_MS) {
      window.sessionStorage.removeItem(RESUME_DRAW_KEY);
      return false;
    }
    if (entry.quoteId !== quoteId) return false;
    window.sessionStorage.removeItem(RESUME_DRAW_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Quote key for a set of units: the button and its stored quote share it. */
/** What a tap's run may report: it started paid work, and what the guide adds about it. */
export interface TapOutcome {
  spent?: boolean;
  reply?: GuideLineCandidate[];
}

function tapOutcomeOf(value: unknown): TapOutcome {
  if (!value || typeof value !== "object") return {};
  const { spent, reply } = value as TapOutcome;
  return { spent: spent === true, reply: Array.isArray(reply) ? reply : undefined };
}

export function quoteKey(purpose: string, units: readonly GenerationQuoteUnit[], extra = ""): string {
  const ids = units.map((unit) => (unit.refs === undefined ? unit.id : `${unit.id}~${unit.refs}`));
  return `${purpose}:${ids.join(",")}${extra ? `:${extra}` : ""}`;
}

/** The line text for a message in the chat language, once phrased. */
export function messageText(message: GuideMessage, locale: string): string {
  return message.localized?.locale === locale ? message.localized.text : message.text;
}

export type { GuideLineKey, GuideCopyVars };

/** Whether a new guide line repeats the last one: the same line keys and the same words. */
function sameLine(lastKeys: readonly string[], keys: readonly string[], lastText: string, text: string): boolean {
  return keys.length > 0 && keys.every((key) => lastKeys.includes(key)) && lastText === text;
}
