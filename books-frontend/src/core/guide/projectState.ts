/**
 * The Chat studio's additive state on a book, read and written in one place.
 *
 * Everything the Chat needs beyond the shared book lives on
 * `Project.authoringState`, and every field in it is optional. That is what keeps
 * a book portable: Steps ignores the field entirely, and a book begun in Steps
 * opens in Chat with an empty state that the journey derives from the book itself.
 *
 * Reads go through {@link authoringOf}, which repairs whatever is stored rather
 * than trusting it — an unknown entry, a negative timestamp or a list of numbers
 * reads as absent, never as a crash.
 */
import type {
  ArtStyleSelection,
  GuideEntry,
  HardcoverDecision,
  TextFitDecision,
  LookSource,
  PendingLook,
  Project,
  RetiredArtwork,
  SourceArtRef,
  StudioAuthoringState,
} from "../types";
import { parseCustomStyleRef } from "../config/customArtStyles";
import { normalizeChangeLog } from "./changeLog";

const ENTRIES: readonly GuideEntry[] = ["guided", "own"];
const LOOK_SOURCES: readonly LookSource[] = ["photo", "drawing", "describe", "invent"];
const HARDCOVER: readonly HardcoverDecision[] = ["spread", "keep", "thin"];
const TEXT_FIT: readonly TextFitDecision[] = ["smaller", "pages"];

function fitPagesOf(value: unknown): { pages: number; for: string; measured?: true } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { pages, for: forStamp, measured } = value as { pages?: unknown; for?: unknown; measured?: unknown };
  return typeof pages === "number" && Number.isFinite(pages) && pages > 0 && typeof forStamp === "string" && forStamp
    ? { pages: Math.round(pages), for: forStamp.slice(0, 40), ...(measured === true ? { measured: true as const } : {}) }
    : undefined;
}

function strings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0))];
  return out.length > 0 ? out : undefined;
}

function time(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function storyOwes(value: unknown): { ids: string[]; current: boolean } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as { ids?: unknown; current?: unknown };
  const ids = strings(raw.ids)?.slice(0, 12);
  return ids ? { ids, current: raw.current === true } : undefined;
}

function sameAgeGroups(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups = value
    .map((group) => (Array.isArray(group) ? strings(group)?.slice(0, 8) : undefined))
    .filter((group): group is string[] => Boolean(group && group.length >= 2))
    .slice(0, 6);
  return groups.length > 0 ? groups : undefined;
}

function pendingLooks(value: unknown): PendingLook[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter(
      (item): item is PendingLook =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.words === "string" &&
        Boolean(item.words.trim()) &&
        typeof item.look === "string" &&
        Boolean(item.look.trim()),
    )
    .map((item) => ({
      words: item.words.trim().slice(0, 60),
      look: item.look.trim().slice(0, 400),
      ...(item.asked === true ? { asked: true } : {}),
    }))
    .slice(-12);
  return out.length > 0 ? out : undefined;
}

function sourceArtRefs(value: unknown): SourceArtRef[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const refs = value
    .filter(
      (item): item is SourceArtRef =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.blobId === "string" &&
        Boolean(item.blobId) &&
        typeof item.mimeType === "string" &&
        typeof item.createdAt === "number" &&
        Number.isFinite(item.createdAt),
    )
    .slice(0, 3);
  return refs.length > 0 ? refs : undefined;
}

function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

function generationReference(value: unknown): ArtStyleSelection["generationReference"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.imageUrl !== "string" ||
    typeof raw.storagePath !== "string" ||
    typeof raw.mimeType !== "string" ||
    typeof raw.updatedAt !== "number"
  ) return undefined;
  return {
    imageUrl: raw.imageUrl,
    storagePath: raw.storagePath,
    mimeType: raw.mimeType,
    updatedAt: raw.updatedAt,
  };
}

/** A stored art style, repaired field by field. Anything that isn't one reads as absent. */
function artStyleSelection(value: unknown): ArtStyleSelection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.presetId !== "string" && raw.presetId !== null) return undefined;
  return compact({
    presetId: raw.presetId,
    customDescription: typeof raw.customDescription === "string" ? raw.customDescription.slice(0, 2000) : undefined,
    origin: raw.origin === "preset" ? ("preset" as const) : raw.origin === "derived" ? ("derived" as const) : undefined,
    derivedFromName: typeof raw.derivedFromName === "string" ? raw.derivedFromName.slice(0, 120) : undefined,
    derivedFromNames: strings(raw.derivedFromNames)?.slice(0, 8),
    referenceArt: sourceArtRefs(raw.referenceArt),
    generationReference: generationReference(raw.generationReference),
    customStyle: parseCustomStyleRef(raw.customStyle),
  });
}

function retiredArtwork(value: unknown): RetiredArtwork | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const rows = (list: unknown) => (Array.isArray(list) ? list.slice(0, 40) : []);
  const cast = rows(raw.cast).flatMap((row): RetiredArtwork["cast"] => {
    if (!row || typeof row !== "object" || typeof (row as { id?: unknown }).id !== "string") return [];
    const item = row as Record<string, unknown>;
    const sourceArt = sourceArtRefs(item.sourceArt);
    if (!sourceArt) return [];
    const lookSource = LOOK_SOURCES.includes(item.lookSource as LookSource) ? (item.lookSource as LookSource) : undefined;
    return [
      compact({
        id: item.id as string,
        sourceArt,
        lookSource,
        lookFromArt: typeof item.lookFromArt === "string" ? item.lookFromArt.slice(0, 500) : undefined,
      }),
    ];
  });
  const anchors = rows(raw.anchors).flatMap((row): RetiredArtwork["anchors"] => {
    if (!row || typeof row !== "object" || typeof (row as { id?: unknown }).id !== "string") return [];
    const item = row as Record<string, unknown>;
    const sourceArt = sourceArtRefs(item.sourceArt);
    if (!sourceArt) return [];
    return [
      compact({
        id: item.id as string,
        sourceArt,
        lookFromArt: typeof item.lookFromArt === "string" ? item.lookFromArt.slice(0, 500) : undefined,
      }),
    ];
  });
  const staged = sourceArtRefs(raw.staged);
  if (cast.length === 0 && anchors.length === 0 && !staged) return undefined;
  return compact({ cast, anchors, staged });
}

/** A repaired copy of the stored state. Never throws, never returns undefined. */
export function normalizeStudioAuthoringState(input: unknown): StudioAuthoringState {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { version: 1 };
  const raw = input as Partial<StudioAuthoringState> & Record<string, unknown>;

  const storyRun =
    raw.storyRun &&
    typeof raw.storyRun === "object" &&
    typeof raw.storyRun.signature === "string" &&
    time(raw.storyRun.startedAt) &&
    ["running", "failed", "done"].includes(raw.storyRun.status)
      ? compact({
          signature: raw.storyRun.signature,
          startedAt: raw.storyRun.startedAt,
          status: raw.storyRun.status,
          error: typeof raw.storyRun.error === "string" ? raw.storyRun.error : undefined,
          translating: raw.storyRun.translating === true ? true : undefined,
        })
      : undefined;

  const cover =
    raw.cover && typeof raw.cover === "object"
      ? compact({
          subtitle: typeof raw.cover.subtitle === "string" ? raw.cover.subtitle : undefined,
          author: typeof raw.cover.author === "string" ? raw.cover.author : undefined,
          titleEdited: raw.cover.titleEdited === true ? true : undefined,
          confirmedAt: time(raw.cover.confirmedAt),
          painted: raw.cover.painted === true ? true : undefined,
          subtitleIdeas: strings(raw.cover.subtitleIdeas)?.slice(0, 3),
          fromStory: raw.cover.fromStory === true ? true : undefined,
        })
      : undefined;

  const extraction =
    raw.extraction &&
    typeof raw.extraction === "object" &&
    typeof raw.extraction.storyHash === "string" &&
    time(raw.extraction.at)
      ? {
          storyHash: raw.extraction.storyHash,
          at: raw.extraction.at,
          names: strings(raw.extraction.names) ?? [],
          unresolved: strings(raw.extraction.unresolved) ?? [],
        }
      : undefined;

  const drawBook =
    raw.drawBook &&
    typeof raw.drawBook === "object" &&
    time(raw.drawBook.startedAt) &&
    ["cast", "pages", "done"].includes(raw.drawBook.phase)
      ? compact({
          quoteId: typeof raw.drawBook.quoteId === "string" ? raw.drawBook.quoteId : undefined,
          startedAt: raw.drawBook.startedAt,
          phase: raw.drawBook.phase,
          jobId: typeof raw.drawBook.jobId === "string" ? raw.drawBook.jobId : undefined,
          error: typeof raw.drawBook.error === "string" ? raw.drawBook.error : undefined,
        })
      : undefined;

  const pendingAction =
    raw.pendingAction &&
    typeof raw.pendingAction === "object" &&
    ["portraits", "book", "redraw"].includes(raw.pendingAction.purpose) &&
    typeof raw.pendingAction.quoteId === "string" &&
    time(raw.pendingAction.at)
      ? {
          purpose: raw.pendingAction.purpose,
          quoteId: raw.pendingAction.quoteId,
          confirmed: raw.pendingAction.confirmed === true,
          at: raw.pendingAction.at,
        }
      : undefined;

  const freezeQuote = raw.pagesFreeze?.quote;
  const pagesFreeze =
    raw.pagesFreeze &&
    typeof raw.pagesFreeze === "object" &&
    time(raw.pagesFreeze.until) &&
    freezeQuote &&
    typeof freezeQuote === "object" &&
    typeof freezeQuote.id === "string" &&
    Array.isArray(freezeQuote.units) &&
    freezeQuote.units.length > 0 &&
    freezeQuote.byKey &&
    typeof freezeQuote.byKey === "object" &&
    typeof freezeQuote.maximumSparks === "number"
      ? { until: raw.pagesFreeze.until, quote: freezeQuote }
      : undefined;

  const portraits =
    raw.portraits && typeof raw.portraits === "object" && !Array.isArray(raw.portraits)
      ? Object.fromEntries(
          Object.entries(raw.portraits).filter(
            ([, tree]) => tree && typeof tree === "object" && "nodes" in (tree as object),
          ),
        )
      : undefined;
  const bookSetup =
    raw.bookSetup && typeof raw.bookSetup === "object"
      ? compact({
          formatConfirmedAt: time(raw.bookSetup.formatConfirmedAt),
          layoutConfirmedAt: time(raw.bookSetup.layoutConfirmedAt),
        })
      : undefined;

  return compact({
    version: 1 as const,
    entry: ENTRIES.includes(raw.entry as GuideEntry) ? raw.entry : undefined,
    sparksNoticeAt: time(raw.sparksNoticeAt),
    looksCheckedAt: time(raw.looksCheckedAt),
    portraits: portraits && Object.keys(portraits).length > 0 ? portraits : undefined,
    changeLog: normalizeChangeLog(raw.changeLog),
    styleSourceArt: sourceArtRefs(raw.styleSourceArt),
    styleSourceOnly: raw.styleSourceOnly === true ? true : undefined,
    saidFacts: strings(raw.saidFacts),
    skippedFacts: strings(raw.skippedFacts),
    askedFacts: strings(raw.askedFacts),
    answeredFacts: strings(raw.answeredFacts),
    briefAsked: strings(raw.briefAsked)?.slice(0, 40),
    briefOpen: typeof raw.briefOpen === "string" && raw.briefOpen ? raw.briefOpen.slice(0, 40) : undefined,
    briefStartAt: time(raw.briefStartAt),
    personAsks: strings(raw.personAsks)?.slice(-200),
    storyOwes: storyOwes(raw.storyOwes),
    pendingLooks: pendingLooks(raw.pendingLooks),
    looksDecided: strings(raw.looksDecided)?.slice(-100),
    lookFocus: typeof raw.lookFocus === "string" && raw.lookFocus ? raw.lookFocus.slice(0, 120) : undefined,
    styleBefore: artStyleSelection(raw.styleBefore),
    retiredArtwork: retiredArtwork(raw.retiredArtwork),
    removedNames: strings(raw.removedNames)?.slice(-50),
    chatLocale: typeof raw.chatLocale === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(raw.chatLocale) ? raw.chatLocale : undefined,
    ownComposer: raw.ownComposer === true ? true : undefined,
    manuscriptReadyAt: time(raw.manuscriptReadyAt),
    planRequestedFor: typeof raw.planRequestedFor === "string" && raw.planRequestedFor ? raw.planRequestedFor : undefined,
    planBasis: typeof raw.planBasis === "string" && raw.planBasis ? raw.planBasis.slice(0, 200) : undefined,
    planNotesAt: time(raw.planNotesAt),
    unlistedReadFor: typeof raw.unlistedReadFor === "string" && raw.unlistedReadFor ? raw.unlistedReadFor.slice(0, 40) : undefined,
    storyStoppedFor: typeof raw.storyStoppedFor === "string" && raw.storyStoppedFor ? raw.storyStoppedFor.slice(0, 40) : undefined,
    bookSetup:
      bookSetup && Object.keys(bookSetup).length > 0 ? bookSetup : undefined,
    sameAge: sameAgeGroups(raw.sameAge),
    languageSaid: raw.languageSaid === true ? true : undefined,
    storyRun,
    hardcover: HARDCOVER.includes(raw.hardcover as HardcoverDecision) ? raw.hardcover : undefined,
    textFit: TEXT_FIT.includes(raw.textFit as TextFitDecision) ? raw.textFit : undefined,
    fitPages: fitPagesOf(raw.fitPages),
    cover: cover && Object.keys(cover).length > 0 ? cover : undefined,
    extraction,
    drawBook,
    lockedAt: time(raw.lockedAt),
    pendingAction,
    pagesFreeze,
    seenAt: time(raw.seenAt),
    replaced: Array.isArray(raw.replaced)
      ? raw.replaced
          .filter((r): r is { at: number; fields: Record<string, unknown> } =>
            Boolean(r) && typeof r === "object" && typeof r.at === "number" && Boolean(r.fields) && typeof r.fields === "object",
          )
          .slice(0, 5)
      : undefined,
  });
}

/** The book's Chat state, repaired. */
export function authoringOf(project: Pick<Project, "authoringState">): StudioAuthoringState {
  return normalizeStudioAuthoringState(project.authoringState);
}

/** A copy of the book with part of its Chat state replaced. */
export function withAuthoring(
  project: Project,
  patch: Partial<Omit<StudioAuthoringState, "version">>,
): Project {
  return {
    ...project,
    authoringState: normalizeStudioAuthoringState({ ...authoringOf(project), ...patch }),
  };
}

/** Add ids to one of the fact lists without duplicates. */
export function withFactMarks(
  project: Project,
  key: "saidFacts" | "skippedFacts" | "askedFacts" | "answeredFacts",
  ids: readonly string[],
): Project {
  const current = authoringOf(project)[key] ?? [];
  const next = [...new Set([...current, ...ids])];
  if (next.length === current.length) return project;
  return withAuthoring(project, { [key]: next });
}

/** Whether the pages have started, which locks everything before them. */
export function pagesLocked(project: Pick<Project, "authoringState">): boolean {
  return authoringOf(project).lockedAt !== undefined;
}
