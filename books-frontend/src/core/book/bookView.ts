/**
 * The smallest copy of a book that can be drawn the way its owner sees it.
 *
 * The admin Library's "book view" renders pages with the same code the studio's
 * Book preview uses: the picture, plus the book's own design layer (text boxes in
 * the chosen fonts, shapes, placed images) laid out as facing spreads. That code
 * takes a `Project`, so this builds one — but only from what drawing needs.
 *
 * Kept out, on purpose:
 *   - version history: every picture and plan keeps only its CURRENT version,
 *   - art-direction prompts, continuity notes and wardrobe (never printed),
 *   - the story analysis, cast sheets, likeness photos and reference art,
 *   - the Chat's state, except the cover's subtitle and author lines,
 *   - design for pages that are no longer in the book (recently removed pages).
 *
 * Every picture it names is returned by {@link bookViewBlobIds}; that set is part
 * of the allow-list for the admin image endpoint, so nothing outside the book's
 * own pages can be requested through it.
 *
 * Pure and platform-agnostic: the backend builds it, the check script exercises it.
 */
import type {
  BakedCoverText,
  BookConfig,
  BookDesign,
  CoverSpec,
  IllustrationImage,
  PageDesign,
  Project,
  ScreenplayDoc,
  ScreenplaySpread,
} from "../types";
import { COVER_BACK_ID, COVER_FRONT_ID, createDefaultConfig } from "../types";
import { authoringOf } from "../guide/projectState";
import { getCursor, type VersionTree } from "../versioning";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The active node's content of a version tree, tolerating a half-written tree. */
export function cursorContent<T>(tree: VersionTree<T> | undefined): T | undefined {
  if (!tree?.nodes || !tree.cursorId) return undefined;
  try {
    return getCursor(tree)?.content;
  } catch {
    return undefined;
  }
}

/** A tree holding only one version, so `getCursor` works and history does not travel. */
function onlyVersion<T>(content: T): VersionTree<T> {
  const id = "current";
  return {
    nodes: { [id]: { id, parentId: null, content, createdAt: 0, seq: 0 } },
    rootId: id,
    cursorId: id,
    nextSeq: 1,
  };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Only the fields drawing needs; the art-direction prompt is replaced by nothing. */
function viewSpread(s: ScreenplaySpread): ScreenplaySpread {
  return {
    id: String(s.id),
    kind: s.kind === "spread" ? "spread" : "single",
    text: text(s.text),
    illustration: "",
    layoutNote: "",
    anchorIds: [],
    ...(s.wordless ? { wordless: true } : {}),
    ...(s.placeholder ? { placeholder: true } : {}),
    ...(s.blankCanvas ? { blankCanvas: true } : {}),
    ...(s.completion ? { completion: s.completion } : {}),
    ...(s.textMode ? { textMode: s.textMode } : {}),
  };
}

function viewCover(cover: CoverSpec | undefined): CoverSpec | undefined {
  if (!isRecord(cover)) return undefined;
  return {
    illustration: "",
    anchorIds: [],
    ...(typeof cover.title === "string" ? { title: cover.title } : {}),
    ...(typeof cover.subtitle === "string" ? { subtitle: cover.subtitle } : {}),
    ...(typeof cover.author === "string" ? { author: cover.author } : {}),
    ...(cover.bakeText ? { bakeText: true } : {}),
  };
}

function viewDoc(doc: ScreenplayDoc): ScreenplayDoc {
  const front = viewCover(doc.frontCover);
  const back = viewCover(doc.backCover);
  return {
    notes: "",
    spreads: doc.spreads.filter(isRecord).map(viewSpread),
    ...(front ? { frontCover: front } : {}),
    ...(back ? { backCover: back } : {}),
  };
}

/** The book's physical and layout choices. Everything else stays at its default. */
function viewConfig(config: BookConfig | undefined): BookConfig {
  const base = createDefaultConfig(config?.contentLocale);
  if (!isRecord(config)) return base;
  const pick = <K extends keyof BookConfig>(key: K): Partial<BookConfig> =>
    config[key] !== undefined && config[key] !== null ? { [key]: config[key] } : {};
  return {
    ...base,
    ...pick("productSku"),
    ...pick("bookSize"),
    ...pick("ageRangeId"),
    ...pick("readingModeId"),
    ...pick("layoutId"),
    ...pick("compositionMode"),
    ...pick("graphicsDensity"),
    ...pick("spreadUsage"),
    ...pick("textHandling"),
    ...pick("textPlacement"),
    // Not `artStyle`: it can carry the reader's uploaded reference art.
  };
}

function viewPicture(art: IllustrationImage | undefined): IllustrationImage | null {
  if (!isRecord(art) || typeof art.blobId !== "string" || !art.blobId) return null;
  const baked = isRecord(art.bakedText) ? (art.bakedText as BakedCoverText) : undefined;
  return {
    blobId: art.blobId,
    mimeType: text(art.mimeType),
    ...(art.textMode ? { textMode: art.textMode } : {}),
    ...(baked ? { bakedText: baked } : {}),
  };
}

/**
 * The book as the drawing code wants it, or `null` when it has no readable page
 * plan (then there is nothing to flip through, and the caller falls back to the
 * plain overview).
 */
export function buildBookView(project: Project): Project | null {
  const doc = cursorContent(project.screenplay);
  if (!isRecord(doc) || !Array.isArray(doc.spreads)) return null;

  const screenplay = viewDoc(doc);
  const pageIds = new Set<string>([
    ...(screenplay.frontCover ? [COVER_FRONT_ID] : []),
    ...(screenplay.backCover ? [COVER_BACK_ID] : []),
    ...screenplay.spreads.filter((s) => !s.placeholder).map((s) => s.id),
  ]);

  const illustrations: Record<string, VersionTree<IllustrationImage>> = {};
  for (const id of pageIds) {
    const picture = viewPicture(cursorContent(project.illustrations?.[id]));
    if (picture) illustrations[id] = onlyVersion(picture);
  }

  let design: BookDesign | undefined;
  if (isRecord(project.design) && isRecord(project.design.pages)) {
    const pages: Record<string, PageDesign> = {};
    for (const [id, page] of Object.entries(project.design.pages)) {
      if (pageIds.has(id) && isRecord(page) && Array.isArray(page.textBoxes)) pages[id] = page;
    }
    design = { ...project.design, pages };
  }

  const cover = authoringOf(project).cover;
  const stage = project.stage === "setup" ? "setup" : "studio";
  return {
    id: text(project.id),
    title: text(project.title),
    createdAt: Number(project.createdAt) || 0,
    updatedAt: Number(project.updatedAt) || 0,
    stage,
    furthestStage: project.furthestStage ?? stage,
    config: viewConfig(project.config),
    screenplay: onlyVersion(screenplay),
    illustrations,
    ...(design ? { design } : {}),
    ...(cover
      ? {
          authoringState: {
            version: 1,
            cover: {
              ...(cover.subtitle !== undefined ? { subtitle: cover.subtitle } : {}),
              ...(cover.author !== undefined ? { author: cover.author } : {}),
              ...(cover.painted ? { painted: true } : {}),
            },
          },
        }
      : {}),
  };
}

/** Every picture the book view draws: page art, and images placed on a page. */
export function bookViewBlobIds(view: Project | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!view) return ids;
  for (const tree of Object.values(view.illustrations ?? {})) {
    const blobId = cursorContent(tree)?.blobId;
    if (blobId) ids.add(blobId);
  }
  for (const page of Object.values(view.design?.pages ?? {})) {
    for (const image of page.images ?? []) {
      if (image.kind === "asset" && image.blobId) ids.add(image.blobId);
    }
  }
  return ids;
}
