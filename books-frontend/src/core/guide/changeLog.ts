/**
 * What was asked of a picture, kept beside its versions so the reader can see
 * how a portrait or a page came to look the way it does.
 *
 * A version tree already says which pictures exist. It does not say why: "make
 * her hair yellow", "start over", a photo that was uploaded, a version chosen
 * again. Each of those is one entry here, keyed by the picture it is about. The
 * timeline (`pictureTimeline`) lays entries and versions side by side in the
 * order they happened, and ties each version to the requests that led to it.
 *
 * Pure data and pure functions. Stored in `StudioAuthoringState.changeLog` and
 * bounded, so a long book never outgrows its document.
 */
import type { Project } from "../types";
import { allVersions, type VersionNode, type VersionTree } from "../versioning";
import { authoringOf, withAuthoring } from "./projectState";
import type { GuideTarget } from "./target";

/** What kind of thing happened to the picture. */
export type ChangeKind =
  /** A change to the picture that is there ("make her hair yellow"). */
  | "change"
  /** A new picture asked for ("start over", "draw her again"). */
  | "new"
  /** A look noted before there was a picture to change. */
  | "look"
  /** "Surprise me": imagined from the story. */
  | "surprise"
  /** A photo of the person was given. */
  | "photo"
  /** A drawing of the person was given. */
  | "drawing"
  /** The reader described the person in their own words. */
  | "describe"
  /** An earlier (or later) version was chosen again. */
  | "chose";

export const CHANGE_KINDS: readonly ChangeKind[] = [
  "change",
  "new",
  "look",
  "surprise",
  "photo",
  "drawing",
  "describe",
  "chose",
];

export interface ChangeEntry {
  id: string;
  at: number;
  kind: ChangeKind;
  /** The reader's own words, when there were any. */
  text?: string;
  /** For `chose`: the version that was chosen. */
  versionId?: string;
}

/** Most entries kept per picture; the oldest go first. */
export const CHANGES_PER_PICTURE = 30;
/** Most pictures with a history; the least recently changed go first. */
export const PICTURES_WITH_CHANGES = 120;
const TEXT_MAX = 400;

/** The key a picture's entries are kept under. A cover and a page share the unit form. */
export function changeKey(target: GuideTarget): string {
  return target.kind === "person" ? `person:${target.castId}` : `unit:${target.unitId}`;
}

export function personChangeKey(castId: string): string {
  return `person:${castId}`;
}

export function unitChangeKey(unitId: string): string {
  return `unit:${unitId}`;
}

function entryId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** A stored log, repaired: unknown kinds, empty keys and overlong text go. */
export function normalizeChangeLog(raw: unknown): Record<string, ChangeEntry[]> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: [string, ChangeEntry[]][] = [];
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^(person|unit):.+/.test(key) || !Array.isArray(list)) continue;
    const entries = list
      .filter((entry): entry is ChangeEntry => {
        if (!entry || typeof entry !== "object") return false;
        const e = entry as Partial<ChangeEntry>;
        return (
          typeof e.id === "string" &&
          typeof e.at === "number" &&
          Number.isFinite(e.at) &&
          CHANGE_KINDS.includes(e.kind as ChangeKind)
        );
      })
      .map((entry) => {
        const text = typeof entry.text === "string" ? entry.text.trim().slice(0, TEXT_MAX) : "";
        return {
          id: entry.id,
          at: entry.at,
          kind: entry.kind,
          ...(text ? { text } : {}),
          ...(typeof entry.versionId === "string" && entry.versionId ? { versionId: entry.versionId } : {}),
        };
      })
      .sort((a, b) => a.at - b.at)
      .slice(-CHANGES_PER_PICTURE);
    if (entries.length > 0) out.push([key, entries]);
  }
  if (out.length === 0) return undefined;
  // Keep the pictures changed most recently.
  out.sort((a, b) => (b[1].at(-1)?.at ?? 0) - (a[1].at(-1)?.at ?? 0));
  return Object.fromEntries(out.slice(0, PICTURES_WITH_CHANGES));
}

/** The entries of one picture, oldest first. */
export function changesOf(project: Project, key: string): readonly ChangeEntry[] {
  return authoringOf(project).changeLog?.[key] ?? [];
}

/** A change and a new picture asked in the same words are the same request seen twice. */
const REDRAWS: ReadonlySet<ChangeKind> = new Set(["change", "new"]);

/** When the newest version of the picture under `key` was drawn, or 0. */
function latestVersionAt(project: Project, key: string): number {
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const tree =
    kind === "person" ? authoringOf(project).portraits?.[id] : project.illustrations?.[id];
  if (!tree) return 0;
  return Object.values(tree.nodes).reduce(
    (max, node) => Math.max(max, typeof node.content.createdAt === "number" ? node.content.createdAt : node.createdAt),
    0,
  );
}

/**
 * Add one entry to each of several pictures. The same words said twice with no
 * new picture in between (typed, then the priced button tapped, then the job
 * started) are kept once.
 */
export function withChanges(
  project: Project,
  keys: readonly string[],
  entry: { kind: ChangeKind; text?: string; versionId?: string; at?: number },
): Project {
  if (keys.length === 0) return project;
  const at = entry.at ?? Date.now();
  const text = entry.text?.trim().slice(0, TEXT_MAX) || undefined;
  const log = { ...(authoringOf(project).changeLog ?? {}) };
  let changed = false;
  for (const key of new Set(keys)) {
    const list = log[key] ?? [];
    const last = list.at(-1);
    if (
      last &&
      (last.kind === entry.kind || (REDRAWS.has(last.kind) && REDRAWS.has(entry.kind))) &&
      (last.text ?? "") === (text ?? "") &&
      (last.versionId ?? "") === (entry.versionId ?? "") &&
      (entry.kind === "chose" ? at - last.at < 60_000 : latestVersionAt(project, key) <= last.at)
    ) {
      continue;
    }
    log[key] = [
      ...list,
      {
        id: entryId(),
        at,
        kind: entry.kind,
        ...(text ? { text } : {}),
        ...(entry.versionId ? { versionId: entry.versionId } : {}),
      },
    ].slice(-CHANGES_PER_PICTURE);
    changed = true;
  }
  return changed ? withAuthoring(project, { changeLog: log }) : project;
}

// --- The timeline -----------------------------------------------------------

export interface TimelineVersion {
  type: "version";
  id: string;
  at: number;
  /** 1-based, in the order the versions were drawn. */
  number: number;
  blobId: string;
  /** The version in the book. */
  current: boolean;
  /** The newest version (it may not be the one in the book). */
  latest: boolean;
  /** The requests this version answered: those since the version before it. */
  answers: readonly ChangeEntry[];
}

export interface TimelineRequest {
  type: "request";
  id: string;
  at: number;
  entry: ChangeEntry;
  /** For `chose`: the number of the version chosen, when it still exists. */
  chosenNumber?: number;
  /** No version has come of it yet (and it is not a choice, which is done at once). */
  open: boolean;
}

export type TimelineItem = TimelineVersion | TimelineRequest;

/** Kinds that describe a picture to draw (a choice of version does not). */
const DRAWS: ReadonlySet<ChangeKind> = new Set(["change", "new", "look", "surprise", "photo", "drawing", "describe"]);

function treeOf(project: Project, target: GuideTarget): VersionTree<{ blobId: string; createdAt?: number }> | null {
  const tree =
    target.kind === "person"
      ? authoringOf(project).portraits?.[target.castId]
      : project.illustrations?.[target.unitId];
  return (tree as VersionTree<{ blobId: string; createdAt?: number }> | undefined) ?? null;
}

/** When a version was drawn: its picture's own time when it has one, else the node's. */
function drawnAt(node: VersionNode<{ blobId: string; createdAt?: number }>): number {
  return typeof node.content.createdAt === "number" ? node.content.createdAt : node.createdAt;
}

/**
 * A picture's history as one list, oldest first: the versions that were drawn
 * and what the reader asked for, in the order they happened. Each version
 * carries the requests it answered; a request with no version after it is open.
 */
export function pictureTimeline(project: Project, target: GuideTarget): TimelineItem[] {
  const tree = treeOf(project, target);
  const nodes = tree ? allVersions(tree) : [];
  const entries = changesOf(project, changeKey(target));
  const numberOf = new Map(nodes.map((node, index) => [node.id, index + 1]));

  const versions: TimelineVersion[] = nodes.map((node, index) => ({
    type: "version",
    id: node.id,
    at: drawnAt(node),
    number: index + 1,
    blobId: node.content.blobId,
    current: tree?.cursorId === node.id,
    latest: index === nodes.length - 1,
    answers: [],
  }));
  // Versions are ordered by when they were made; times can tie or run backwards
  // across devices, so a version is never placed before the one drawn before it.
  for (let i = 1; i < versions.length; i++) {
    if (versions[i]!.at < versions[i - 1]!.at) versions[i]!.at = versions[i - 1]!.at;
  }

  const requests: TimelineRequest[] = entries.map((entry) => ({
    type: "request",
    id: entry.id,
    at: entry.at,
    entry,
    ...(entry.kind === "chose" && entry.versionId && numberOf.has(entry.versionId)
      ? { chosenNumber: numberOf.get(entry.versionId) }
      : {}),
    open: false,
  }));

  // A version answers the drawing requests made after the version before it.
  let from = 0;
  for (const version of versions) {
    const answered = requests.filter(
      (request) => DRAWS.has(request.entry.kind) && request.at >= from && request.at <= version.at,
    );
    version.answers = answered.map((request) => request.entry);
    from = version.at;
  }
  for (const request of requests) {
    request.open = DRAWS.has(request.entry.kind) && request.at > from;
  }

  return [...versions, ...requests].sort((a, b) => {
    if (a.at !== b.at) return a.at - b.at;
    // At the same moment a request comes before the picture it led to.
    return a.type === b.type ? 0 : a.type === "request" ? -1 : 1;
  });
}

/** Whether a picture has anything to show in its history: two versions, or anything asked. */
export function hasPictureHistory(project: Project, target: GuideTarget): boolean {
  const tree = treeOf(project, target);
  if (tree && Object.keys(tree.nodes).length > 1) return true;
  return changesOf(project, changeKey(target)).length > 0;
}
