/**
 * The Chat's skill adapter: the one place a plan touches the book or the network.
 *
 * `core/guide/agent/plan.ts` decides what a message does; this carries it out.
 * Writes re-run each skill against the book as it is at write time (the same
 * rule as the fact patch in `guideTurn.ts`), so a render landing mid-turn is
 * never rolled back. Effects run after the writes are saved, in order. What the
 * book looked like before is captured for undo, and the reader sees one message
 * phrased in the persona (`composeUtterance`) with the configured wording as the
 * fallback whenever the composer is off, slow or breaks a rule.
 */
"use client";

import { bookLanguagesOf, languageName } from "../core/book/bookLanguages";
import { resolveAudienceProfile } from "../core/config/audience";
import { dimensionDef } from "../core/config/audienceCatalog";
import { storyTextHash } from "../core/story/revision";
import { selectionForMark, type StoryMark } from "../core/story/storyMark";
import type { StoryFitCard } from "../core/guide/session";
import { resolveArtStyles } from "../core/config/artStyles";
import { BOOK_LANGUAGES, getBookLanguage, isBookLanguageId } from "../core/config/bookLanguages";
import { briefOf, storyBriefSignature } from "../core/story/brief";
import { canTranslateStory, withTranslatedStory } from "../core/guide/storyLanguage";
import {
  hasCurrentVersion,
  languageOf,
  withLanguageRemembered,
  withTranslationKept,
  withVersionRestored,
} from "../core/guide/storyVersions";
import type { GuideAgentConfig } from "../core/config/guideAgent";
import { guideCopy, type GuideCopyOverrides } from "../core/guide/copy";
import { validateComposed } from "../core/guide/agent/compose";
import { addedPeople, personFollowUp } from "../core/guide/agent/followUps";
import { presentBeats, type Utterance } from "../core/guide/agent/present";
import { confirmStillValid, planTurn, type PendingConfirm, type Plan } from "../core/guide/agent/plan";
import { GUIDE_COMMANDS } from "../core/guide/agent/registry";
import type { GuideCommandId } from "../core/guide/agent/ids";
import { applyRestore, snapshotForChange, snapshotForFields } from "../core/guide/agent/restore";
import { diffDesign, labelForOps } from "../core/book/changeLog";
import { useBookHistory } from "./bookHistory";
import { useRedrawHold } from "./redrawHold";
import { useEditStage } from "./editStage";
import { editEventFor, type EditEvent } from "../core/guide/edit/events";
import { bookBusyOf, busyReason } from "../core/guide/bookBusy";
import { drawLockViolations } from "../core/book/drawLock";
import { drawingNow as drawingNowState, drawLockText, guardedMutator } from "./drawLockState";
import { staleIllustrationSpreadIds } from "./ai";
import { beat, withPersonAsk } from "../core/guide/agent/commands/shared";
import { describePageNumbers, interiorUnitIds, pagesNamedIn } from "../core/book/pageRefs";
import type {
  AskOption,
  Beat,
  CommandArgs,
  CommandCall,
  CommandContext,
  CommandEffect,
  Remedy,
} from "../core/guide/agent/types";
import type { BookViewId } from "../core/guide/journey";
import type { GuideTarget } from "../core/guide/target";
import type { RedrawMode } from "../core/guide/redrawMode";
import { castOf } from "../core/guide/agent/resolve";
import { PICTURE_CHOICE_COMMANDS } from "../core/guide/pictureSettling";
import type { GuideEntry, Project } from "../core/types";
import { authoringOf, withAuthoring } from "../core/guide/projectState";
import { deleteLikenessPhoto } from "../platform/likeness";
import {
  guideComposeRemote,
  InsufficientSparksError,
  storyFitRemote,
  storyTranslateRemote,
  bookReviseLanguageRemote,
} from "../platform/aiClient";
import { withLineTexts } from "../core/book/languageEdits";
import {
  queueStoryChangeAfterDraft,
  startStoryRevision,
  StoryRevisionOpenError,
  storyReviewWaiting,
} from "../platform/storyRevisions";
import { confirmCoverWords, setAuthor, setSubtitle, setTitle, stepPicture, updateCastMember } from "../ui/guide/bookActions";
import { fontsForBookLanguage, fontsForBookLanguages } from "../ui/typography/fonts";
import { useAppConfigStore } from "./appConfigStore";
import { useAuthStore } from "./authStore";
import { useJobsStore } from "./jobsStore";
import { quietWrites, useProjectsStore } from "./projectsStore";

/** What the composer well shows because the reader asked for it. */
export type AgentWell =
  | { kind: "agentConfirm"; confirm: PendingConfirm }
  | { kind: "agentAsk"; call: CommandCall; arg: string; options: AskOption[] }
  | { kind: "agentBlocked"; remedy: Remedy }
  | { kind: "sparksOffer" }
  | { kind: "agentSignIn" }
  | { kind: "agentPortraits"; castIds: string[]; names: string[] }
  | { kind: "agentDrawBook" }
  /** An older change can't be taken back alone: something newer touched the same place. */
  | { kind: "undoConflict"; messageId: string; pages: string; count: number };

/** A question the guide asked, so the next short reply ("5", "skip") finds its skill. */
export interface AgentPending {
  /** For the interpreter: "setPersonAge for Christopher". */
  expects: string;
  person?: { id: string; fields: string[] };
  /** People the guide offered as the book's cast ("Is the book about Aren and Amira?"); a plain yes saves them. */
  people?: string[];
}

export interface AgentTurn {
  beats: Beat[];
  well: AgentWell | null;
  view: BookViewId | null;
  /** JSON of the top-level book fields before this turn's writes; null when none of them changed. */
  restore: string | null;
  /** The change-log entry for this turn's page-design changes (`state/bookHistory.ts`); null when it changed none. */
  changeId: string | null;
  pending: AgentPending | null;
  /** People whose portrait is to be redrawn, in the order asked: one batch. */
  redraws: { castId: string; name: string; instruction: string; mode?: RedrawMode }[];
  /** A page or cover picture the reader asked to change: offered as a redraw with its price. */
  pageRedraw: { unitIds: string[]; instruction: string; mode?: RedrawMode } | null;
  /** A page to bring into view on the right. */
  goToPage: string | null;
  /** The reader asked to order a book that is ready: open the order screen. */
  openOrder: boolean;
  entry: GuideEntry | null;
  undo: boolean;
  redo: boolean;
  skip: boolean;
  /** The turn asked, confirmed or blocked: the journey's own next question waits. */
  holdsFloor: boolean;
  wrote: boolean;
  /** The book as the message found it, for starting the pictures the message made necessary. */
  startedFrom: Project | null;
  /** The turn chose a look or a style, which is what lets portraits be drawn. */
  chose: boolean;
  /** What the turn's skills changed on the book, as the studio plays it (core/guide/edit/events.ts). */
  edits: EditEvent[];
}

function live(): Project | null {
  return useProjectsStore.getState().current();
}

export function agentConfig(): GuideAgentConfig {
  return useAppConfigStore.getState().guide.agent;
}

function wording(): GuideCopyOverrides {
  return useAppConfigStore.getState().guide.wording;
}

export function agentContext(): CommandContext {
  const { artStyles, bookLanguages } = useAppConfigStore.getState();
  const book = live();
  // Only fonts that print every one of the book's languages are offered.
  const fonts = (book ? fontsForBookLanguages(bookLanguagesOf(book.config), bookLanguages) : fontsForBookLanguage(undefined, bookLanguages)).map((font) => ({
    id: font.family,
    label: font.label,
    category: font.category,
  }));
  const active = useJobsStore.getState().activeUnitIds;
  const open = live();
  const portraitsRunning = open ? castOf(open).some((m) => active.has(m.id)) : false;
  return {
    now: Date.now(),
    palette: agentConfig().palette,
    limits: {
      pictureBatch: agentConfig().turn.pictureBatchMax,
      extrasPages: agentConfig().turn.extrasPagesMax,
      refreshBatch: agentConfig().turn.refreshBatchMax,
    },
    fonts,
    ...(portraitsRunning ? { portraitsRunning } : {}),
    ...(open && storyReviewWaiting(open.id) ? { storyReviewWaiting: true } : {}),
    guest: useAuthStore.getState().accessLevel === "guest",
    styles: resolveArtStyles(artStyles).map((style) => ({
      id: style.id,
      label: style.label,
      ...(style.generationReference
        ? { generationReference: style.generationReference }
        : {}),
    })),
    languages: BOOK_LANGUAGES.flatMap((language) => [
      { id: language.id, label: language.englishName },
      { id: language.id, label: language.endonym },
    ]),
  };
}

/** "This page": the page or cover the reader selected, else what is open in front of them. */
function pagesMeant(chip?: GuideTarget | null, looking?: readonly string[]): readonly string[] | undefined {
  if (chip && chip.kind !== "person") return [chip.unitId];
  return looking && looking.length > 0 ? looking : undefined;
}

/** What undo puts back for a turn that took the book from `before` to `after`, as JSON. */
export function snapshot(before: Project, after: Project = before): string {
  return snapshotForChange(before, after);
}

/** The well id a skill's well shows under (`GuideMessage.well`); paid steps share the journey's own. */
export function agentWellTopic(well: AgentWell): string {
  switch (well.kind) {
    case "agentConfirm":
      return `confirm:${well.confirm.hash}`;
    case "agentAsk":
      return `ask:${well.call.id}:${well.arg}`;
    case "agentBlocked":
      return `blocked:${well.remedy.requirement}`;
    case "agentPortraits":
      return "portraits";
    case "agentDrawBook":
      return "drawBook";
    case "agentSignIn":
      return "account";
    case "sparksOffer":
      return "sparksOffer";
    case "undoConflict":
      return `undoConflict:${well.messageId}`;
  }
}

export { applyRestore };

function writeCalls(plan: Plan): CommandCall[] {
  return plan.steps.filter((step) => step.result.kind === "write").map((step) => step.call);
}

const FIT_HEADLINE: Record<StoryFitCard["verdict"], string> = {
  good: "It reads well for that age.",
  minor: "It fits that age, with a thought or two.",
  mismatch: "It reads a little differently for that age.",
};

/** The story check's answer as the thread's card: trusted structure, the checker's own words. */
function fitCardFor(project: Project, fit: Awaited<ReturnType<typeof storyFitRemote>>): StoryFitCard {
  const { audience, ageWriting, storyCraft } = useAppConfigStore.getState();
  const profile = resolveAudienceProfile(project.config.ageRangeId, { audience, ageWriting, storyCraft });
  const notes = (fit.notes ?? []).map((note) => note.trim()).filter(Boolean).slice(0, 3);
  const headline = fit.headline?.trim() || notes[0] || FIT_HEADLINE[fit.verdict];
  return {
    verdict: fit.verdict,
    headline: headline.slice(0, 400),
    notes: fit.headline?.trim() ? notes : notes.slice(1),
    dimensions: (fit.dimensions ?? [])
      .filter((d) => d.fit !== "typical")
      .map((d) => ({ label: dimensionDef(d.id)?.label ?? d.id, fit: d.fit === "lighter" ? ("lighter" as const) : ("richer" as const) })),
    band: profile.label,
    textHash: storyTextHash(project.config.storyText),
  };
}

const TRANSLATE_TIMEOUT_MS = 180_000;

/**
 * Carry the written story into another language: the same people, plot and tone, in new
 * words. While it runs the story is marked as being written, so it can't be edited under
 * the translation; if anything goes wrong the story is exactly as it was.
 */
async function translateStoryInto(locale: string, turn: AgentTurn): Promise<void> {
  const before = live();
  const name = isBookLanguageId(locale) ? getBookLanguage(locale).endonym : locale;
  const fail = (sparks = false): void => {
    turn.beats = turn.beats.filter((b) => b.key !== "languageTranslating");
    if (sparks) {
      turn.beats.push(beat("sparksOffer", undefined, { priority: "result" }));
      turn.well = { kind: "sparksOffer" };
      return;
    }
    turn.beats.push(beat("languageTranslateFailed", { language: name }, { priority: "result" }));
  };
  if (!before || !isBookLanguageId(locale) || !canTranslateStory(before)) {
    fail();
    return;
  }
  // A language the book was already written in, from the same story, is a lookup: instant, free,
  // and the same words as before. Only a language that was never written, or whose story has since
  // changed, is translated.
  if (hasCurrentVersion(before, locale)) {
    const landed: { project: Project | null } = { project: null };
    await useProjectsStore.getState().patchCurrent((p) => {
      if (p.id !== before.id || p.config.storyText !== before.config.storyText || !canTranslateStory(p)) return p;
      landed.project = withVersionRestored(p, locale);
      return landed.project ?? p;
    });
    if (landed.project) {
      turn.restore ??= snapshotForChange(before, landed.project);
      turn.beats = turn.beats.filter((b) => b.key !== "languageTranslating");
      turn.beats.push(beat("languageRestored", { language: name }, { priority: "result", receipt: `Language: ${name}` }));
      return;
    }
    // The book moved under it: nothing is written, and it is translated as usual.
  }
  const brief = briefOf(before.config);
  const prior = authoringOf(before).storyRun;
  const startedAt = Date.now();
  const signature = storyBriefSignature(brief, before.config.ageRangeId, before.config.readingModeId, before.config.contentLocale);
  await useProjectsStore.getState().patchCurrent((p) => withAuthoring(p, { storyRun: { signature, startedAt, status: "running", translating: true, targetLocale: locale } }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS);
  try {
    const translated = await storyTranslateRemote(before, before.config.contentLocale, locale, controller.signal);
    if (!translated.story.trim()) throw new Error("The translation was empty.");
    const landed: { project: Project | null } = { project: null };
    await useProjectsStore.getState().patchCurrent((p) => {
      // Only into the book and the words that were sent: anything else changed meanwhile, so nothing is written.
      if (p.id !== before.id || p.config.storyText !== before.config.storyText || authoringOf(p).storyRun?.startedAt !== startedAt) return p;
      // The words it had are kept for their language, and the new ones for theirs, as one story.
      const remembered = withLanguageRemembered(p);
      const next = withTranslationKept(remembered, withTranslatedStory(remembered, translated, locale), translated, languageOf(p));
      landed.project = withAuthoring(next, {
        storyRun: {
          signature: storyBriefSignature(briefOf(next.config), next.config.ageRangeId, next.config.readingModeId, locale),
          startedAt,
          status: "done",
        },
      });
      return landed.project;
    });
    if (!landed.project) throw new Error("The story changed while it was being translated.");
    // Undo puts the old words, title and cover words back whole.
    turn.restore ??= snapshotForChange(before, landed.project);
    turn.beats = turn.beats.filter((b) => b.key !== "languageTranslating");
    turn.beats.push(beat("languageTranslated", { language: name }, { priority: "result", receipt: `Language: ${name}` }));
  } catch (error) {
    // The reader sees only "it didn't come through"; the reason is for whoever looks into it.
    console.error("[translate] The story could not be translated.", error);
    // Back to the story as it was, if this run is still the one holding it.
    await useProjectsStore.getState().patchCurrent((p) =>
      authoringOf(p).storyRun?.startedAt === startedAt ? withAuthoring(p, { storyRun: prior }) : p,
    );
    fail(error instanceof InsufficientSparksError);
  } finally {
    clearTimeout(timer);
  }
}

async function runEffect(effect: CommandEffect, turn: AgentTurn, mark: StoryMark | null): Promise<void> {
  switch (effect.kind) {
    case "title":
      await setTitle(effect.title);
      return;
    case "subtitle":
      await setSubtitle(effect.subtitle);
      return;
    case "author":
      await setAuthor(effect.author);
      return;
    case "coverWords":
      await confirmCoverWords();
      return;
    case "coverText":
      if (effect.title !== undefined) await setTitle(effect.title);
      if (effect.subtitle !== undefined) await setSubtitle(effect.subtitle);
      return;
    case "storyDone": {
      const { useChatStudio } = await import("./chatStudio");
      await useChatStudio.getState().finishManuscript();
      turn.view = "story";
      return;
    }
    case "reviseStory": {
      const project = live();
      if (!project) return;
      // A marked passage limits the change to exactly that span. If the story is
      // no longer the one it was marked in, say so and do nothing: the request
      // must never fall back to reworking the whole story.
      const selection = effect.scoped ? (mark ? selectionForMark(mark, project.config.storyText) : null) : undefined;
      if (effect.scoped && !selection) {
        turn.beats = turn.beats.filter((b) => b.key !== "storyRevising");
        turn.beats.push(beat("markStale", undefined, { priority: "answer" }));
        turn.view = "story";
        return;
      }
      try {
        await startStoryRevision(project, effect.instruction, selection ?? undefined);
      } catch (err) {
        if (!(err instanceof StoryRevisionOpenError)) throw err;
        // Not a failure to retry: the earlier changes wait in the story for a keep-or-drop.
        turn.beats = turn.beats.filter((b) => b.key !== "storyRevising");
        turn.beats.push(beat("revisionStillOpen", undefined, { priority: "answer" }));
      }
      turn.view = "story";
      return;
    }
    case "bookLanguages": {
      const { useBookLanguages } = await import("./bookLanguageActions");
      const actions = useBookLanguages.getState();
      const project = live();
      const result =
        effect.action === "add"
          ? await actions.addLanguage(effect.lang, effect.mode ? { rhyme: effect.mode } : {})
          : effect.action === "remove"
            ? await actions.removeLanguage(effect.lang)
            : effect.action === "lead"
              ? await actions.makeLead(effect.lang)
              : effect.action === "rhyme"
                ? await actions.setRhymeMode(effect.lang, effect.mode ?? "rhyme")
                : await (async () => {
                    const { useLanguageView } = await import("./languageView");
                    const { chatLocaleOf } = await import("./chatStudio");
                    if (project) useLanguageView.getState().setExplained(project.id, effect.lang, true);
                    return actions.explain(effect.lang, project ? chatLocaleOf(project) : "en-US");
                  })();
      if (result.ok && result.changeId) {
        turn.changeId = result.changeId;
        turn.wrote = true;
      }
      // The language's words could not be written (every call failed): say so plainly, and how to try again.
      if (result.notWritten) {
        turn.beats.push(beat("languageWriteFailed", { language: languageName(result.notWritten) }, { priority: "answer" }));
      } else {
        turn.beats.push(beat("done", undefined, { priority: "answer", text: result.message, ...(result.ok ? { receipt: result.message } : {}) }));
      }
      turn.view = "story";
      return;
    }
    case "languageLayout":
    case "moveLanguage": {
      // The actions rearrange the pages themselves (reflow on their text) and record one Undo step.
      const { useBookLanguages } = await import("./bookLanguageActions");
      const actions = useBookLanguages.getState();
      const result =
        effect.kind === "moveLanguage"
          ? await actions.moveLanguage(effect.pageId, effect.lang, effect.place)
          : effect.layout
            ? await actions.setLayout(effect.layout)
            : await actions.layOutAgain(effect.pageIds ?? []);
      if (result.ok && result.changeId) {
        turn.changeId = result.changeId;
        turn.wrote = true;
      }
      turn.beats.push(beat("done", undefined, { priority: "answer", text: result.message, ...(result.ok ? { receipt: result.message } : {}) }));
      return;
    }
    case "reviseLanguage": {
      const project = live();
      if (!project) return;
      const name = getBookLanguage(effect.lang).englishName.replace(/\s*\(.*\)\s*$/, "");
      turn.beats = turn.beats.filter((b) => b.key !== "languageRevising");
      try {
        const writes = await bookReviseLanguageRemote(project, effect.lang, effect.instruction);
        const before = live();
        if (!before || writes.length === 0) {
          turn.beats.push(beat(writes.length === 0 ? "alreadyThat" : "languageReviseFailed", { language: name }, { priority: "answer" }));
          return;
        }
        // Quiet: the reader asked for this language only, so the others are not brought along.
        await quietWrites(() => useProjectsStore.getState().patchCurrent((book) => withLineTexts(book, writes)));
        const after = live();
        if (!after || after === before) {
          turn.beats.push(beat("languageReviseFailed", { language: name }, { priority: "answer" }));
          return;
        }
        const entry = useBookHistory.getState().recordPlan({
          projectId: after.id,
          source: "chat",
          label: `Changed the ${name}`,
          before,
          after,
        });
        turn.changeId = entry?.id ?? null;
        const pages = [...new Set(writes.flatMap((write) => (write.pageId ? [write.pageId] : [])))];
        const numbers = pages.flatMap((id) => {
          const n = interiorUnitIds(after).indexOf(id);
          return n >= 0 ? [n + 1] : [];
        });
        const what = numbers.length > 0 ? describePageNumbers(numbers) : "the story";
        turn.beats.push(beat("languageRevised", { language: name, what }, { priority: "answer", receipt: `Changed the ${name}` }));
        turn.wrote = true;
      } catch {
        turn.beats.push(beat("languageReviseFailed", { language: name }, { priority: "answer" }));
      }
      turn.view = "pages";
      return;
    }
    case "draftStory": {
      const { useChatStudio } = await import("./chatStudio");
      const project = live();
      // Before the first draft this is the go-ahead; the turn's end starts the story.
      if (project && !project.config.storyText.trim()) await useChatStudio.getState().markStoryStart();
      else void useChatStudio.getState().retryStory();
      turn.view = "story";
      return;
    }
    case "translateStory": {
      await translateStoryInto(effect.locale, turn);
      turn.view = "story";
      return;
    }
    case "checkStory": {
      const project = live();
      if (!project) return;
      // Awaited: the composer shows the guide working, and the answer is one
      // message with its card, said when the turn ends.
      try {
        const card = fitCardFor(project, await storyFitRemote(project));
        turn.beats.push(beat("storyFit", { what: card.headline }, { priority: "answer", fit: card }));
        turn.view = "story";
      } catch {
        turn.beats.push(beat("answerFallback", undefined, { priority: "answer" }));
      }
      return;
    }
    case "portraits": {
      const project = live();
      if (!project) return;
      const names = castOf(project)
        .filter((m) => effect.castIds.includes(m.id))
        .map((m) => m.name.trim());
      turn.view = "cast";
      // A named person is a clear request: start when it is cheap and affordable,
      // otherwise the priced button (or the top-up) takes over and says why.
      const { autoStartNamedPortraits } = await import("./typedPictures");
      const outcome = await autoStartNamedPortraits(effect.castIds);
      turn.beats = turn.beats.filter((b) => b.key !== "quoteReady");
      if (outcome === "started") {
        turn.beats.push(beat("portraitsStarting", { names }, { priority: "result" }));
        return;
      }
      turn.beats.push(
        outcome === "needsSparks"
          ? beat("portraitsNeedSparks", { names }, { priority: "result" })
          : beat("quoteReady"),
      );
      turn.well = { kind: "agentPortraits", castIds: effect.castIds, names };
      return;
    }
    case "redraw":
      turn.redraws.push({
        castId: effect.castId,
        name: effect.name,
        instruction: effect.instruction,
        ...(effect.mode ? { mode: effect.mode } : {}),
      });
      return;
    case "openOrder":
      turn.openOrder = true;
      return;
    case "goToPage":
      turn.goToPage = effect.unitId;
      turn.view = "pages";
      return;
    case "listChanges": {
      const project = live();
      const log = project ? useBookHistory.getState().logs[project.id] : undefined;
      const recent = (log?.entries ?? []).filter((entry) => entry.state === "applied").slice(-5).reverse();
      const text =
        recent.length === 0
          ? "Nothing has been changed on the pages yet."
          : `Latest changes, newest first: ${recent.map((entry) => entry.label).join("; ")}. Say “undo” to take back the newest one.`;
      turn.beats.push(beat("done", undefined, { text }));
      return;
    }
    case "redrawPage":
      turn.pageRedraw = {
        unitIds: effect.unitIds,
        instruction: effect.instruction,
        ...(effect.mode ? { mode: effect.mode } : {}),
      };
      return;
    case "drawBook":
      turn.well = { kind: "agentDrawBook" };
      return;
    case "sparks":
      turn.well = { kind: "sparksOffer" };
      return;
    case "signIn":
      turn.well = { kind: "agentSignIn" };
      return;
    case "view":
      turn.view = effect.view;
      return;
    case "entry":
      turn.entry = effect.entry;
      return;
    case "undo":
      turn.undo = true;
      return;
    case "redo":
      turn.redo = true;
      return;

    case "picture":
      if (!(await stepPicture(effect.target, effect.delta))) {
        turn.beats = turn.beats.filter((b) => b.key !== "pictureBack");
        turn.beats.push(beat("noEarlierPicture"));
      }
      turn.view = effect.target.kind === "person" ? "cast" : "pages";
      return;
    case "skip":
      turn.skip = true;
      return;
    case "deletePhoto": {
      const project = live();
      const member = project ? castOf(project).find((m) => m.id === effect.castId) : null;
      if (!project || !member?.likenessPhoto) return;
      await deleteLikenessPhoto({ projectId: project.id, subjectId: member.id }).catch(() => {});
      await updateCastMember(member.id, { likenessPhoto: undefined, moreLikenessPhotos: undefined });
      return;
    }
  }
}

/** Effects that write the book themselves, and the skill whose motion shows them. */
const EFFECT_SKILL: Partial<Record<CommandEffect["kind"], GuideCommandId>> = {
  title: "setTitle",
  subtitle: "setSubtitle",
  author: "setAuthor",
  coverText: "editCoverWords",
  coverWords: "confirmCoverWords",
  reviseLanguage: "reviseStory",
  bookLanguages: "addLanguage",
  picture: "restorePicture",
  deletePhoto: "deletePhoto",
};

/**
 * Plan and carry out one message's skill calls. `later` receives beats that
 * arrive after the turn, to be said as their own message. No skill needs it
 * today: the story check is awaited so its card is part of the turn's message.
 */
/** A call the reader's own words can aim at pages: a model call to a skill that takes a scope. */
function pageScopedCall(call: CommandCall): boolean {
  const def = GUIDE_COMMANDS[call.id];
  return call.source === "model" && Boolean(def && (def.aimsAtPages || def.args.some((spec) => spec.name === "scope")));
}

export async function executeAgentCalls(
  calls: readonly CommandCall[],
  options: {
    overflow?: readonly CommandCall[];
    confirmed?: boolean;
    /** The message already saved facts before these calls ran: a call with nothing left to change is not "already that way". */
    factsWritten?: boolean;
    later: (beats: Beat[]) => void;
    /**
     * The passage the reader marked for this message, taken when they sent it.
     * Passed in rather than read from the store: the turn outlives the click,
     * and a mark made while it runs belongs to the next message.
     */
    mark?: StoryMark | null;
    /** The picture the reader had selected when they sent the message. */
    chip?: GuideTarget | null;
    /** The pages the reader is looking at when they send it: what "this page" means for the finished pages. */
    looking?: readonly string[];
    /**
     * The book as the message found it, before its facts were written. Without
     * it the turn is measured from the book as its skills found it.
     */
    since?: Project;
    /**
     * What the reader typed. The pages it names ("page 18", "pages 3-5", "the
     * last page") are read here by the app, never by the interpreter: they set
     * which pages a page-scoped skill acts on.
     */
    said?: string;
  },
): Promise<AgentTurn> {
  const turn: AgentTurn = {
    beats: [],
    well: null,
    view: null,
    restore: null,
    changeId: null,
    pending: null,
    redraws: [],
    pageRedraw: null,
    goToPage: null,
    openOrder: false,
    entry: null,
    undo: false,
    redo: false,
    skip: false,
    holdsFloor: false,
    wrote: false,
    startedFrom: null,
    chose: false,
    edits: [],
  };
  const project = live();
  if (!project) return turn;
  turn.startedFrom = options.since ?? project;
  const config = agentConfig();
  const mark = options.mark ?? null;
  const named = options.said ? pagesNamedIn(options.said, project) : null;
  const scoped = named && (named.ids.length > 0 || named.all || named.missing.length > 0) ? named : null;
  if (scoped && scoped.ids.length === 0 && !scoped.all && scoped.missing.length > 0 && calls.some((call) => pageScopedCall(call))) {
    // A page the book does not have is said, not turned into another page.
    turn.beats.push(
      beat("noSuchPage", { what: describePageNumbers(scoped.missing), count: interiorUnitIds(project).length }, { priority: "result" }),
    );
    return turn;
  }
  if (scoped) {
    calls = calls.map((call) =>
      pageScopedCall(call) && GUIDE_COMMANDS[call.id]!.args.some((spec) => spec.name === "scope")
        ? { ...call, args: { ...call.args, scope: scoped.all && scoped.ids.length === 0 ? "book" : "page" } }
        : call,
    );
  }
  if (scoped && scoped.ids.length > 0) {
    // Remember which pages the sentence named, so a follow-up question about the same change keeps them.
    const said = scoped.ids.length === 1 ? scoped.ids[0]! : "both";
    calls = calls.map((call) => (call.id === "editPicture" ? { ...call, args: { ...call.args, pages: said } } : call));
  }
  const pagesNow = scoped && scoped.ids.length > 0 ? scoped.ids : pagesMeant(options.chip, options.looking);
  const drawingNow = bookBusyOf(project, {
    activeUnitIds: useJobsStore.getState().activeUnitIds,
    held: useRedrawHold.getState().units,
  });
  const staleNow = authoringOf(project).lockedAt ? staleIllustrationSpreadIds(project) : [];
  const ctx: CommandContext = {
    ...agentContext(),
    ...(mark ? { marked: true } : {}),
    ...(options.chip ? { chip: options.chip } : {}),
    ...(pagesNow ? { pages: pagesNow } : {}),
    ...(scoped && scoped.ids.length > 0 ? { pagesNamed: true } : {}),
    ...(staleNow.length > 0 ? { stalePages: staleNow } : {}),
    ...(drawingNow.busy ? { drawingReason: busyReason(drawingNow) } : {}),
    drawLock: (before, after) => {
      const reasons = drawLockViolations(before, after, drawingNowState(before), useAppConfigStore.getState().layouts);
      return reasons.length > 0 ? drawLockText(reasons[0]!) : null;
    },
  };
  const plan = planTurn({
    project,
    calls,
    ctx,
    config,
    overflow: options.overflow,
    confirmed: options.confirmed,
    factsWritten: options.factsWritten,
  });
  if (scoped && scoped.missing.length > 0 && scoped.ids.length > 0) {
    plan.beats.push(beat("pagesSkipped", { what: describePageNumbers(scoped.missing) }, { priority: "result" }));
  }
  // The page the reader named comes into view, so the right side shows what the line is about.
  if (scoped && scoped.ids.length > 0 && calls.some(pageScopedCall) && plan.steps.length > 0) {
    turn.goToPage = scoped.ids[0]!;
  }
  // A change asked for while the draft is still being written is not refused:
  // it waits for the draft and is made on it, so it need not be typed again.
  if (authoringOf(project).storyRun?.status === "running" && !authoringOf(project).storyRun?.translating) {
    const waiting = plan.blocked.filter((item) => item.call.id === "reviseStory" && item.call.args.instruction?.trim());
    if (waiting.length > 0) {
      plan.blocked = plan.blocked.filter((item) => !waiting.includes(item));
      for (const item of waiting) queueStoryChangeAfterDraft(project.id, item.call.args.instruction!.trim());
      plan.beats.push(beat("storyChangeQueued", undefined, { priority: "answer" }));
    }
  }
  turn.chose = plan.steps.some((step) => PICTURE_CHOICE_COMMANDS.has(step.call.id));
  turn.beats.push(...plan.beats);
  turn.view = plan.views[plan.views.length - 1] ?? null;

  const writes = writeCalls(plan);
  if (writes.length > 0) {
    const held: { before: Project | null; after: Project | null; labels: string[]; edits: EditEvent[] } = {
      before: null,
      after: null,
      labels: [],
      edits: [],
    };
    const reshapes = writes.some((call) => GUIDE_COMMANDS[call.id].structural);
    // A change that ends in a redraw makes its pages out of date the moment it is saved: the redraw is
    // offered by this turn, so the page's own card waits.
    // People are held the same way as pages: their portrait is "out of date" from the save too.
    const redrawing = plan.steps.flatMap((step) => {
      if (step.result.kind !== "write") return [];
      const then = step.result.then;
      if (then?.kind === "redrawPage") return then.unitIds;
      if (then?.kind === "redraw") return [then.castId];
      return [];
    });
    if (redrawing.length > 0) useRedrawHold.getState().hold(redrawing);
    // The book as it looks now is the "before" the studio plays the change from.
    useEditStage.getState().capture();
    // The plan already left out what the draw lock refuses; the guard catches a job that started since.
    // The write itself is synchronous; only saving it waits. The play is queued before the wait, so
    // the book is not left covered (or showing the change) while it saves.
    // A change the reader aimed at one other language only ("in the German, …") is not brought into
    // the book's other languages: the follow-up runner does not see it (docs/MULTI_LANGUAGE.md).
    const languageOnly = plan.steps.every((step) => step.result.kind !== "write" || step.result.languageOnly === true);
    const patch = (mutate: Parameters<ReturnType<typeof useProjectsStore.getState>["patchCurrent"]>[0]) =>
      languageOnly ? quietWrites(() => useProjectsStore.getState().patchCurrent(mutate)) : useProjectsStore.getState().patchCurrent(mutate);
    const saved = patch(guardedMutator((latest) => {
      const writeCtx = { ...ctx, now: Date.now() };
      let next = latest;
      const labels: string[] = [];
      const edits: EditEvent[] = [];
      writes.forEach((call, index) => {
        const def = GUIDE_COMMANDS[call.id];
        const result = def.run(next, call.args, writeCtx);
        if (result.kind !== "write") return;
        // Each skill is shown by the motion it declares, on the places it actually changed.
        const edit = editEventFor({
          id: `${writeCtx.now}:${index}:${call.id}`,
          motion: def.motion,
          source: { skill: call.id },
          before: next,
          after: result.project,
          ...(result.beat.receipt ? { label: result.beat.receipt } : {}),
        });
        if (edit) edits.push(edit);
        next = result.project;
        if (result.beat.receipt) labels.push(result.beat.receipt);
      });
      held.before = latest;
      held.after = next;
      held.labels = labels;
      held.edits = edits;
      return next;
    }, (reasons) => {
      // Nothing was written: take back what the plan said it did, and say why.
      held.before = null;
      held.after = null;
      const said = new Set(plan.beats);
      turn.beats = turn.beats.filter((b) => !said.has(b));
      turn.beats.push(beat("cannotDoThat", undefined, { priority: "answer", text: drawLockText(reasons[0]!) }));
    }));
    if (held.before && held.after) useEditStage.getState().play(held.edits);
    else useEditStage.getState().play([]);
    await saved;
    if (held.before && held.after) {
      turn.edits = held.edits;
      turn.restore = snapshotForFields(held.before, held.after);
      // The page design goes in the shared change log, so Undo takes back this
      // and nothing else, and the editor's Undo sees it too.
      const nowProject = useProjectsStore.getState().current();
      const designNow = nowProject?.design;
      const ops = diffDesign(held.before.design, designNow);
      if (reshapes && nowProject) {
        // Pages added, removed, moved or copied: whole snapshots, because no smaller unit makes sense.
        const entry = useBookHistory.getState().recordStructural({
          projectId: held.before.id,
          source: "chat",
          label: held.labels.join("; ") || "Changed the pages",
          before: held.before,
          after: nowProject,
        });
        turn.changeId = entry?.id ?? null;
      } else if (ops.length > 0) {
        const entry = useBookHistory.getState().recordDesign({
          projectId: held.before.id,
          source: "chat",
          label: held.labels.join("; ") || labelForOps(ops),
          before: held.before.design,
          after: designNow,
        });
        turn.changeId = entry?.id ?? null;
      }
    }
    turn.wrote = true;
  }

  for (const effect of plan.effects) {
    // An effect that writes the book is shown like a write: the motion of the skill it belongs to.
    const skill = EFFECT_SKILL[effect.kind];
    const before = skill ? live() : null;
    if (skill) useEditStage.getState().capture();
    await runEffect(effect, turn, mark);
    const after = skill ? live() : null;
    if (skill && before && after && before !== after) {
      const edit = editEventFor({
        id: `${Date.now()}:${effect.kind}`,
        motion: GUIDE_COMMANDS[skill].motion,
        source: { skill },
        before,
        after,
      });
      if (edit) {
        if (effect.kind === "picture") edit.units = [effect.target.kind === "person" ? effect.target.castId : effect.target.unitId];
        turn.edits.push(edit);
        useEditStage.getState().play([edit]);
      }
    }
  }

  if (plan.confirm) turn.well = { kind: "agentConfirm", confirm: plan.confirm };
  else if (plan.ask && plan.ask.options.length > 0) {
    turn.well = { kind: "agentAsk", call: plan.ask.call, arg: plan.ask.arg, options: plan.ask.options };
  } else if (plan.blocked.length > 0 && !turn.well) turn.well = { kind: "agentBlocked", remedy: plan.blocked[0]!.remedy };

  if (plan.ask) {
    turn.pending = { expects: `${plan.ask.call.id} (${plan.ask.arg}) with ${JSON.stringify(plan.ask.call.args)}` };
  }
  turn.holdsFloor = Boolean(plan.confirm || plan.ask || plan.blocked.length > 0);

  // One follow-up for the people this turn added, read from the saved book.
  const after = live();
  if (after && !turn.holdsFloor) {
    const follow = personFollowUp(after, config.people, addedPeople(project, after));
    if (follow) {
      turn.beats.push(follow.beat);
      turn.pending = { expects: follow.expects, ...(follow.ask ? { person: { id: follow.ask.personId, fields: follow.ask.fields } } : {}) };
      turn.holdsFloor = true;
      if (follow.ask) {
        const { personId, fields } = follow.ask;
        await useProjectsStore.getState().patchCurrent((latest) =>
          fields.reduce((p, field) => withPersonAsk(p, personId, field), latest),
        );
      }
    }
  }
  return turn;
}

/** Re-check and run a confirmation card's calls. Returns null when it went stale. */
export async function confirmAgentCalls(
  pending: PendingConfirm,
  choice: CommandArgs | null,
  later: (beats: Beat[]) => void,
): Promise<AgentTurn | null> {
  const project = live();
  if (!project || !confirmStillValid(pending, project, agentContext())) return null;
  const calls = pending.calls.map((call) => ({ ...call, args: { ...call.args, ...(choice ?? {}) }, source: "tap" as const }));
  return executeAgentCalls(calls, { confirmed: true, later });
}

/** Mark the open per-person question as skipped, so it is never asked again. */
export async function skipPersonAsk(pending: AgentPending | null): Promise<boolean> {
  const person = pending?.person;
  if (!person) return false;
  await useProjectsStore.getState().patchCurrent((latest) =>
    person.fields.reduce((p, field) => withPersonAsk(p, person.id, field, true), latest),
  );
  return true;
}

// --- Speech -------------------------------------------------------------------------

export function utteranceFor(beats: readonly Beat[]): Utterance | null {
  return presentBeats(beats, wording(), 3);
}

/**
 * Phrase an utterance in the persona. Resolves to the configured meaning when
 * the composer is off, slower than its budget, fails, or breaks a rule.
 */
export async function composeUtterance(
  utterance: Utterance,
  args: { projectId: string; locale: string; transcript: string },
): Promise<{ text: string; composed: boolean }> {
  const config = agentConfig();
  const fallback = { text: utterance.meaning, composed: false };
  if (!config.enabled || !config.composer.enabled || !config.persona.enabled) return fallback;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.composer.budgetMs);
  try {
    const language = `${getBookLanguage(args.locale).endonym} (${args.locale})`;
    const { text } = await guideComposeRemote(
      {
        projectId: args.projectId,
        language,
        locale: args.locale,
        names: utterance.names,
        meanings: utterance.meanings,
        transcript: args.transcript,
      },
      controller.signal,
    );
    const problems = validateComposed(text, {
      meaning: utterance.meaning,
      mustSay: [...utterance.mustSay, ...utterance.names],
      question: utterance.question,
      style: config.style.lines,
      persona: config.persona,
      locale: args.locale,
      kind: "line",
    });
    return problems.length === 0 ? { text: text.trim(), composed: true } : fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export function configuredLine(key: Parameters<typeof guideCopy>[1]): string {
  return guideCopy(wording(), key);
}
