/**
 * What runs behind the Chat while the reader reads.
 *
 * Own-words extraction, story analysis and the page plan each rerun only on a
 * real change to the story (someone added or removed, an age changed, what
 * happens changed), only while the story step is still current, and only once
 * a burst of typing has settled. A result commits only against the story it
 * was made from; the previous result stays visible until it is replaced.
 * Starting the pages locks all of it.
 */
import { resolveAudienceProfile } from "../core/config/audience";
import { describeError } from "../core/errors";
import { hardcoverCheck, pageTargetFor, plannedDensity, type HardcoverCheck } from "../core/guide/hardcover";
import { journeyEntry, pictureNotesOpen } from "../core/guide/journey";
import {
  manuscriptHash,
  ownWordsStatus,
  sanitizeManuscriptCast,
  storyHandedOver,
  withAnalysisCharacters,
  withManuscriptCast,
} from "../core/guide/ownWords";
import { authoringOf, withAuthoring } from "../core/guide/projectState";
import { isRealStoryChange, subjectsMayHaveChanged } from "../core/guide/storyChange";
import { guideCopy } from "../core/guide/copy";
import { failureDetail } from "../core/guide/events";
import { isOlderBasis, planBasis, planBasisMatches, stamp } from "../core/guide/planBasis";
import { getCursor, updateNodeContent } from "../core/versioning";
import { significantUnlisted, withNewSubjectsOnPages } from "../core/guide/unlistedRead";
import { withInventedTitle, withManuscriptHeading } from "../ui/guide/bookTitle";
import { readManuscript, withoutHeading } from "../core/story/manuscriptShape";
import type { Anchor, Project } from "../core/types";
import { analyzeStoryRemote, guideExtractCastRemote, reportGuideEventRemote } from "../platform/aiClient";
import { createScreenplayJob } from "../platform/jobs";
import { textFitCheck, textSizeFor } from "../core/guide/textFit";
import { autoFitLine, autoFitOption, bookFit, fitAsksParent, fitOptionChanges, measuredRaiseTaken, withFitOption, wordsNeedPages, type BookFit } from "../core/guide/bookFit";
import { overflowingPages, shrinkOverflowingPages } from "../core/book/pageOverflow";
import { describePages } from "../core/book/pageRefs";
import { withTextSize } from "../core/book/textSize";
import { hasPagePicture } from "../core/book/textBand";
import { useAppConfigStore } from "./appConfigStore";
import { useChatStudio } from "./chatStudio";
import { useJobsStore } from "./jobsStore";
import { useProjectsStore } from "./projectsStore";

function live(projectId: string): Project | null {
  const project = useProjectsStore.getState().current();
  return project?.id === projectId ? project : null;
}

/** A story to read: written, not locked, and (for own words) handed over. */
function storyOpen(project: Project): boolean {
  return (
    !authoringOf(project).lockedAt &&
    Boolean(project.config.storyText.trim()) &&
    journeyEntry(project) !== null &&
    storyHandedOver(project)
  );
}

// --- Own words ----------------------------------------------------------------

let extractionToken = 0;

export function needsExtraction(project: Project): boolean {
  if (!storyOpen(project) || journeyEntry(project) !== "own") return false;
  const extraction = authoringOf(project).extraction;
  if (!extraction) return true;
  if (extraction.storyHash === manuscriptHash(project.config.storyText)) return false;
  return true;
}

/** Read names and stated ages from the manuscript, without rewriting it. */
export async function runExtraction(projectId: string): Promise<void> {
  const project = live(projectId);
  if (!project || !needsExtraction(project)) return;
  const token = ++extractionToken;
  const story = project.config.storyText;
  const chat = useChatStudio.getState();
  chat.setExtractionError(null);
  chat.setExtractionRunning(true);
  try {
    const raw = await guideExtractCastRemote({
      projectId,
      story: withoutHeading(story),
    });
    if (token !== extractionToken) return;
    const current = live(projectId);
    if (!current || !storyOpen(current)) return;
    if (isRealStoryChange(story, current.config.storyText)) return;
    const found = sanitizeManuscriptCast(raw, current.config.storyText);
    const firstRead = !authoringOf(current).extraction;
    await useProjectsStore
      .getState()
      .patchCurrent((p) => (p.id === projectId ? withManuscriptCast(p, found, p.config.storyText) : p));
    if (firstRead && found.unclear.length > 0) {
      useChatStudio.getState().say([{ key: "castFix", priority: "blocking" }], { unprompted: true });
    }
  } catch (err) {
    // Extraction is advisory, but an invisible failure strands the own-words
    // journey because analysis waits for a current extraction. Keep the story
    // intact and put retry/manual recovery in the composer well.
    useChatStudio.getState().setExtractionError(describeError(err));
    reportGuideEventRemote({ projectId, kind: "error", detail: failureDetail("extraction", err) });
  } finally {
    if (token === extractionToken) useChatStudio.getState().setExtractionRunning(false);
  }
}

// --- Analysis -----------------------------------------------------------------

let analysisToken = 0;

export function needsAnalysis(project: Project): boolean {
  if (!storyOpen(project)) return false;
  if (authoringOf(project).storyRun?.status === "running") return false;
  if (journeyEntry(project) === "own") {
    const own = ownWordsStatus(project);
    if (!own.read || own.unresolved.length > 0) return false;
  }
  const analysis = project.analysis;
  if (!analysis) return true;
  return isRealStoryChange(analysis.sourceStoryText ?? "", project.config.storyText);
}

/**
 * Who is in the story, from the text on screen. An older run is dropped.
 * `missing` asks for a read the story did not need: the page plan found these
 * recurring in it, so the story is read again with them named.
 */
export async function runAnalysis(projectId: string, options: { missing?: string[] } = {}): Promise<boolean> {
  const project = live(projectId);
  const asked = Boolean(options.missing?.length);
  if (!project || (asked ? !storyOpen(project) : !needsAnalysis(project))) return false;
  const token = ++analysisToken;
  const story = project.config.storyText;
  const result = await analyzeStoryRemote(project, undefined, options.missing);
  if (token !== analysisToken) return false;
  const current = live(projectId);
  if (!current || !storyOpen(current) || isRealStoryChange(story, current.config.storyText)) return false;
  await useProjectsStore.getState().setAnalysis(
    { summary: result.summary, generatedAt: Date.now(), model: result.model, sourceStoryText: story },
    result.anchors,
    result.embeddings,
  );
  // A reader's own story may open with its title lines; they go on the cover
  // as written, and the analysis only adds subtitle ideas to choose from.
  const own = journeyEntry(project) === "own";
  const heading = own ? readManuscript(story).heading : null;
  await useProjectsStore.getState().patchCurrent((project) => {
    if (project.id !== projectId) return project;
    const cast = withAnalysisCharacters(project, result.anchors, { keepSettledLooks: asked });
    const titled = heading ? withManuscriptHeading(cast, heading) : withInventedTitle(cast, result.title ?? "");
    if (!own || !result.subtitles?.length) return titled;
    return withAuthoring(titled, { cover: { ...authoringOf(titled).cover, subtitleIdeas: result.subtitles.slice(0, 3) } });
  });
  sayFoundCast(story, result.anchors);
  return true;
}

/** Tell the reader once per story who and where the reading found. */
export function sayFoundCast(story: string, anchors: readonly Anchor[]): void {
  const mark = `cast:${manuscriptHash(story)}`;
  const chat = useChatStudio.getState();
  if (chat.said(mark)) return;
  const people = anchors.filter((anchor) => anchor.include && anchor.type === "character").map((anchor) => anchor.name);
  const places = anchors.filter((anchor) => anchor.include && anchor.type === "place").map((anchor) => anchor.name);
  const wording = useAppConfigStore.getState().guide.wording;
  const parts = [
    people.length > 0 ? { value: guideCopy(wording, "foundCast", { names: people }) } : null,
    places.length > 0 ? { value: guideCopy(wording, "foundPlaces", { names: places }) } : null,
  ].filter((part): part is { value: string } => Boolean(part));
  if (parts.length > 0) {
    chat.say([], { marks: [mark, "foundCast"], receipt: { parts }, unprompted: true });
  }
}

/**
 * Continue every story-dependent stage that is currently unblocked.
 *
 * This is called after the manuscript settles and after recovery/cast edits,
 * so the pipeline does not depend on another storyText change to make progress.
 */
export async function advanceStoryPipeline(
  projectId: string,
  options: { extract?: boolean; retryPlan?: boolean } = {},
): Promise<void> {
  const chat = useChatStudio.getState();
  chat.setExtractionError(null);
  let stage = "extraction";
  try {
    const before = live(projectId);
    if (!before) return;
    if (options.extract !== false && needsExtraction(before)) {
      await runExtraction(projectId);
      if (useChatStudio.getState().extractionError) return;
    }
    let current = live(projectId);
    // A small edit keeps the reading it had: the page plan reports anything new
    // that recurs, and only that is read for.
    if (
      current?.analysis &&
      needsAnalysis(current) &&
      !useChatStudio.getState().analysisRunning &&
      !subjectsMayHaveChanged(
        current.analysis.readStoryText ?? current.analysis.sourceStoryText ?? "",
        current.config.storyText,
      )
    ) {
      const text = current.config.storyText;
      await useProjectsStore.getState().patchCurrent((p) =>
        p.id === projectId && p.analysis && p.config.storyText === text
          ? {
              ...p,
              analysis: {
                ...p.analysis,
                sourceStoryText: text,
                readStoryText: p.analysis.readStoryText ?? p.analysis.sourceStoryText,
              },
            }
          : p,
      );
      current = live(projectId);
    }
    if (
      current &&
      needsAnalysis(current) &&
      !useChatStudio.getState().analysisRunning
    ) {
      stage = "analysis";
      chat.setAnalysisRunning(true);
      try {
        await runAnalysis(projectId);
      } finally {
        chat.setAnalysisRunning(false);
      }
    }
    stage = "plan";
    await ensurePlan(projectId, { retry: options.retryPlan });
  } catch (err) {
    chat.setAnalysisRunning(false);
    chat.setExtractionError(describeError(err), stage === "plan" ? "planning" : "reading");
    reportGuideEventRemote({ projectId, kind: "error", detail: failureDetail(stage, err) });
  }
}

// --- Hardcover and the page plan ----------------------------------------------

export function hardcoverFor(project: Project): HardcoverCheck | null {
  if (!project.config.storyText.trim()) return null;
  // A drawn book keeps the pages it was planned with: its pictures are made for them.
  const need = hasPagePicture(project) ? 0 : wordsNeedPages(project, roomOptions(project));
  return hardcoverCheck(project.config, densityFor(project), authoringOf(project).hardcover, need);
}

function densityFor(project: Project) {
  const profile = resolveAudienceProfile(project.config.ageRangeId, useAppConfigStore.getState().audience);
  return plannedDensity(project.config, Boolean(project.screenplay), profile.density);
}

function roomOptions(project: Project) {
  const { typography, layouts } = useAppConfigStore.getState();
  return { typography, layouts, fontFamily: project.design?.defaultFontFamily };
}

/** What the estimate depends on, so a verdict is not worked out again for nothing. */
function fitKey(project: Project): string {
  const config = project.config;
  const opts = roomOptions(project);
  const authoring = authoringOf(project);
  return JSON.stringify([
    config.storyText,
    stamp(JSON.stringify(config.storyLines ?? [])),
    config.productSku,
    config.bookSize,
    config.layoutId,
    config.compositionMode,
    config.ageRangeId,
    config.readingModeId,
    config.contentLocale,
    config.languages?.others,
    config.textBand,
    config.textSizePt,
    config.pageTarget?.wordsPerPage,
    authoring.hardcover,
    authoring.textFit,
    authoring.fitPages,
    authoring.planBasis,
    Boolean(project.screenplay),
    opts.fontFamily,
    opts.typography,
    opts.layouts,
  ]);
}

let fitMemo: { key: string; design: unknown; screenplay: unknown; measured: boolean; value: BookFit | null } | null = null;

/**
 * The one verdict on whether the book's words fit its pages (`bookFit`): the
 * chat, the Create card and the Story tab all read this. Measured on the real
 * pages once the plan is current and no new one is being made; estimated from
 * the words before.
 */
export function bookFitFor(project: Project): BookFit | null {
  const drawn = hasPagePicture(project);
  // The real pages count as soon as they exist and no new plan is being made: words that arrive after the
  // plan (a translation) are measured as they are, never left to the estimate.
  // Only pages planned for the book as it is now are measured: once pages were added for the words, the
  // old plan's full pages say nothing about the new one, and measuring them again would add pages again
  // and again (each patch a new verdict) before the new plan exists.
  const measuredNow = drawn || (Boolean(project.design && project.screenplay) && !planRunning(project) && planMatchesBook(project));
  const key = fitKey(project);
  if (
    fitMemo &&
    fitMemo.key === key &&
    fitMemo.measured === measuredNow &&
    (!measuredNow || (fitMemo.design === project.design && fitMemo.screenplay === project.screenplay))
  ) {
    return fitMemo.value;
  }
  const measured = measuredNow ? overflowingPages(project) : null;
  const value = bookFit(project, { density: densityFor(project), room: roomOptions(project), drawn, measured });
  fitMemo = { key, design: project.design, screenplay: project.screenplay, measured: measuredNow, value };
  return value;
}

function planMatchesBook(project: Project): boolean {
  const check = hardcoverFor(project);
  return Boolean(check && planBasisMatches(project, check));
}

/** A question about the book's pages is open: the page plan waits for the answer. */
export function fitQuestionOpen(project: Project): boolean {
  return fitAsksParent(bookFitFor(project));
}

/** Keep a chosen smaller size right for the words as they are now (a story edited after the answer). */
async function syncTextSize(project: Project): Promise<void> {
  const decision = authoringOf(project).textFit;
  if (decision !== "smaller" && project.config.textSizePt === undefined) return;
  const plain = hardcoverCheck(project.config, densityFor(project), "keep").pages;
  const pt = decision === "smaller" ? textSizeFor(textFitCheck(project.config, plain, roomOptions(project)), decision) : undefined;
  if (pt === project.config.textSizePt) return;
  await useProjectsStore.getState().patchCurrent((p) => (p.id === project.id ? withTextSize(p, pt, useAppConfigStore.getState().typography) : p));
}

/** Whether the visible screenplay matches the currently reviewed book setup. */
export function planIsCurrent(project: Project): boolean {
  if (!project.screenplay) return false;
  const setup = authoringOf(project).bookSetup;
  if (!setup?.formatConfirmedAt || !setup.layoutConfirmedAt) return false;
  const check = hardcoverFor(project);
  return Boolean(check && planBasisMatches(project, check));
}

export function planRunning(project: Project): boolean {
  const jobs = useJobsStore.getState();
  const job = jobs.screenplayJob;
  const requested = authoringOf(project).planRequestedFor;
  if (requested) {
    if (job?.id === requested) return job.status === "pending" || job.status === "running";
    if (!jobs.jobsLoaded) return true;
  }
  return job?.status === "pending" || job?.status === "running";
}

/**
 * The plan found people, places or things recurring in the story that the book
 * has no reference for. Read the story again with them named, once per story: a
 * plan that keeps reporting the same thing must never keep the reading running.
 * Only what several of the plan's pictures show is worth that reading; a detail
 * one picture brief carries is left to that brief. When the reading adds just
 * places or things, they go onto the pages that show them and the plan stands;
 * a new person plans the pages again.
 */
async function readForUnlisted(project: Project, check: HardcoverCheck): Promise<void> {
  const doc = project.screenplay ? getCursor(project.screenplay)?.content : undefined;
  const missing = significantUnlisted(doc);
  const story = stamp(project.config.storyText);
  if (missing.length === 0 || !planBasisMatches(project, check) || authoringOf(project).unlistedReadFor === story) return;
  const chat = useChatStudio.getState();
  // Another reading is under way: this one waits for the next look, unmarked.
  if (chat.analysisRunning) return;
  // Marked running before anything is awaited: Draw the book must not show for
  // the moment between the plan landing and this reading starting.
  chat.setAnalysisRunning(true);
  try {
    await useProjectsStore.getState().patchCurrent((p) => (p.id === project.id ? withAuthoring(p, { unlistedReadFor: story }) : p));
    const before = live(project.id)?.anchors ?? [];
    const plannedAt = project.screenplay?.cursorId;
    if (await runAnalysis(project.id, { missing })) {
      await useProjectsStore.getState().patchCurrent((p) => {
        if (p.id !== project.id || !p.screenplay || p.screenplay.cursorId !== plannedAt) return p;
        const patched = withNewSubjectsOnPages(getCursor(p.screenplay).content, before, p.anchors ?? []);
        if (!patched) return p;
        const next = { ...p, screenplay: updateNodeContent(p.screenplay, p.screenplay.cursorId, patched) };
        // The plan stands with them on its pages: it is the plan for who is in the book now.
        return withAuthoring(next, { planBasis: planBasis(next, check) });
      });
    }
  } catch {
    // Advisory: the plan stands as it is, and the story is not read for this again.
  } finally {
    useChatStudio.getState().setAnalysisRunning(false);
  }
}

/** The plan an automatic room fix was last taken for (`ensurePlan`): never twice for the same plan. */
let autoFitTakenFor = "";

/**
 * Start the page plan once the cast matches this draft, aiming at the page
 * count the hardcover check settled on. A later real change reruns it; the
 * previous plan stays until the new one replaces it.
 */
export async function ensurePlan(
  projectId: string,
  options: { retry?: boolean } = {},
): Promise<void> {
  let project = live(projectId);
  if (!project || !storyOpen(project) || !project.analysis || needsAnalysis(project)) return;
  // A reading under way changes who is in the book: the run that started it plans
  // once it lands (or puts what it found on the pages), never a call in between.
  if (useChatStudio.getState().analysisRunning) return;
  // Not held for the shape and layout taps. A new book already has a shape and a
  // layout, and the plan is the slowest thing before Draw the book: made now, it is
  // ready by the time those are answered. A different answer changes the basis
  // (layout, page target) and plans again; planning spends no Sparks. Draw the
  // book still waits for both answers (`planIsCurrent`).
  const job = useJobsStore.getState().screenplayJob;
  const requested = authoringOf(project).planRequestedFor;
  if (requested && job?.id === requested && job.status === "error") {
    // The rerun failed: keep the plan on screen and stop waiting for it. The
    // next real change asks again: only a basis that is still the one that
    // failed waits for the reader's retry.
    const failedCheck = hardcoverFor(project);
    const sameBasis = !failedCheck || authoringOf(project).planBasis === planBasis(project, failedCheck);
    if (!options.retry && sameBasis) return;
    await useProjectsStore.getState().patchCurrent((p) =>
      withAuthoring(p, { planRequestedFor: undefined }),
    );
  }
  if (planRunning(project)) return;
  // Own words: the notes for the pictures are asked first; a plan made before
  // them is planned again as soon as a note is given.
  if (pictureNotesOpen(project)) return;
  // Only one book gives the words the room they need: take it and say so, instead of asking.
  const only = autoFitOption(bookFitFor(project));
  // At most once per plan on screen: whatever a verdict says next, the plan it asked for comes first.
  const fitTurn = `${projectId}|${authoringOf(project).planBasis ?? ""}|${authoringOf(project).hardcover ?? ""}|${stamp(project.config.storyText)}`;
  if (only && fitOptionChanges(project, only) && autoFitTakenFor !== fitTurn) {
    autoFitTakenFor = fitTurn;
    // Pages were added once already: this is a later check (the real pages, a
    // longer translation) asking for more, said so instead of the same line again.
    const again = Boolean(authoringOf(project).fitPages) && only.textFit !== "smaller";
    await useProjectsStore.getState().patchCurrent((p) => (p.id === projectId ? withFitOption(p, only, useAppConfigStore.getState().typography) : p));
    useChatStudio.getState().say([again ? { key: "fitAutoMorePages", priority: "result" } : autoFitLine(only)], { unprompted: true });
    project = live(projectId) ?? project;
  }
  // A question about the book's pages (more room for the words, or a hardcover): the parent answers first.
  if (fitQuestionOpen(project)) return;
  if (!hasPagePicture(project)) {
    await syncTextSize(project);
    project = live(projectId) ?? project;
  }
  const check = hardcoverFor(project);
  if (!check) return;
  await readForUnlisted(project, check);
  if (!live(projectId)) return;
  const target = pageTargetFor(check);
  const same = project.config.pageTarget;
  if (!same || same.pages !== target.pages || same.case !== target.case || same.wordsPerPage !== target.wordsPerPage) {
    await useProjectsStore.getState().updateConfig({ pageTarget: target });
  }
  let current = live(projectId);
  if (!current) return;
  const basis = planBasis(current, check);
  if (current.screenplay && isOlderBasis(current, check)) {
    // Made before the words and the people counted: it stands, and from now on they are watched.
    await useProjectsStore.getState().patchCurrent((p) => withAuthoring(p, { planBasis: basis }));
    current = live(projectId);
    if (!current) return;
  }
  if (!current.screenplay) {
    const screenplayJob = useJobsStore.getState().screenplayJob;
    if (authoringOf(current).planBasis === basis && screenplayJob) {
      if (screenplayJob.status === "error") {
        await useJobsStore.getState().startScreenplay(current, options.retry);
      }
      return;
    }
    await useProjectsStore.getState().patchCurrent((p) => withAuthoring(p, { planBasis: basis }));
    await useJobsStore.getState().startScreenplay(live(projectId) ?? current);
    return;
  }
  if (authoringOf(current).planBasis === basis) {
    if (options.retry && job?.status === "error") {
      const retryId = await createScreenplayJob(current, { retry: true });
      await useProjectsStore
        .getState()
        .patchCurrent((p) => withAuthoring(p, { planRequestedFor: retryId }));
    }
    return;
  }
  if (!authoringOf(current).planBasis) {
    // A plan made elsewhere (Steps, or before this existed) is adopted as it is.
    await useProjectsStore.getState().patchCurrent((p) => withAuthoring(p, { planBasis: basis }));
    return;
  }
  const key = `${current.analysis!.generatedAt}-${basis.replace(/[^a-zA-Z0-9]/g, "")}`;
  const jobId = await createScreenplayJob(current, { key });
  await useProjectsStore.getState().patchCurrent((p) => withAuthoring(p, { planBasis: basis, planRequestedFor: jobId }));
}

/**
 * Drawn pages cannot move, so words that run past their space are fixed on
 * their page: set to the largest size that fits, never below the reading floor
 * (`shrinkOverflowingPages`). The guide says which pages it changed; a page that
 * does not fit even at the floor stays in the Story tab's list for the parent.
 */
export async function shrinkDrawnPages(projectId: string): Promise<void> {
  const project = live(projectId);
  if (!project?.design || !(authoringOf(project).lockedAt || plannedPagesSettled(project))) return;
  const phase = authoringOf(project).drawBook?.phase;
  if (phase && phase !== "done") return;
  const result = shrinkOverflowingPages(project);
  if (!result || (result.shrunk.length === 0 && result.stillOver.length === 0)) return;
  const pages = result.project.design!.pages;
  await useProjectsStore.getState().patchCurrent((p) =>
    p.id !== projectId || !p.design ? p : { ...p, design: { ...p.design, pages: { ...p.design.pages, ...pick(pages, [...result.shrunk, ...result.stillOver]) } } },
  );
  if (result.shrunk.length > 0) {
    useChatStudio
      .getState()
      .say([{ key: "fitPagesShrunk", priority: "result", vars: { what: describePages(project, result.shrunk) } }], { unprompted: true });
  }
}

/**
 * The planned pages are final for these words although some are full: pages were already added once
 * for them (`measuredRaiseTaken`), so the full pages get their words set smaller, like drawn pages.
 */
export function plannedPagesSettled(project: Project): boolean {
  return measuredRaiseTaken(project) && Boolean(project.screenplay) && !planRunning(project) && planMatchesBook(project);
}

function pick<T>(from: Record<string, T>, ids: readonly string[]): Record<string, T> {
  return Object.fromEntries(ids.flatMap((id) => (from[id] ? [[id, from[id]!]] : [])));
}
