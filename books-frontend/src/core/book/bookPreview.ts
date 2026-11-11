/**
 * A read-only snapshot of a book for the admin Library.
 *
 * What an admin needs to "see" a book is small: its words, who is in it, the
 * current picture on each page, and — for the flip-through book — the design layer
 * those pages are drawn with (`bookView.ts`). This reads exactly that and nothing
 * else. In particular it never reads:
 *
 *   - version history (every earlier draft and render),
 *   - the story analysis or the share state,
 *   - one-use likeness photos (those live in a backend-only lane),
 *   - uploaded reference art or staged source drawings, which can be photographs
 *     of a child — they are not part of the finished book.
 *
 * The set of picture ids it returns ({@link bookPreviewBlobIds}) is also the
 * allow-list for the admin image endpoint, so a request for any other blob in the
 * owner's folder is refused rather than served.
 *
 * Pure and platform-agnostic: the backend builds it, the check script exercises it.
 */
import type { BookPreview, BookPreviewPage, BookPreviewPerson } from "../analytics/library";
import type { Anchor, Project } from "../types";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../types";
import type { VersionTree } from "../versioning";
import { bookViewBlobIds, buildBookView, cursorContent as cursorOf } from "./bookView";
import { coverLinesOf } from "./coverLines";
import { illustrationUnits } from "./units";

const MAX_STORY_CHARS = 30_000;
const MAX_PAGE_CHARS = 3_000;
const MAX_NAME_CHARS = 120;
const MAX_PEOPLE = 40;

const clip = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

/** The active node's content of a version tree, tolerating a half-written tree. */
function cursorContent<T>(tree: VersionTree<T> | undefined): T | undefined {
  return cursorOf(tree);
}

function anchorPortrait(anchors: Anchor[], castId: string): string | undefined {
  const anchor = anchors.find((a) => a.castId === castId);
  const image = cursorContent(anchor?.versions);
  return image?.thumbBlobId || image?.blobId || undefined;
}

function peopleOf(project: Project): BookPreviewPerson[] {
  const anchors = project.anchors ?? [];
  const portraits = project.authoringState?.portraits ?? {};
  const cast = project.config?.storyBrief?.cast ?? [];

  if (cast.length > 0) {
    return cast.slice(0, MAX_PEOPLE).map((member) => {
      const portraitBlobId =
        cursorContent(portraits[member.id])?.blobId || anchorPortrait(anchors, member.id);
      return {
        id: member.id,
        name: clip(member.name, MAX_NAME_CHARS),
        ...(member.role ? { role: clip(member.role, MAX_NAME_CHARS) } : {}),
        ...(member.species ? { species: clip(member.species, MAX_NAME_CHARS) } : {}),
        ...(typeof member.age === "number" ? { age: member.age } : {}),
        ...(portraitBlobId ? { portraitBlobId } : {}),
      };
    });
  }

  // Older books have no story brief: the characters the analysis found are the cast.
  return anchors
    .filter((a) => a.type === "character")
    .slice(0, MAX_PEOPLE)
    .map((a) => {
      const image = cursorContent(a.versions);
      const portraitBlobId = image?.thumbBlobId || image?.blobId;
      return {
        id: a.id,
        name: clip(a.name, MAX_NAME_CHARS),
        ...(typeof a.ageYears === "number" ? { age: a.ageYears } : {}),
        ...(portraitBlobId ? { portraitBlobId } : {}),
      };
    });
}

/**
 * The pages, plus whether the page plan could not be read at all. A book with no
 * plan yet is `{ pages: [], unreadable: false }`; one whose plan is in a shape this
 * code does not understand (an older version, or a half-written one) is
 * `unreadable`, so the viewer can say so instead of showing an empty book.
 */
function pagesOf(project: Project): { pages: BookPreviewPage[]; unreadable: boolean } {
  let units: ReturnType<typeof illustrationUnits>;
  try {
    units = illustrationUnits(project);
  } catch {
    return { pages: [], unreadable: true }; // must not stop an admin seeing the rest
  }
  let pageNumber = 0;
  const all = units.map((unit): BookPreviewPage => {
    const isFront = unit.id === COVER_FRONT_ID;
    const isBack = unit.id === COVER_BACK_ID;
    if (!isFront && !isBack) pageNumber += 1;
    return {
      id: unit.id,
      kind: isFront ? "front-cover" : isBack ? "back-cover" : "page",
      label: isFront ? "Front cover" : isBack ? "Back cover" : `Page ${pageNumber}`,
      text: clip(unit.text, MAX_PAGE_CHARS),
      blobId: cursorContent(project.illustrations?.[unit.id])?.blobId ?? null,
    };
  });
  // The units list puts both covers first (it is a drawing order). A reader expects
  // the book's own order: front cover, the pages, then the back cover.
  return {
    pages: [
      ...all.filter((p) => p.kind === "front-cover"),
      ...all.filter((p) => p.kind === "page"),
      ...all.filter((p) => p.kind === "back-cover"),
    ],
    unreadable: false,
  };
}

export function buildBookPreview(
  project: Project,
  context: { key: string; uid: string; savedAt: number },
): BookPreview {
  let lines = { title: "", subtitle: "", author: "" };
  try {
    lines = coverLinesOf(project);
  } catch {
    // Reads the screenplay's cursor; a half-written one must not stop the rest opening.
  }
  const plan = pagesOf(project);
  let view: Project | null = null;
  try {
    view = buildBookView(project);
  } catch {
    // The overview still opens; only the flip-through book is lost.
  }
  return {
    key: context.key,
    uid: context.uid,
    projectId: project.id,
    title: clip(project.title, MAX_NAME_CHARS * 2),
    subtitle: clip(lines.subtitle, MAX_NAME_CHARS * 2),
    author: clip(lines.author, MAX_NAME_CHARS),
    stage: String(project.stage ?? ""),
    language: project.config?.contentLocale ?? null,
    ageRangeId: project.config?.ageRangeId ?? null,
    artStyle: project.config?.artStyle?.presetId ?? null,
    createdAt: project.createdAt,
    savedAt: context.savedAt,
    // Whether it was bought is not in the book; the route settles it from payments.
    ordered: false,
    orderedAt: null,
    story: clip(project.config?.storyText, MAX_STORY_CHARS),
    cast: peopleOf(project),
    pages: plan.pages,
    ...(plan.unreadable ? { partial: true } : {}),
    ...(view && !plan.unreadable ? { view } : {}),
  };
}

/** A plain object — not null, not an array, not a string that happened to parse. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The preview of a stored book, or `null` when this viewer cannot show it.
 *
 * `null` means "saved in a form we do not understand" — the usual cause is a book
 * from before the current format. It is not "try again": the same copy will fail
 * the same way every time. That is told apart from a book that is merely
 * unfinished (no pages yet), which opens fine and shows what there is.
 *
 * A book whose page plan cannot be read still opens when there is something else to
 * read (its story or cast); the preview is then flagged `partial` so the viewer can
 * say pages are missing. When there is nothing at all to show, it is incompatible.
 */
export function previewOfStoredBook(
  project: unknown,
  context: { key: string; uid: string; savedAt: number },
): BookPreview | null {
  if (!isRecord(project)) return null;
  if (typeof project.id !== "string" || !project.id) return null;
  if (!isRecord(project.config)) return null;
  let preview: BookPreview;
  try {
    preview = buildBookPreview(project as unknown as Project, context);
  } catch {
    return null;
  }
  if (preview.partial && !preview.story && preview.cast.length === 0) return null;
  return preview;
}

/** Every picture id a preview shows — the only ones the image endpoint may serve. */
export function bookPreviewBlobIds(preview: BookPreview): Set<string> {
  const ids = new Set<string>();
  for (const person of preview.cast) if (person.portraitBlobId) ids.add(person.portraitBlobId);
  for (const page of preview.pages) if (page.blobId) ids.add(page.blobId);
  for (const id of bookViewBlobIds(preview.view)) ids.add(id);
  return ids;
}
