/**
 * Builds the list of designable pages from a project and seeds default text
 * boxes/typography for the Final Design editor.
 *
 * Placement is never decided here: every rectangle comes from the active
 * layout's plan (`core/book/pageLayout`), which is the same plan the
 * illustration prompt is compiled from. This module only decides *what* text
 * goes into a slot and how a page is re-laid-out when the layout changes.
 */
import { readingFloorPct, registerOverflowMeasure } from "../../core/book/pageOverflow";
import { isLayoutOwned, languageShape } from "../../core/book/languageLayout";
import { bookProductForConfig } from "../../core/book";
import { planPageLayout } from "../../core/book/pageLayout";
import type { LayoutPlan, PageSide, ResolvedSlot } from "../../core/book/layouts";
import { getBookLayout } from "../../core/book/layouts";
import { paginate } from "../../core/pipeline/pagination";
import { storyBoxOf } from "../../core/book/storyBox";
import { registerStoryBoxEnsurer } from "../../core/book/storyBoxEnsurer";
import { getCursor } from "../../core/versioning";
import {
  COVER_BACK_ID,
  COVER_FRONT_ID,
  DESIGN_VERSION,
  type BookDesign,
  type CoverSpec,
  type ImageElement,
  type NormRect,
  type PageDesign,
  type Project,
  type SharedTextStyle,
  type SharedTextStyleKey,
  type TextBox,
} from "../../core/types";
import { pictureRectFor, withSharedTextStyle, wordParagraphs } from "../../core/design";
import { artCarriesLettering, coverLinesOf, frontCoverArt } from "../../core/book/coverLines";
import { coverOverlayTitleAt } from "../../core/book/coverConcepts";
import type { BookLanguagesConfig } from "../../core/config/bookLanguages";
import { getBookLanguage } from "../../core/config/bookLanguages";
import type { LayoutsConfig } from "../../core/config/layouts";
import { resolveLayoutComposition, resolveTextWidth } from "../../core/config/layouts";
import {
  defaultBodyFontSeedPt,
  type TypographyConfig,
} from "../../core/config/typography";
import { defaultFontForAge, getFont } from "../typography/fonts";
import { getPreset } from "./presets";
import { boxOverflows, fitBoxHeightPct, fitFontSizePctToBoxHeight } from "./textFit";

export interface DesignPage {
  id: string;
  label: string;
  /** Aspect ratio width/height of the page surface. */
  aspect: number;
  /** Illustration blob (if generated). */
  blobId?: string;
  /** Seeding info. */
  seedText: string;
  seedTitle?: string;
  seedSubtitle?: string;
  seedAuthor?: string;
  layoutNote: string;
  isCover: boolean;
  /** Cover-only: the art carries the cover's words, so the text layer stands aside. */
  bakeText?: boolean;
  /** Front cover only: where its cover design puts an editable title. */
  titleAt?: "top" | "bottom";
  /** Physical side this page sits on (which side's layout slots apply). */
  outerSide: PageSide;
  /** The active layout's resolved plan for this page. */
  plan: LayoutPlan;
  /**
   * Picture size on this page, as a share of the page (the admin's "picture
   * size"). Unset means full size — covers, and callers with no config.
   */
  pictureScale?: number;
  /** Width of a new story text box as a share of its slot (admin setting). */
  textWidth?: number;
}

function uid(prefix = "tb"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function blobFor(project: Project, id: string): string | undefined {
  const tree = project.illustrations?.[id];
  return tree ? getCursor(tree).content.blobId : undefined;
}

/** All pages that can be designed, in reading order (covers + content pages). */
/** "Page 7", or "Pages 8–9" for the two leaves a spread occupies. */
function pageLabel(pageNumbers: number[] | undefined): string {
  if (!pageNumbers || pageNumbers.length === 0) return "Page";
  if (pageNumbers.length === 1) return `Page ${pageNumbers[0]}`;
  return `Pages ${pageNumbers[0]}–${pageNumbers[pageNumbers.length - 1]}`;
}

export function buildDesignPages(
  project: Project,
  layoutsConfig?: LayoutsConfig | null,
): DesignPage[] {
  const aspect = bookProductForConfig(project.config).aspect;
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const pages: DesignPage[] = [];

  // Physical side per content spread (recto = odd page number = right edge).
  const pageMap = doc ? paginate(doc).pageMap : new Map<string, number[]>();
  const sideOf = (s: { id: string; kind: "single" | "spread" }): PageSide => {
    if (s.kind === "spread") return "spread";
    const nums = pageMap.get(s.id);
    return nums && nums[0] % 2 === 1 ? "right" : "left";
  };

  if (doc?.frontCover) pages.push(frontCoverPage(project, doc.frontCover, aspect, layoutsConfig));
  if (doc) {
    doc.spreads.forEach((s) => {
      if (s.placeholder) return;
      const side = sideOf(s);
      const plan = planPageLayout(project, {
        side,
        textLength: s.text.length,
        layoutsConfig,
        // A picture-only page keeps no room for words.
        wordless: !s.text.trim() && !s.blankCanvas,
      });
      pages.push({
        id: s.id,
        // The PHYSICAL page number, not the position in the spread list. They
        // diverge as soon as the book has a double-page spread (two leaves) or
        // a pagination filler (a leaf with no design page), and this label is
        // what a print warning tells the reader to go and look at.
        label: pageLabel(pageMap.get(s.id)),
        aspect: s.kind === "spread" ? aspect * 2 : aspect,
        blobId: blobFor(project, s.id),
        seedText: s.text,
        layoutNote: s.layoutNote,
        isCover: false,
        outerSide: side,
        plan,
        // Admin policy for interior pages; covers keep full-size art.
        pictureScale: resolveLayoutComposition(layoutsConfig).pictureScale,
        textWidth: resolveTextWidth(layoutsConfig, plan.layoutId),
      });
    });
  }
  if (doc?.backCover) {
    pages.push(coverPage(project, COVER_BACK_ID, "Back cover", aspect, doc.backCover, layoutsConfig));
  }
  return pages;
}

/**
 * The front cover's words come from {@link coverLinesOf}, and whether the text
 * layer stands aside follows the artwork actually there — so a cover that fell
 * back to a plain drawing shows its words as text.
 */
function frontCoverPage(
  project: Project,
  spec: CoverSpec,
  aspect: number,
  layoutsConfig?: LayoutsConfig | null,
): DesignPage {
  const lines = coverLinesOf(project);
  const page = coverPage(project, COVER_FRONT_ID, "Front cover", aspect, spec, layoutsConfig);
  return {
    ...page,
    seedTitle: lines.title,
    seedSubtitle: lines.subtitle,
    seedAuthor: lines.author,
    bakeText: frontArtCarriesWords(project, spec),
  };
}

function frontArtCarriesWords(project: Project, spec?: CoverSpec): boolean {
  const art = frontCoverArt(project);
  if (!art?.blobId) return false;
  // Covers drawn before the words were recorded carry them when the spec asked.
  return artCarriesLettering(art) || (art.textMode === "in-image" && !art.bakedText && Boolean(spec?.bakeText));
}

function coverPage(
  project: Project,
  id: string,
  label: string,
  aspect: number,
  spec: CoverSpec,
  layoutsConfig?: LayoutsConfig | null,
): DesignPage {
  // Front cover sits on the right (recto); back cover on the left (verso).
  const side: PageSide = id === COVER_FRONT_ID ? "right" : "left";
  return {
    id,
    label,
    aspect,
    blobId: blobFor(project, id),
    seedText: "",
    seedTitle: spec.title,
    seedSubtitle: spec.subtitle,
    layoutNote: spec.illustration,
    isCover: true,
    bakeText: Boolean(spec.bakeText && (spec.title ?? "").trim()),
    ...(id === COVER_FRONT_ID ? { titleAt: coverOverlayTitleAt(spec.design) } : {}),
    outerSide: side,
    plan: planPageLayout(project, { side, isCover: true, layoutsConfig }),
  };
}

/**
 * Default framing for a page's full-bleed illustration before the user has
 * manually repositioned it. Covers bias the crop toward the TOP: the generated
 * cover art is often taller than the trim, and a centred `object-fit: cover`
 * would then shave the top edge — exactly where a baked-in title lives. Content
 * pages keep the neutral centre crop.
 */
export function defaultIllustrationFocus(
  page: Pick<DesignPage, "isCover">,
): { x: number; y: number } | undefined {
  return page.isCover ? { x: 0.5, y: 0 } : undefined;
}

export function defaultDesign(
  project: Project,
  languages?: BookLanguagesConfig | null,
  typography?: TypographyConfig | null,
): BookDesign {
  const { family } = defaultFontForAge(
    project.config.ageRangeId,
    project.config.contentLocale,
    languages,
  );
  const trim = bookProductForConfig(project.config).trim;
  // The size the parent chose so the words fit their pages, else the age group's.
  const seedPt =
    project.config.textSizePt ??
    defaultBodyFontSeedPt({
      ageRangeId: project.config.ageRangeId,
      readingModeId: project.config.readingModeId,
      trim,
      config: typography,
    });
  // Design geometry is normalized to page height, but the initial reading size
  // is physical: the same point size must survive every offered trim.
  const sizePct = seedPt / (trim.heightIn * 72);
  const language = getBookLanguage(project.config.contentLocale);
  const titleFontId = languages?.overrides[language.id]?.defaultTitleFontId;
  const titleFamily = titleFontId ? getFont(titleFontId)?.family : undefined;
  return {
    version: DESIGN_VERSION,
    defaultFontFamily: family,
    ...(titleFamily ? { defaultTitleFontFamily: titleFamily } : {}),
    defaultFontSizePct: sizePct,
    printSettings: { bleedMode: "fit" },
    pages: {},
  };
}

function makeTextBox(input: {
  rect: NormRect;
  text: string;
  family: string;
  sizePct: number;
  presetId: string;
  z: number;
  slotId?: string;
  role?: TextBox["role"];
  align?: TextBox["align"];
  vAlign?: TextBox["vAlign"];
  name?: string;
  sharedStyle?: SharedTextStyle;
}): TextBox {
  const preset = getPreset(input.presetId);
  const box: TextBox = {
    id: uid(),
    rect: input.rect,
    z: input.z,
    presetId: input.presetId,
    fontFamily: input.family,
    fontSizePct: input.sizePct,
    color: preset.defaults.text,
    align: input.align ?? "center",
    vAlign: input.vAlign ?? "center",
    lineHeight: 1.25,
    paragraphs: wordParagraphs(input.text),
    fill: preset.defaults.fill,
    stroke: preset.defaults.stroke,
    padding: preset.padding,
    autoFit: true,
    ...(input.slotId ? { slotId: input.slotId } : {}),
    ...(input.role ? { role: input.role } : {}),
    ...(input.name ? { name: input.name } : {}),
  };
  return input.sharedStyle ? withSharedTextStyle(box, input.sharedStyle) : box;
}

function sharedStyle(
  design: BookDesign,
  key: SharedTextStyleKey,
): SharedTextStyle | undefined {
  return design.sharedTextStyles?.[key];
}

/**
 * Size a generated box to its wrapped text while keeping it positioned inside
 * the layout slot that reserved space for it. The slot itself remains
 * full-height for illustration prompting; only the editor's interactive box
 * hugs the words.
 */
function hugTextInRect(
  box: TextBox,
  container: NormRect,
  pageAspect: number,
  /** Share of the container's width the box takes, centred in it. */
  widthShare = 1,
): TextBox {
  const share = Number.isFinite(widthShare) ? Math.min(1, Math.max(0.1, widthShare)) : 1;
  const w = container.w * share;
  const x = container.x + (container.w - w) / 2;
  const narrowed: TextBox = { ...box, rect: { ...box.rect, x, w } };
  const h = Math.min(container.h, fitBoxHeightPct(narrowed, pageAspect));
  const y =
    box.vAlign === "top"
      ? container.y
      : box.vAlign === "bottom"
        ? container.y + container.h - h
        : container.y + (container.h - h) / 2;
  return {
    ...box,
    rect: { x, y, w, h },
    autoHeight: true,
    autoFit: false,
  };
}

/**
 * Where an auto-height box sits once it is `h` tall. A story box in its
 * layout slot grows inside the slot and never past it: the slot is the room
 * the page left for the words, and above it is the picture. Words that need
 * more stay in the slot, where the editor shows them as overflowing, instead of
 * the box creeping over the art. Any other box (or one the reader placed
 * themselves) grows where it stands.
 */
export function autoHeightRect(box: TextBox, h: number, page: Pick<DesignPage, "plan"> | undefined): NormRect {
  const slot =
    box.role === "story-body" && !box.placedByReader && box.slotId
      ? page?.plan.slots.find((s) => s.id === box.slotId)
      : undefined;
  if (!slot) return { ...box.rect, h, y: Math.max(0, Math.min(1 - h, box.rect.y)) };
  const area = slot.pageRect;
  const height = Math.min(h, area.h);
  const y =
    box.vAlign === "top"
      ? area.y
      : box.vAlign === "bottom"
        ? area.y + area.h - height
        : area.y + (area.h - height) / 2;
  return { ...box.rect, h: height, y };
}

/**
 * The illustration element for a plan that places art beside the text.
 *
 * Full-bleed pages need none: the page surface draws the illustration behind
 * everything by default. Inset art has to become a real placed element so it
 * occupies exactly the rectangle the image was generated for, leaving the page
 * background visible where the text sits.
 */
function insetIllustration(plan: LayoutPlan, z: number, pictureScale = 1): ImageElement | null {
  if (plan.mode !== "inset-art") return null;
  return {
    id: uid("im"),
    kind: "illustration",
    rect: pictureRectFor("", plan.artRect, pictureScale),
    z,
    fit: "cover",
    name: "Illustration",
  };
}

/** The text a slot is fed, given the page it sits on. */
function textForSlot(slot: ResolvedSlot, page: DesignPage): string {
  switch (slot.source) {
    case "book-title":
      return page.seedTitle ?? "";
    case "book-subtitle":
      return page.seedSubtitle ?? "";
    case "spread-text":
    default:
      return page.seedText;
  }
}

const COVER_ROLES = new Set<TextBox["role"]>(["book-title", "book-subtitle", "book-author"]);

/**
 * Where a cover's seeded title and subtitle go. A design that keeps the top of
 * the picture busy sets them low, the subtitle as a small line above the title.
 */
function coverTitleRects(page: Pick<DesignPage, "titleAt">): { title: NormRect; subtitle: NormRect } {
  return page.titleAt === "bottom"
    ? { title: { x: 0.1, y: 0.64, w: 0.8, h: 0.18 }, subtitle: { x: 0.15, y: 0.54, w: 0.7, h: 0.1 } }
    : { title: { x: 0.1, y: 0.08, w: 0.8, h: 0.2 }, subtitle: { x: 0.15, y: 0.3, w: 0.7, h: 0.12 } };
}

function authorBox(design: BookDesign, text: string, z: number): TextBox {
  const box = makeTextBox({
    rect: { x: 0.15, y: 0.84, w: 0.7, h: 0.08 },
    text,
    family: design.defaultFontFamily,
    sizePct: design.defaultFontSizePct * 0.8,
    presetId: "shadowed",
    z,
    sharedStyle: sharedStyle(design, "book-author"),
  });
  box.role = "book-author";
  return box;
}

/**
 * A text box for the line under the title, or the author line, for a cover that has none yet: the first time
 * the reader writes one, it appears on the cover where it would have been seeded.
 */
export function coverLineBox(design: BookDesign, role: "book-subtitle" | "book-author", text: string, z: number): TextBox {
  if (role === "book-author") return authorBox(design, text, z);
  const box = makeTextBox({
    rect: { x: 0.15, y: 0.3, w: 0.7, h: 0.12 },
    text,
    family: design.defaultFontFamily,
    sizePct: design.defaultFontSizePct,
    presetId: "shadowed",
    z,
    sharedStyle: sharedStyle(design, "book-subtitle"),
  });
  box.role = "book-subtitle";
  return box;
}

/**
 * Toggle baked cover text on an existing page design. Role-owned overlays are
 * hidden rather than deleted so typography, color, placement, and current text
 * survive a round trip through "paint title into illustration".
 */
export function applyCoverBakeText(
  design: BookDesign,
  page: DesignPage,
  pageDesign: PageDesign,
  bakeText: boolean,
): PageDesign {
  if (bakeText) {
    return {
      ...pageDesign,
      textBoxes: pageDesign.textBoxes.map((b) => (COVER_ROLES.has(b.role) ? { ...b, hidden: true } : b)),
    };
  }

  const boxes = pageDesign.textBoxes.map((b) => (COVER_ROLES.has(b.role) ? { ...b, hidden: false } : b));
  let nextZ = Math.max(0, ...boxes.map((b) => b.z)) + 1;

  if (!boxes.some((b) => b.role === "book-title") && page.seedTitle?.trim()) {
    const titleBox = makeTextBox({
      rect: coverTitleRects(page).title,
      text: page.seedTitle,
      family: design.defaultTitleFontFamily ?? design.defaultFontFamily,
      sizePct: Math.min(0.13, design.defaultFontSizePct * 1.7),
      presetId: "shadowed",
      z: nextZ++,
      sharedStyle: sharedStyle(
        design,
        page.id === COVER_FRONT_ID ? "book-title" : "custom-cover",
      ),
    });
    if (page.id === COVER_FRONT_ID) titleBox.role = "book-title";
    boxes.push(titleBox);
  }

  if (!boxes.some((b) => b.role === "book-subtitle") && page.seedSubtitle?.trim()) {
    const subtitleBox = makeTextBox({
      rect: coverTitleRects(page).subtitle,
      text: page.seedSubtitle,
      family: design.defaultFontFamily,
      sizePct: design.defaultFontSizePct,
      presetId: "shadowed",
      z: nextZ++,
      sharedStyle: sharedStyle(design, "book-subtitle"),
    });
    subtitleBox.role = "book-subtitle";
    boxes.push(subtitleBox);
  }

  if (page.id === COVER_FRONT_ID && !boxes.some((b) => b.role === "book-author") && page.seedAuthor?.trim()) {
    boxes.push(authorBox(design, page.seedAuthor, nextZ++));
  }

  return { ...pageDesign, textBoxes: boxes };
}

/**
 * Match the front cover's text layer to its current artwork, once per new
 * artwork: hidden when the art carries the words, shown (and filled in) when
 * it does not. Pages seeded before this was tracked are only stamped, so a
 * layer someone arranged by hand is never rearranged for them.
 */
export function reconcileCoverLettering(project: Project): Project {
  const design = project.design;
  const pageDesign = design?.pages[COVER_FRONT_ID];
  if (!design || !pageDesign) return project;
  const art = frontCoverArt(project)?.blobId ?? "";
  if (pageDesign.letteringFor === art) return project;
  const spec = project.screenplay ? getCursor(project.screenplay).content.frontCover : undefined;
  let next: PageDesign = { ...pageDesign, letteringFor: art };
  if (pageDesign.letteringFor !== undefined && spec) {
    const aspect = bookProductForConfig(project.config).aspect;
    const page = frontCoverPage(project, spec, aspect);
    next = { ...applyCoverBakeText(design, page, pageDesign, Boolean(page.bakeText)), letteringFor: art };
  }
  return { ...project, design: { ...design, pages: { ...design.pages, [COVER_FRONT_ID]: next } } };
}

/**
 * Returns a seeded PageDesign for a page (used the first time it's opened). Only
 * seeds boxes for pages with overlay text or cover titles.
 */
export function seedPageDesign(design: BookDesign, page: DesignPage): PageDesign {
  const existing = design.pages[page.id];
  if (existing) return existing;

  const boxes: TextBox[] = [];
  // Baked-text covers carry their title/subtitle in the artwork itself, so no
  // overlay text boxes are seeded (that would double up the text).
  if (page.isCover && !page.bakeText) {
    if (page.seedTitle) {
      const titleBox = makeTextBox({
        rect: coverTitleRects(page).title,
        text: page.seedTitle,
        family: design.defaultTitleFontFamily ?? design.defaultFontFamily,
        sizePct: Math.min(0.13, design.defaultFontSizePct * 1.7),
        presetId: "shadowed",
        z: 1,
        sharedStyle: sharedStyle(
          design,
          page.id === COVER_FRONT_ID ? "book-title" : "custom-cover",
        ),
      });
      // Front-cover title stays linked to the project / story title.
      if (page.id === COVER_FRONT_ID) titleBox.role = "book-title";
      boxes.push(titleBox);
    }
    if (page.seedSubtitle) {
      const subtitleBox = makeTextBox({
        rect: coverTitleRects(page).subtitle,
        text: page.seedSubtitle,
        family: design.defaultFontFamily,
        sizePct: design.defaultFontSizePct,
        presetId: "shadowed",
        z: 2,
        sharedStyle: sharedStyle(design, "book-subtitle"),
      });
      // Tagged so toggling baked cover text can remove exactly the seeded
      // title/subtitle without touching any boxes the user added themselves.
      subtitleBox.role = "book-subtitle";
      boxes.push(subtitleBox);
    }
    if (page.id === COVER_FRONT_ID && page.seedAuthor?.trim()) boxes.push(authorBox(design, page.seedAuthor, 3));
  } else if (!page.isCover) {
    // One box per text slot in the active layout's plan for this page.
    page.plan.slots
      .filter((slot) => slot.role === "text")
      .forEach((slot, i) => {
        const text = textForSlot(slot, page);
        if (!text.trim()) return;
        const box = makeTextBox({
          rect: slot.pageRect,
          text,
          family: design.defaultFontFamily,
          sizePct: bodySizePct(design),
          presetId: slot.presetId ?? "plain",
          z: i + 1,
          slotId: slot.id,
          role: "story-body",
          align: slot.align,
          vAlign: slot.vAlign,
          name: slot.label,
          sharedStyle: sharedStyle(design, "story-body"),
        });
        boxes.push(hugTextInRect(box, slot.pageRect, page.aspect, page.textWidth));
      });
  }
  const art = page.isCover
    ? null
    : insetIllustration(page.plan, 0, page.pictureScale);
  return {
    textBoxes: boxes,
    ...(page.id === COVER_FRONT_ID ? { letteringFor: page.blobId ?? "" } : {}),
    layoutId: page.plan.layoutId,
    compositionMode: page.plan.mode,
    ...(page.plan.textBand ? { textBand: page.plan.textBand } : {}),
    ...(art ? { images: [art] } : {}),
    ...((page.plan.background ?? design.defaultPageBackground)
      ? { background: page.plan.background ?? { ...design.defaultPageBackground } }
      : {}),
  };
}

/**
 * Re-apply the active layout to an already-seeded page.
 *
 * Layout-owned boxes (those carrying a `slotId`) move to their slot's new
 * rectangle and pick up its styling; boxes the user added have no `slotId` and
 * are left exactly where they are. A slot with no box yet — because the layout
 * gained one — is seeded, and a box whose slot no longer exists is kept in
 * place rather than deleted, so nothing a reader wrote can silently vanish.
 */
export function relayoutPageDesign(
  design: BookDesign,
  page: DesignPage,
  pageDesign: PageDesign,
): PageDesign {
  if (page.isCover) return pageDesign;
  const slots = new Map(
    page.plan.slots.filter((s) => s.role === "text").map((s) => [s.id, s] as const),
  );
  const seen = new Set<string>();

  // A language layout's own boxes follow its area: the box the layout added
  // beside the slot's goes, and the page-words gate arranges the languages
  // again in the slot's new rectangle (`core/book/languageLayout.ts`).
  const mark = pageDesign.languageLayout;
  const layoutBox = mark ? pageDesign.textBoxes.find((box) => box.slotId && slots.has(box.slotId)) : undefined;
  const languageArea = layoutBox ? slots.get(layoutBox.slotId!)!.pageRect : undefined;
  const ownTextBoxes =
    mark && languageArea && isLayoutOwned(pageDesign)
      ? pageDesign.textBoxes.filter((box) => box.slotId || !box.id.endsWith("-more"))
      : pageDesign.textBoxes;
  const textBoxes = ownTextBoxes.map((box) => {
    if (!box.slotId) return box;
    const slot = slots.get(box.slotId);
    if (!slot) return box;
    seen.add(slot.id);
    const preset = getPreset(slot.presetId ?? box.presetId);
    const laidOut = {
      ...box,
      rect: slot.pageRect,
      presetId: slot.presetId ?? box.presetId,
      align: slot.align ?? box.align,
      vAlign: slot.vAlign ?? box.vAlign,
      color: preset.defaults.text,
      fill: preset.defaults.fill,
      stroke: preset.defaults.stroke,
      padding: preset.padding,
    };
    // Preserve fixed-height behavior after an explicit manual resize
    // (autoHeight === false). Generated and legacy untouched boxes hug content.
    const styled = design.sharedTextStyles?.["story-body"]
      ? withSharedTextStyle(laidOut, design.sharedTextStyles["story-body"])
      : laidOut;
    return box.autoHeight === false
      ? styled
      : hugTextInRect(styled, slot.pageRect, page.aspect, page.textWidth);
  });

  // A new box goes above everything on the page, pictures included, so its words can be clicked.
  let z = [...textBoxes, ...(pageDesign.shapes ?? []), ...(pageDesign.images ?? [])].reduce((max, b) => (Number.isFinite(b.z) ? Math.max(max, b.z) : max), 0);
  for (const slot of slots.values()) {
    if (seen.has(slot.id)) continue;
    const text = textForSlot(slot, page);
    if (!text.trim()) continue;
    z += 1;
    const box = makeTextBox({
      rect: slot.pageRect,
      text,
      family: design.defaultFontFamily,
      sizePct: bodySizePct(design),
      presetId: slot.presetId ?? "plain",
      z,
      slotId: slot.id,
      role: "story-body",
      align: slot.align,
      vAlign: slot.vAlign,
      name: slot.label,
      sharedStyle: sharedStyle(design, "story-body"),
    });
    textBoxes.push(hugTextInRect(box, slot.pageRect, page.aspect, page.textWidth));
  }

  // The artwork's own placement is layout-owned too: inset art moves to the new
  // art rectangle and full-bleed expands the same durable element to the whole
  // surface. Keeping the element preserves non-destructive presentation such as
  // crop, focus and image shape across layout changes.
  const images = pageDesign.images ?? [];
  const existingArt = images.find((im) => im.kind === "illustration");
  const others = images.filter((im) => im.kind !== "illustration");
  let nextImages = images;
  if (page.plan.mode === "inset-art") {
    const art = existingArt
      ? { ...existingArt, rect: pictureRectFor(page.id, page.plan.artRect, page.pictureScale ?? 1) }
      : insetIllustration(page.plan, Math.min(0, ...images.map((im) => im.z)) - 1, page.pictureScale);
    nextImages = art ? [...others, art] : others;
  } else if (existingArt) {
    nextImages = [...others, { ...existingArt, rect: pictureRectFor(page.id, { x: 0, y: 0, w: 1, h: 1 }, page.pictureScale ?? 1) }];
  }

  // Built by omission rather than by assigning `undefined`: the design is
  // persisted as a Firestore blob, which rejects undefined values.
  const next: PageDesign = {
    ...pageDesign,
    textBoxes,
    layoutId: page.plan.layoutId,
    compositionMode: page.plan.mode,
  };
  if (page.plan.textBand) next.textBand = page.plan.textBand;
  else delete next.textBand;
  if (nextImages.length > 0) next.images = nextImages;
  else delete next.images;
  if (mark && languageArea && ownTextBoxes !== pageDesign.textBoxes) {
    next.languageLayout = { ...mark, rect: languageArea, shape: languageShape(next) };
  }
  // The boxes just took their new slots' preset colors; let the artwork's
  // measured ink apply to them again.
  delete next.inkFor;
  return next;
}

/** Legacy default fonts that are replaced with "Itim" on migration. */
export const LEGACY_DEFAULT_FONTS = new Set([
  "Nunito",
  "Nunito Sans",
  "Lora",
  "Baloo 2",
  "Literata",
  "Georgia",
]);

export function migratePageDesignFonts(pageDesign: PageDesign): PageDesign {
  let changed = false;
  const textBoxes = pageDesign.textBoxes.map((box) => {
    const boxFontNeedsMigration = LEGACY_DEFAULT_FONTS.has(box.fontFamily) || !box.fontFamily;
    let boxChanged = false;
    const paragraphs = box.paragraphs.map((p) => {
      let paraChanged = false;
      const spans = p.spans.map((s) => {
        if (s.fontFamily && LEGACY_DEFAULT_FONTS.has(s.fontFamily)) {
          paraChanged = true;
          return { ...s, fontFamily: "Itim" };
        }
        return s;
      });
      if (paraChanged) {
        boxChanged = true;
        return { ...p, spans };
      }
      return p;
    });

    if (boxFontNeedsMigration) {
      boxChanged = true;
      changed = true;
      return {
        ...box,
        fontFamily: "Itim",
        paragraphs: boxChanged ? paragraphs : box.paragraphs,
      };
    }
    if (boxChanged) {
      changed = true;
      return { ...box, paragraphs };
    }
    return box;
  });

  const shapes = pageDesign.shapes?.map((shape) => {
    if (shape.text && (LEGACY_DEFAULT_FONTS.has(shape.text.fontFamily) || !shape.text.fontFamily)) {
      changed = true;
      return {
        ...shape,
        text: { ...shape.text, fontFamily: "Itim" },
      };
    }
    return shape;
  });

  if (!changed) return pageDesign;
  return {
    ...pageDesign,
    textBoxes,
    ...(shapes ? { shapes } : {}),
  };
}

export function migrateDesignToCurrentVersion(
  design: BookDesign,
  pages: DesignPage[],
): BookDesign {
  const needsFontMigration =
    LEGACY_DEFAULT_FONTS.has(design.defaultFontFamily) || !design.defaultFontFamily;

  const defaultFontFamily = needsFontMigration ? "Itim" : design.defaultFontFamily;
  const defaultTitleFontFamily =
    design.defaultTitleFontFamily && LEGACY_DEFAULT_FONTS.has(design.defaultTitleFontFamily)
      ? undefined
      : design.defaultTitleFontFamily;

  const sharedTextStyles = design.sharedTextStyles
    ? Object.fromEntries(
        Object.entries(design.sharedTextStyles).map(([key, style]) => [
          key,
          style && LEGACY_DEFAULT_FONTS.has(style.fontFamily)
            ? { ...style, fontFamily: "Itim" }
            : style,
        ]),
      )
    : undefined;

  const nextPages: Record<string, PageDesign> = {};
  for (const p of pages) {
    const current = design.pages[p.id];
    if (!current) continue;
    const fontMigrated = needsFontMigration ? migratePageDesignFonts(current) : current;
    nextPages[p.id] = migrateGeneratedTextBoxHeights(p, fontMigrated);
  }
  for (const [id, pd] of Object.entries(design.pages)) {
    if (!nextPages[id]) {
      nextPages[id] = needsFontMigration ? migratePageDesignFonts(pd) : pd;
    }
  }

  return {
    ...design,
    version: DESIGN_VERSION,
    defaultFontFamily,
    ...(defaultTitleFontFamily !== undefined ? { defaultTitleFontFamily } : {}),
    ...(sharedTextStyles ? { sharedTextStyles } : {}),
    pages: nextPages,
  };
}

/**
 * Upgrade layout-owned story boxes created before font-aware auto-height
 * measurement. An explicit `false` records a user's manual resize and is left
 * alone. Existing auto-height boxes keep their centre if the corrected
 * measurement makes them taller.
 */
export function migrateGeneratedTextBoxHeights(
  page: DesignPage,
  pageDesign: PageDesign,
): PageDesign {
  if (page.isCover) return pageDesign;
  const slots = new Map(
    page.plan.slots.filter((s) => s.role === "text").map((s) => [s.id, s] as const),
  );
  let changed = false;
  const textBoxes = pageDesign.textBoxes.map((box) => {
    if (box.role !== "story-body" || !box.slotId || box.autoHeight === false) {
      return box;
    }
    const slot = slots.get(box.slotId);
    if (!slot) return box;
    const oldCenterY = box.rect.y + box.rect.h / 2;
    const container = {
      x: box.rect.x,
      y: slot.pageRect.y,
      w: box.rect.w,
      h: slot.pageRect.h,
    };
    const fitted = hugTextInRect({ ...box, rect: container }, container, page.aspect);
    const y = Math.max(
      container.y,
      Math.min(container.y + container.h - fitted.rect.h, oldCenterY - fitted.rect.h / 2),
    );
    changed = true;
    return { ...fitted, rect: { ...fitted.rect, y } };
  });
  return changed ? { ...pageDesign, textBoxes } : pageDesign;
}

/**
 * Size a new story box starts at: the book's fitted size once it has one, else
 * the age-based default. A shared "story-body" style, when the reader has set
 * one, is applied on top of this by the caller.
 */
export function bodySizePct(design: BookDesign): number {
  return design.bodyFit?.appliedPct ?? design.defaultFontSizePct;
}

interface BodyTarget {
  pageId: string;
  aspect: number;
  box: TextBox;
  /** The slot this box was seeded from, while it still hugs its text. */
  slot?: ResolvedSlot;
  /**
   * The rectangle the box's text must fit: the slot's height at the box's
   * width, or the box itself once the reader fixed its height. Absent for
   * hidden boxes and free-floating story boxes, which take the shared size
   * without deciding it.
   */
  fitRect?: NormRect;
}

/** Story text boxes the book-wide fit manages. Locked boxes are left alone. */
function bodyTargets(design: BookDesign, pages: DesignPage[]): BodyTarget[] {
  const out: BodyTarget[] = [];
  for (const page of pages) {
    if (page.isCover) continue;
    const pageDesign = design.pages[page.id];
    if (!pageDesign) continue;
    const slots = new Map(
      page.plan.slots.filter((s) => s.role === "text").map((s) => [s.id, s] as const),
    );
    for (const box of pageDesign.textBoxes) {
      if (box.role !== "story-body" || box.locked) continue;
      // A language layout that split the text area (facing, main + subtitle) gave each box its part of it.
      const splitByLanguages = pageDesign.languageLayout?.id === "facing" || pageDesign.languageLayout?.id === "main-subtitle";
      const fixedHeight = box.autoHeight === false || splitByLanguages;
      const slot = !fixedHeight && box.slotId ? slots.get(box.slotId) : undefined;
      const fitRect = box.hidden
        ? undefined
        : fixedHeight
          ? box.rect
          : slot
            ? { x: box.rect.x, y: slot.pageRect.y, w: box.rect.w, h: slot.pageRect.h }
            : undefined;
      out.push({ pageId: page.id, aspect: page.aspect, box, ...(slot ? { slot } : {}), ...(fitRect ? { fitRect } : {}) });
    }
  }
  return out;
}

function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Only size matters to the fit; where a box sits (so, dragging it) does not. */
const rectKey = (r: NormRect) => [r.w, r.h].map((n) => n.toFixed(5)).join(",");

/**
 * Fingerprint of everything the fitted size depends on. It deliberately leaves
 * out what the fit itself writes (font size, a hugged box's height), so
 * applying a fit never invalidates it.
 */
function bodyFitSignature(targets: BodyTarget[], seedPct: number): string {
  const parts: string[] = [seedPct.toFixed(5)];
  for (const t of targets) {
    const b = t.box;
    parts.push(
      [
        t.pageId,
        b.id,
        t.aspect.toFixed(4),
        t.fitRect ? rectKey(t.fitRect) : "-",
        b.fontFamily,
        b.lineHeight,
        b.padding ?? "",
        b.presetId,
        b.align,
        b.vAlign,
        b.autoHeight === false ? "fixed" : `hug${b.minHeightPct ?? ""}`,
        hashText(JSON.stringify(b.paragraphs)),
      ].join("|"),
    );
  }
  return hashText(parts.join("\n"));
}

/**
 * One story-text size for the whole book, with every box sized to its words.
 *
 * Story text keeps a single reading size across pages (see
 * {@link effectiveFontSizePct}), so a page whose words outgrow its text area
 * would simply be clipped, in the editor and in the export alike. Instead the
 * wordiest page decides: every story box takes the largest size at which all of
 * them fit, never above the age-based size the book was seeded with.
 *
 * Returns `design` itself when nothing needs doing, which is the case when:
 * - the reader chose a story size (a shared "story-body" style, or boxes whose
 *   sizes no longer match), since that choice is theirs;
 * - nothing the fit depends on changed since it last ran.
 *
 * Needs a browser (text is measured on a canvas) and the book font loaded.
 */
export function fitBookBodyText(
  design: BookDesign,
  pages: DesignPage[],
  /** A book in several languages: the size never drops below the reading size by itself (`readingFloorPct`); pages that still do not fit are listed instead. */
  options?: { readingFloor?: boolean },
): BookDesign {
  if (design.sharedTextStyles?.["story-body"]) return design;
  const targets = bodyTargets(design, pages);
  if (targets.length === 0) return design;

  const seedPct = design.bodyFit?.seedPct ?? design.defaultFontSizePct;
  const sig = bodyFitSignature(targets, seedPct);
  // A story box that grew out of its slot (over the picture) is put back even when nothing else changed.
  if (design.bodyFit?.sig === sig && !targets.some(outOfSlot)) return design;

  const current = design.bodyFit?.appliedPct ?? design.defaultFontSizePct;
  if (targets.some((t) => Math.abs(t.box.fontSizePct - current) > 1e-6)) return design;

  let applied = seedPct;
  for (const t of targets) {
    if (!t.fitRect) continue;
    const probe: TextBox = { ...t.box, fontSizePct: seedPct, rect: t.fitRect };
    applied = Math.min(applied, fitFontSizePctToBoxHeight(probe, t.aspect, seedPct));
  }
  if (options?.readingFloor) applied = Math.max(applied, readingFloorPct(seedPct));

  const byBox = new Map(targets.map((t) => [t.box.id, t] as const));
  const nextPages: Record<string, PageDesign> = { ...design.pages };
  for (const pageId of new Set(targets.map((t) => t.pageId))) {
    const pageDesign = design.pages[pageId]!;
    nextPages[pageId] = {
      ...pageDesign,
      textBoxes: pageDesign.textBoxes.map((box) => {
        const t = byBox.get(box.id);
        if (!t || t.pageId !== pageId) return box;
        const sized: TextBox = { ...box, fontSizePct: applied };
        // A fixed-height box keeps the height the reader gave it.
        if (box.autoHeight === false) return sized;
        if (t.slot) {
          const container = {
            x: box.rect.x,
            y: t.slot.pageRect.y,
            w: box.rect.w,
            h: t.slot.pageRect.h,
          };
          const hugged = hugTextInRect({ ...sized, rect: container }, container, t.aspect);
          // A box the reader moved keeps its spot and only follows the text's height.
          return box.placedByReader
            ? { ...hugged, rect: { ...box.rect, h: hugged.rect.h } }
            : hugged;
        }
        const h = Math.max(fitBoxHeightPct(sized, t.aspect), box.minHeightPct ?? 0);
        return { ...sized, rect: { ...box.rect, h, y: Math.max(0, Math.min(1 - h, box.rect.y)) } };
      }),
    };
  }

  return { ...design, pages: nextPages, bodyFit: { seedPct, appliedPct: applied, sig } };
}

/** A story box the layout placed that reaches past its slot. */
function outOfSlot(t: BodyTarget): boolean {
  if (!t.slot || t.box.placedByReader || t.box.hidden) return false;
  const e = 1e-4;
  const area = t.slot.pageRect;
  return t.box.rect.y < area.y - e || t.box.rect.y + t.box.rect.h > area.y + area.h + e;
}

function insideRect(rect: NormRect, area: NormRect): boolean {
  const e = 1e-6;
  return (
    rect.x >= area.x - e &&
    rect.y >= area.y - e &&
    rect.x + rect.w <= area.x + area.w + e &&
    rect.y + rect.h <= area.y + area.h + e
  );
}

function clampInto(rect: NormRect, area: NormRect): NormRect {
  const w = Math.min(rect.w, area.w);
  const h = Math.min(rect.h, area.h);
  return {
    x: Math.min(Math.max(rect.x, area.x), area.x + area.w - w),
    y: Math.min(Math.max(rect.y, area.y), area.y + area.h - h),
    w,
    h,
  };
}

/**
 * Move text back inside the page's safe area. By default only boxes the app
 * placed (a `slotId`, never dragged by the reader): the app keeps them
 * printable when the trim, page count or gutter changes under them. The
 * reader's own placements move only when `all` is set — a fix they asked for.
 */
export function insetPageText(page: DesignPage, pageDesign: PageDesign, all = false): PageDesign {
  const safe = page.plan.safe;
  if (!safe || page.isCover) return pageDesign;
  let changed = false;
  const textBoxes = pageDesign.textBoxes.map((box) => {
    const appPlaced = Boolean(box.slotId) && !box.placedByReader;
    if ((!all && !appPlaced) || insideRect(box.rect, safe)) return box;
    changed = true;
    return { ...box, rect: clampInto(box.rect, safe) };
  });
  return changed ? { ...pageDesign, textBoxes } : pageDesign;
}

/** Pages with layout-owned text outside the safe area. */
export function pagesWithUnsafeText(design: BookDesign, pages: DesignPage[]): DesignPage[] {
  return pages.filter((page) => {
    const stored = design.pages[page.id];
    return stored ? insetPageText(page, stored) !== stored : false;
  });
}

/** Pages whose stored layout no longer matches the project's active one. */
export function pagesNeedingRelayout(design: BookDesign, pages: DesignPage[]): DesignPage[] {
  return pages.filter((page) => {
    const stored = design.pages[page.id];
    if (!stored || page.isCover) return false;
    // Pages seeded before layouts were switchable carry neither field; treat
    // them as already matching rather than re-flowing them unasked.
    const storedId = stored.layoutId ?? page.plan.layoutId;
    const storedMode = stored.compositionMode ?? page.plan.mode;
    return (
      storedId !== page.plan.layoutId ||
      storedMode !== page.plan.mode ||
      (stored.textBand ?? "standard") !== (page.plan.textBand ?? "standard")
    );
  });
}

/**
 * Whether a page's artwork was generated for a different layout than the one
 * now in force — the prompt depends on the layout, so a full-bleed image sitting
 * under an inset-art layout is stale even though it exists.
 */
export function illustrationMatchesLayout(project: Project, page: DesignPage): boolean {
  const tree = project.illustrations?.[page.id];
  if (!tree) return true;
  const render = getCursor(tree).content as { layoutId?: string; compositionMode?: string };
  if (!render.layoutId) return true;
  const layout = getBookLayout(project.config.layoutId);
  return render.layoutId === layout.id && render.compositionMode === page.plan.mode;
}

/**
 * Make sure a page that has words also shows them. A page added after the layout
 * was seeded, or one that was blank, has no story box; this adds only that box,
 * from the active layout, and touches nothing else on the page. A page that
 * already has a story box (or several) is left exactly as it is.
 */
export function ensureStoryBox(
  project: Project,
  pageId: string,
  layoutsConfig?: LayoutsConfig | null,
): Project {
  const design = project.design;
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const spread = doc?.spreads.find((s) => s.id === pageId);
  if (!design || !spread || !spread.text.trim()) return project;
  const stored = design.pages[pageId];
  if (stored && storyBoxOf(stored) !== "none") return project;
  const page = buildDesignPages(project, layoutsConfig).find((p) => p.id === pageId);
  if (!page || page.isCover) return project;
  const next = stored ? relayoutPageDesign(design, page, stored) : seedPageDesign(design, page);
  return { ...project, design: { ...design, pages: { ...design.pages, [pageId]: next } } };
}

// The assistant adds words to pages through core, which cannot load this file; it calls back here.
registerStoryBoxEnsurer((project, pageId) => ensureStoryBox(project, pageId));
// Which pages are too full is measured here, on a canvas, for core's overflow list and print check.
registerOverflowMeasure(boxOverflows, (project) => new Map(buildDesignPages(project).map((page) => [page.id, page.aspect] as const)));

export { uid as newTextBoxId };
export { uid as newImageId };
