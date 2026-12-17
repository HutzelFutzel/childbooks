/**
 * Illustration generation: builds a per-page image prompt from the screenplay
 * spread + book settings, picks a fitting canvas size, and renders the image
 * using the chosen anchors as reference images for visual consistency.
 */
import { bookProductForConfig } from "../book";
import { wrapPromptMarks, type CoverWrapPlan } from "../print/coverWrap";
import { getImageProvider } from "../providers";
import {
  capabilitiesFor,
  resolveImageSize,
  type ImageModelCapabilities,
} from "../config/modelCapabilities";
import { rectAspect, surfaceAspect } from "../book/grid";
import type {
  ImageRequest,
  ImageResult,
  ProviderCredentials,
  ReferenceImage,
} from "../providers/types";
import { resolveArtStyleText } from "../prompts/style";
import { resolveAudienceOverlays } from "../prompts/audience";
import { resolvePromptsConfig, type PromptContext } from "../prompts/context";
import { renderSinglePrompt } from "../prompts/render";
import { visualDescription } from "../book/anchorDescription";
import { namesOf, restatesLook, withoutLookAsides } from "../book/pictureLook";
import { withoutStyleAsides } from "../book/styleRequest";
import type { Anchor, BookConfig, PictureShot, ScreenplaySpread, SetView, ShotAngle, ShotSize } from "../types";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../types";
import {
  coverBackText,
  coverCompositionText,
  coverLetteringText,
  type CoverDesign,
} from "../book/coverConcepts";
import { layoutPromptFacts, type LayoutPlan } from "../book/layouts";
import { describeSubjectInset } from "../book/subjectInset";
import { relativeHeightsText } from "../book/anchorScale";
import { beingPhrase } from "../book/anchorBeing";
import { anchorNameKeys } from "../book/anchorRefs";
import { withRetry, type RetryOptions } from "./retry";

/**
 * The aspect the generated artwork should have: the page surface for full-bleed
 * art, or the art rectangle's own shape when the layout places art beside the
 * text. Derived from the plan rather than hardcoded per page shape, so a new
 * layout gets correctly-shaped art with no change here.
 */
export function renderAspect(
  kind: ScreenplaySpread["kind"],
  config: Pick<BookConfig, "bookSize" | "productSku">,
  plan?: LayoutPlan | null,
): number {
  const surface = surfaceAspect(
    bookProductForConfig(config).aspect,
    kind === "spread" ? "spread" : "page",
  );
  // Full-bleed art is the surface; inset art is its own rectangle on it. Both
  // go through the shared rect→aspect maths, so a region authored as a grid
  // fraction and one authored as a rect resolve identically.
  if (plan?.mode === "inset-art") return rectAspect(plan.artRect, surface);
  return surface;
}

/**
 * Choose the canvas to ask for, for a page/spread.
 *
 * The shape comes from the geometry ({@link renderAspect}); which canvas can
 * carry that shape comes from the model's own capability entry, so a model that
 * accepts arbitrary resolutions gets the page's exact aspect while a bucketed
 * one gets its nearest offering. Passing `caps` rather than a provider id is
 * the point: an admin correction to a model's geometry now reaches generation,
 * not just the layout picker.
 */
export function chooseImageSize(
  kind: ScreenplaySpread["kind"],
  config: Pick<BookConfig, "bookSize" | "productSku">,
  plan?: LayoutPlan | null,
  caps?: ImageModelCapabilities | null,
): string {
  const target = renderAspect(kind, config, plan);
  return resolveImageSize(caps ?? capabilitiesFor(null), target).size;
}

export interface BuildIllustrationPromptInput {
  spread: ScreenplaySpread;
  config: BookConfig;
  /**
   * Front cover painted as the whole wraparound (`core/print/coverWrap`):
   * where the back ends and the front starts on the canvas, in percent, and
   * what the back shows.
   */
  wrap?: {
    backEnd: number;
    frontStart: number;
    back: string;
    /** Where the front's words go on the canvas, in percent (`wrapLetteringMarks`). */
    words?: { center: number; from: number; to: number };
    /** Whether the book has a spine band; without one, back and front meet at a fold. Defaults to the marks differing. */
    spine?: boolean;
  } | null;
  /**
   * Anchors that have reference images. Each is also passed to the model as a
   * labeled reference image so the model maps it to the correct named subject.
   */
  referencedAnchors: Anchor[];
  /** Anchors without an image yet — mentioned by description only. */
  describedAnchors?: Anchor[];
  /**
   * Subjects that were present in the previous version but are no longer active
   * on this page — they must be removed from the regenerated image.
   */
  removedAnchors?: Anchor[];
  /**
   * The page's words name these, but its picture leaves them out (the page's
   * `offstageIds`). No note that reaches the illustrator names them.
   */
  offstageAnchors?: Anchor[];
  /**
   * Subjects whose design changed since this page was last generated, so an
   * edit should ALSO refresh them to their new reference (not just apply the
   * textual change). Names not already mentioned by the edit.
   */
  refreshAnchors?: Anchor[];
  /**
   * Subjects newly toggled onto this page since the previous version — on a
   * composition-preserving regeneration they must be ADDED to the scene.
   */
  addedAnchors?: Anchor[];
  /**
   * Subjects that are UNCHANGED since the previous version — already correct in
   * the composition reference, so their sheets are NOT re-sent. The prompt
   * locks them in place instead ("keep exactly as drawn").
   */
  keptAnchors?: Anchor[];
  /**
   * Parent→child containment pairs active on this page (e.g. a specific bed
   * inside a room), so the model draws the child once, inside its parent,
   * matching the child's own reference.
   */
  embeddedPairs?: { parent: Anchor; child: Anchor }[];
  /**
   * Whether an art-style exemplar is passed as the FIRST reference image (its
   * rendering style should be matched, but never its subjects/composition).
   */
  hasStyleRef?: boolean;
  /** A relative-size chart was prepended to the references. */
  hasScaleChart?: boolean;
  /** Places another page of the book is sent along for, as a reference for the place alone. */
  placePageNames?: string[];
  /**
   * Whether the current page illustration is appended as the FINAL reference
   * image (used for edits, to preserve composition).
   */
  hasCompositionRef?: boolean;
  /** Whether an inpainting mask is supplied (restrict change to masked area). */
  maskMode?: boolean;
  /**
   * Art-style transfer: re-render the page's existing artwork in the book's new
   * style, keeping the scene identical. Selects a dedicated template — the
   * normal refresh tail explicitly forbids restyling, which is exactly wrong
   * here.
   */
  restyle?: boolean;
  /**
   * Cover-only: render the title/subtitle/author typography INTO the artwork
   * (typographic cover) instead of reserving clean space for overlay text.
   */
  bakeText?: boolean;
  /** Title text to bake into the cover art (when `bakeText`). */
  coverTitle?: string;
  /** Subtitle text to bake into the cover art (optional). */
  coverSubtitle?: string;
  /** Author line to bake into the cover art (optional). */
  coverAuthor?: string;
  /** How far in from each edge painted cover words must stay, in whole percent. */
  coverMarginPercent?: number;
  /**
   * Whether this render is a front/back cover — adds a strong "no barcode / QR /
   * logo / badge" negative (image models tend to invent one on covers, and it's
   * not allowed on the printed cover). Applies in both plain and baked modes.
   */
  isCover?: boolean;
  /** Optional revision instruction for an iteration. */
  edit?: string;
  /** Admin prompt overlays (art-style descriptions). */
  prompts?: PromptContext;
  /**
   * The active layout's resolved plan for this page. Everything the prompt says
   * about where text sits is compiled from its geometry, so the instruction can
   * never drift from the rectangle the editor actually uses. Undefined (e.g.
   * covers) skips the layout guidance.
   */
  layoutPlan?: LayoutPlan | null;
  /** When set, a weak model skips the painted calm treatment in the prompt. */
  capabilities?: ImageModelCapabilities | null;
  /** Native alpha was resolved for this inset-art request. */
  transparentBackground?: boolean;
  /**
   * Share of each edge (0..0.5) to keep free of faces and important subjects —
   * frames and trimming cut there. 0 or missing leaves the instruction out.
   */
  subjectInset?: number;
  /** Ask for a calm area this much larger than the text box (share of the page). */
  calmOvershoot?: number;
  /** This is the redraw after the calm area came back too busy. */
  calmRetry?: boolean;
  /** The screenplay's book-wide art direction (recurring motifs, palette, camera habits). */
  artDirection?: string;
  /** How the book's side story always looks; drawn only where the page has a side step. */
  sideLook?: string;
  /** The page's places whose sheet has the fixed set views, so the page's `view` can name a cell. */
  setViewPlaces?: Anchor[];
}

/** Enough of a page's words to tell what happens, not a second story in the prompt. */
const PAGE_WORDS_MAX = 600;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max).trimEnd()}…`;
}

/**
 * `text` without the sentences (or `;`-separated clauses) that name any of
 * `keys` as whole words. Text that names none of them comes back unchanged.
 */
export function withoutSentencesNaming(text: string, keys: readonly string[]): string {
  const words = keys.map((key) => key.trim()).filter((key) => key.length >= 2);
  if (words.length === 0 || !text) return text;
  const escape = (key: string) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = new RegExp(`(^|[^\\p{L}\\p{N}])(${words.map(escape).join("|")})($|[^\\p{L}\\p{N}])`, "iu");
  if (!names.test(text)) return text;
  const parts = text.split(/(?<=[.!?;])\s+/u);
  return parts.filter((part) => !names.test(part)).join(" ").trim();
}

/**
 * What fills the frame, said as plainly as a storyboard says it. "A close shot"
 * alone came back as the same standing full figure as every other page: the
 * model needs to hear which parts of the character are in the picture and
 * which are not, and how big they are in it.
 */
const SHOT_SIZE_WORDS: Record<ShotSize, string> = {
  wide: "a wide shot that takes in the whole place, the characters small within it (about a quarter of the picture's height or less), so the place and what happens around them tell the moment",
  medium: "a medium shot that shows the characters whole or from the knees up, with room around them for what they are doing",
  close: "a close shot of a face or hands, where the feeling shows: the main character from the chest or shoulders up, large in the frame, their legs and feet out of the picture",
  detail: "a detail shot: one small thing seen up close fills the picture, and anyone with it shows only in part (a hand, a foot or a face at the edge)",
};
const SHOT_ANGLE_WORDS: Record<ShotAngle, string> = {
  eye: "from a small child's eye height",
  low: "from low down, looking up, so what stands above feels big",
  high: "from above, looking down",
};

/**
 * Which part of a set the page is in. Said as a part of the place, never as
 * "draw the cell as the sheet shows it": that wording made every page in the
 * same part of a room a copy of one sheet cell, the same framing each time.
 */
const SET_VIEW_WORDS: Record<SetView, string> = {
  main: "the place as its main view shows it (the MAIN VIEW cell)",
  left: "the left part of its main view (the CLOSER, LEFT cell)",
  right: "the right part of its main view (the CLOSER, RIGHT cell)",
  above: "the place seen from above (the FROM ABOVE cell)",
};

/** The layout at the end of a place's description ("Layout: …"), or "" when it has none. */
export function placeLayoutText(description: string): string {
  const at = description.search(/\blayout\s*:/i);
  if (at < 0) return "";
  return description.slice(at).replace(/^layout\s*:\s*/i, "").replace(/^from the main view,?\s*(left to right:?)?\s*/i, "").trim();
}

/** The camera the plan chose for a page, in words for the illustrator. */
export function cameraLine(shot: PictureShot | undefined): string {
  if (!shot || !(shot.size in SHOT_SIZE_WORDS) || !(shot.angle in SHOT_ANGLE_WORDS)) return "";
  return `${SHOT_SIZE_WORDS[shot.size]}, ${SHOT_ANGLE_WORDS[shot.angle]}`;
}

export function buildIllustrationPrompt(input: BuildIllustrationPromptInput): string {
  const {
    spread,
    config,
    referencedAnchors,
    describedAnchors = [],
    removedAnchors = [],
    offstageAnchors = [],
    refreshAnchors = [],
    addedAnchors = [],
    keptAnchors = [],
    embeddedPairs = [],
    hasStyleRef = false,
    hasScaleChart = false,
    placePageNames = [],
    hasCompositionRef = false,
    maskMode = false,
    restyle = false,
    bakeText = false,
    coverTitle,
    coverSubtitle,
    coverAuthor,
    coverMarginPercent = 12,
    isCover = false,
    edit: requestedEdit,
    prompts,
    layoutPlan,
    capabilities,
    transparentBackground = false,
    subjectInset = 0,
    calmOvershoot = 0,
    calmRetry = false,
    artDirection,
    sideLook,
    setViewPlaces = [],
  } = input;
  const styleText = resolveArtStyleText(config.artStyle, prompts);
  // The look belongs to the book: a page can change what is drawn, never how. Whatever asks for
  // another look is taken out here, in the one place every picture's prompt is made.
  const edit = requestedEdit ? withoutStyleAsides(requestedEdit) : requestedEdit;

  if (restyle) {
    const restyleLegend = [
      ...(hasStyleRef ? ["an art-style reference (match its style only, not its content)"] : []),
      ...referencedAnchors.map((a) => a.name),
      "the page being re-rendered",
    ]
      .map((name, i) => `(${i + 1}) ${name}`)
      .join(", ");
    return renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/restyle", {
      vars: {
        charactersList: referencedAnchors
          .map((a) =>
            a.ageYears !== undefined ? `${a.name} (${a.ageYears} years old)` : a.name,
          )
          .join("; "),
        legend: restyleLegend,
        artStyle: styleText,
      },
      flags: {
        hasStyleRef,
        hasReferenced: referencedAnchors.length > 0,
        bakeText: Boolean(bakeText && (coverTitle ?? "").trim()),
      },
    });
  }

  // Assemble the human-readable typography instruction when baking cover text.
  const bakeParts: string[] = [];
  if (bakeText && (coverTitle ?? "").trim()) {
    bakeParts.push(`the title "${coverTitle!.trim()}"`);
    if ((coverSubtitle ?? "").trim()) bakeParts.push(`the subtitle "${coverSubtitle!.trim()}"`);
    if ((coverAuthor ?? "").trim()) bakeParts.push(`the author line "${coverAuthor!.trim()}"`);
  }
  const bakeTextActive = bakeParts.length > 0;
  const bakeTextInstruction = bakeParts.join(", ");

  // The book's cover design: the front is composed by its concept and letters
  // its words in its lettering; the back follows the concept's back. A cover
  // without one (an older book) keeps the plain cover prompt.
  const coverDesign: Partial<CoverDesign> | undefined = spread.coverDesign;
  const coverComposition =
    spread.id === COVER_FRONT_ID
      ? coverCompositionText(coverDesign)
      : spread.id === COVER_BACK_ID
        ? coverBackText(coverDesign)
        : "";
  const coverLettering = bakeTextActive ? coverLetteringText(coverDesign) : "";

  // Structural layout facts are COMPILED from the plan (grid fraction when the
  // slot was authored as one). Baking cover text replaces the reserve-space
  // instruction entirely, so it suppresses these.
  const facts = layoutPlan
    ? layoutPromptFacts(layoutPlan, renderAspect(spread.kind, config), {
        negativeSpaceControl: capabilities?.traits.negativeSpaceControl,
        calmOvershoot,
      })
    : null;
  // Notes written for the whole book or the page can still name someone this
  // picture leaves out ("Cat's ginger fur returns on every page"); that sentence
  // goes, or the illustrator draws them.
  const offstageKeys = offstageAnchors.flatMap(anchorNameKeys);
  const unnamed = (text: string) => withoutSentencesNaming(text, offstageKeys);
  const pageNote = unnamed(spread.layoutNote.trim());
  // A preserved composition or a cutout has nothing to re-compose, and a
  // lettered cover places its own words.
  const subjectInsetActive =
    subjectInset > 0 && !hasCompositionRef && !maskMode && !bakeText && !transparentBackground;
  const insetWords = describeSubjectInset(subjectInset);
  const listOf = (arr: Anchor[], withDescription = true) =>
    arr
      .map((a) => {
        const bits = [
          // Named only where the description is left out: a description already starts with it.
          withDescription ? "" : beingPhrase(a, config),
          a.ageYears !== undefined ? `${a.ageYears} years old` : "",
          withDescription ? visualDescription(a.name, a.description) : "",
        ].filter(Boolean);
        return bits.length > 0 ? `${a.name} (${bits.join("; ")})` : a.name;
      })
      .join("; ");

  const characters = referencedAnchors.filter((a) => a.type === "character");
  const settings = referencedAnchors.filter((a) => a.type !== "character");

  // Everyone on the page, whether they arrive as a reference sheet, a kept
  // subject or a description — they all get drawn, so they all need to be the
  // right size relative to each other.
  const heightsList = relativeHeightsText([
    ...referencedAnchors,
    ...keptAnchors,
    ...describedAnchors,
  ]);

  // Reference-image legend: the provider receives images in a fixed order (an
  // optional art-style exemplar first, then each named subject, then the page
  // image). Spelling out that order lets the model bind each reference to the
  // right subject. MUST mirror the order references are assembled in
  // `renderIllustration`.
  const legendNames: string[] = [];
  if (hasStyleRef) legendNames.push("an art-style reference (match its style only, not its content)");
  if (hasScaleChart) {
    legendNames.push(
      "a size chart showing the characters side by side on one ground line at their correct relative heights (copy those proportions; ignore its poses, spacing and blank background)",
    );
  }
  legendNames.push(...referencedAnchors.map((a) => a.name));
  if (placePageNames.length > 0) {
    legendNames.push(`another page of this book in ${placePageNames.join(" and ")} (match the place only, not its characters, poses or framing)`);
  }
  if (hasCompositionRef) {
    legendNames.push(maskMode ? "the page being edited" : "the current page of this book");
  }
  const legend = legendNames.map((name, i) => `(${i + 1}) ${name}`).join(", ");

  // Kept subjects stay part of the allowed cast even though no sheet is sent.
  const castNames = [...referencedAnchors, ...keptAnchors, ...describedAnchors].map((a) => a.name);

  // Tail-branch selection mirrors the original if/else-if chain exactly.
  const hasEdit = Boolean(edit?.trim());
  const tailMaskEdit = maskMode && hasEdit;
  const tailCompositionEdit = !tailMaskEdit && hasCompositionRef && hasEdit;
  const tailCompositionRefresh = !tailMaskEdit && hasCompositionRef && !hasEdit;
  const tailPlainEdit = !tailMaskEdit && !hasCompositionRef && hasEdit;

  const refreshNames = refreshAnchors.map((a) => a.name).join(", ");
  const refreshClause =
    refreshAnchors.length > 0
      ? ` Also update these characters/places to match their new reference images above — their design changed since this page was made: ${refreshNames}.`
      : "";
  const changedClause =
    refreshAnchors.length > 0
      ? ` These subjects changed since this page was made and MUST be redrawn to match their NEW reference images above — replace their outdated look entirely: ${refreshNames}.`
      : "";
  const addedClause =
    addedAnchors.length > 0
      ? ` Additionally, ADD these subjects to the scene, matching their reference images above: ${addedAnchors.map((a) => a.name).join(", ")}.`
      : "";
  const embeddedList = embeddedPairs
    .map((p) => `${p.child.name} appears INSIDE ${p.parent.name}`)
    .join("; ");
  const keptList = keptAnchors.map((a) => a.name).join(", ");

  // How legible a composition has to be, how many figures a scene can hold and
  // what emotional register is appropriate are all age-dependent, and none of
  // it used to reach the image model at all.
  const audience = resolveAudienceOverlays(config.ageRangeId, config.readingModeId, prompts);

  // What the page is about beyond its brief. A page drawn from the brief alone
  // loses the story around it: the light, the weather, what the words say, the
  // book's look. None of this applies to a cover, a masked edit or a drawing
  // that keeps its composition: those already have their picture.
  const freshPage = !isCover && !maskMode && !hasCompositionRef;
  // Someone the words name but the picture leaves out ("Is Cat in the basket?").
  // The words would name them to the illustrator, who draws whoever it is told
  // of, so such a page is drawn from its brief alone and nobody is named.
  const offstage = !isCover && (spread.offstageIds ?? []).length > 0;
  // Only a fresh page is staged anew; an edit keeps the camera of the picture it edits.
  const camera = freshPage ? cameraLine(spread.shot) : "";
  // Which side of the set the camera faces, only where the sheet draws that side.
  const setViewNames = freshPage && spread.view ? setViewPlaces.map((a) => a.name).filter(Boolean) : [];
  // The side story shows only on a fresh page that has a step of it, never on a cover.
  const sideLookText = freshPage ? clip(unnamed(sideLook ?? "").trim(), 200) : "";
  const sideStep = sideLookText ? clip(unnamed(spread.sideStep ?? ""), 200) : "";
  const pageWords = freshPage && !offstage ? clip(spread.text ?? "", PAGE_WORDS_MAX) : "";
  const artDirectionText = freshPage ? clip(unnamed(artDirection ?? ""), 400) : "";
  // A cutout has no place, light or weather of its own to keep consistent.
  const continuityNote =
    freshPage && !transparentBackground ? clip(unnamed(withoutStyleAsides(spread.continuity ?? "")), 200) : "";
  const pageAnchors = [...referencedAnchors, ...keptAnchors, ...describedAnchors];
  // A character whose reference is on the page looks like it; a look the brief
  // spells out for them (a plan written before their portrait) only fights it.
  const drawnFromReference = [...referencedAnchors, ...keptAnchors].filter((a) => a.type === "character");
  const fullBrief = withoutStyleAsides(withoutLookAsides(spread.illustration.trim(), namesOf(drawnFromReference)));
  // A brief should never name someone the page keeps out of its picture (the
  // plan check sends such a plan back); if one still does, those sentences go,
  // unless nothing would be left of it.
  const illustrationBrief = unnamed(fullBrief) || fullBrief;
  const wardrobeList = freshPage
    ? (spread.wardrobe ?? [])
        .flatMap((entry) => {
          const who = pageAnchors.find((a) => a.id === entry.anchorId);
          const outfit = withoutStyleAsides(entry.outfit.trim());
          if (!who || !outfit) return [];
          if (drawnFromReference.includes(who) && restatesLook(outfit, who.description)) return [];
          return [`${who.name} wears ${outfit}`];
        })
        .join("; ")
    : "";
  const safetyVisual = isCover ? "" : audience.safetyList.trim();
  // A clue before someone is found: only a part of them shows.
  const hintList = isCover
    ? ""
    : (spread.hints ?? [])
        .flatMap((h) => {
          const who = pageAnchors.find((a) => a.id === h.anchorId);
          const hint = withoutStyleAsides(h.hint.trim());
          return who && hint ? [`${who.name}: ${hint}`] : [];
        })
        .join("; ");

  const wrapHasSpine = Boolean(input.wrap && (input.wrap.spine ?? input.wrap.frontStart > input.wrap.backEnd));
  const prompt = renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/default", {
    vars: {
      illustrationBrief,
      ageVisualGuidance: audience.illustration,
      charactersList: listOf(characters, false),
      settingsList: listOf(settings, false),
      heightsList,
      describedList: listOf(describedAnchors, true),
      embeddedList,
      legend,
      castNames: castNames.join(", "),
      removedList: removedAnchors.map((a) => a.name).join(", "),
      layoutNote: pageNote,
      cameraLine: camera,
      setViewPlaces: setViewNames.join(" and "),
      setViewWords: spread.view ? SET_VIEW_WORDS[spread.view] : "",
      setLayout: clip(setViewPlaces.map((a) => placeLayoutText(a.description)).filter(Boolean).join(" "), 600),
      placePageNames: placePageNames.join(" and "),
      sideLook: sideLookText,
      sideStep,
      calmRegions: facts?.calmRegions ?? "",
      focalRegion: facts?.focalRegion ?? "",
      regionTreatment: facts?.treatmentInstruction ?? "",
      artAspect: facts?.artAspectLabel ?? "",
      subjectInsetPercent: insetWords.percent,
      subjectInsetFraction: insetWords.fraction,
      artStyle: styleText,
      bakeTextInstruction,
      coverMarginPercent: String(coverMarginPercent),
      coverComposition,
      coverLettering,
      wrapBackEnd: String(input.wrap?.backEnd ?? ""),
      wrapFrontStart: String(input.wrap?.frontStart ?? ""),
      wrapBack: input.wrap?.back ?? "",
      wrapFrontCenter: String(input.wrap?.words?.center ?? ""),
      wrapWordsFrom: String(input.wrap?.words?.from ?? ""),
      wrapWordsTo: String(input.wrap?.words?.to ?? ""),
      edit: edit?.trim() ?? "",
      refreshClause,
      changedClause,
      addedClause,
      keptList,
      pageWords,
      artDirection: artDirectionText,
      continuityNote,
      wardrobeList,
      hintList,
      safetyVisual,
    },
    flags: {
      isSpread: spread.kind === "spread",
      hasStyleRef,
      hasAgeVisual: Boolean(audience.illustration.trim()),
      hasCharacters: characters.length > 0,
      hasSettings: settings.length > 0,
      // Only a fresh page is staged; an edit keeps where its objects already sit.
      hasObjects: freshPage && settings.some((a) => a.type === "object"),
      hasHeights: Boolean(heightsList),
      hasDescribed: describedAnchors.length > 0,
      hasEmbedded: embeddedPairs.length > 0,
      hasReferenced: referencedAnchors.length > 0,
      hasCast: castNames.length > 0,
      hasRemoved: removedAnchors.length > 0,
      hasKept: keptAnchors.length > 0,
      hasPageWords: Boolean(pageWords),
      hasArtDirection: Boolean(artDirectionText),
      hasContinuity: Boolean(continuityNote),
      hasWardrobe: Boolean(wardrobeList),
      hasHints: Boolean(hintList),
      hasOffstage: offstage,
      hasSafetyVisual: Boolean(safetyVisual),
      // When baking cover text, suppress the "leave clean negative space" +
      // "no text" clauses and instead instruct the model to render typography.
      hasLayoutNote: Boolean(pageNote) && !bakeTextActive,
      hasCamera: Boolean(camera),
      hasSetView: setViewNames.length > 0,
      hasSetLayout: setViewNames.length > 0 && setViewPlaces.some((a) => placeLayoutText(a.description)),
      hasPlacePage: placePageNames.length > 0,
      hasSideStep: Boolean(sideStep),
      layoutGeneric: !facts && !pageNote && !bakeTextActive,
      // Keep a calm band for overlay text (full-bleed art), or compose the art
      // to fill its own frame (inset art) — never both. Bleed/trim copy is
      // gated the same way so split art is not told to clear the outer edges.
      layoutCalmBand: Boolean(facts?.hasCalmBand) && !bakeTextActive,
      hasRegionTreatment: Boolean(facts?.treatmentInstruction) && !bakeTextActive,
      layoutInsetOpaque:
        Boolean(facts?.isInsetArt) &&
        !bakeTextActive &&
        !transparentBackground,
      // Backward-compatible alias for stored prompt overrides created before
      // transparent inset artwork introduced the two explicit branches.
      layoutInsetArt:
        Boolean(facts?.isInsetArt) &&
        !bakeTextActive &&
        !transparentBackground,
      layoutInsetTransparent:
        Boolean(facts?.isInsetArt) &&
        !bakeTextActive &&
        transparentBackground,
      bleedSpread: spread.kind === "spread" && !facts?.isInsetArt,
      bleedSingle: spread.kind !== "spread" && !facts?.isInsetArt,
      hasSubjectInset: subjectInsetActive,
      layoutCalmRetry: calmRetry && Boolean(facts?.hasCalmBand) && !bakeTextActive,
      bakeText: bakeTextActive,
      // A designed cover letters its words its own way; the plain wording,
      // with its fixed palette and hierarchy, is for covers without a design.
      bakeTextDesigned: bakeTextActive && Boolean(coverLettering),
      bakeTextDefault: bakeTextActive && !coverLettering,
      hasCoverComposition: Boolean(coverComposition) && !hasCompositionRef && !maskMode,
      // A design chosen after the scene was written: keep its people, not its layout.
      coverBriefStale: Boolean(coverComposition && spread.coverBriefStale) && !hasCompositionRef && !maskMode,
      isCover,
      hasWrapCanvas: Boolean(input.wrap) && isCover && !maskMode,
      hasWrapSpine: wrapHasSpine && isCover && !maskMode,
      hasWrapFrontFold: Boolean(input.wrap) && !wrapHasSpine && isCover && !maskMode,
      hasWrapWords: Boolean(input.wrap?.words) && isCover && !maskMode && bakeTextActive,
      tailMaskEdit,
      tailCompositionEdit,
      tailCompositionRefresh,
      tailPlainEdit,
    },
  });
  if (!bakeTextActive) return prompt;
  const absent = absentCoverLines({ subtitle: coverSubtitle, author: coverAuthor });
  return absent ? `${prompt}\n\n${absent}` : prompt;
}

/**
 * What a painted cover is told about the lines it does NOT have. Image models
 * dress a cover up with what covers usually carry, and a made-up "by …" name is
 * the usual one, so an absent line is named and forbidden rather than left
 * unsaid. Appended in code, so it holds whatever the stored prompt says.
 * Empty when every line has words.
 */
export function absentCoverLines(lines: { subtitle?: string; author?: string }): string {
  const missing: string[] = [];
  if (!(lines.subtitle ?? "").trim()) missing.push("a subtitle or tagline");
  if (!(lines.author ?? "").trim()) {
    missing.push("an author name, a byline, a \"by …\" line, an illustrator credit or a publisher");
  }
  if (missing.length === 0) return "";
  return (
    `This cover has NO ${missing.join(" and NO ")}. Do not write ${missing.length > 1 ? "any of them" : "it"}, ` +
    "and never invent a name or a phrase to fill that place: leave it as plain artwork. The cover carries only the lines listed above."
  );
}

/**
 * Prompt for a targeted single-subject update: the FIRST image is the current
 * page, the SECOND is the subject's NEW reference. Used with a mask (OpenAI) or
 * full-frame + client compositing (Gemini) so only this subject changes.
 */
export function buildAnchorSwapPrompt(input: {
  anchor: Anchor;
  config: BookConfig;
  /** Whether a mask constrains the change to a region. */
  maskMode: boolean;
  prompts?: PromptContext;
}): string {
  const { anchor, config, maskMode, prompts } = input;
  const styleText = resolveArtStyleText(config.artStyle, prompts);
  const isChar = anchor.type === "character";
  const region = maskMode
    ? "the transparent (masked) region"
    : "only the area currently showing this subject";
  const identity = isChar
    ? "face, hair, skin, colors, outfit and overall design"
    : "shape, proportions, materials, markings, colors and design";
  return renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/anchorSwap", {
    vars: {
      anchorName: anchor.name,
      description: visualDescription(anchor.name, anchor.description),
      region,
      identity,
      artStyle: styleText,
    },
  });
}

/**
 * Prompt for a targeted attribute modification of one subject ("make Arthur's
 * hair blue"): the FIRST image is the current page; the SECOND (optional) is
 * the subject's reference sheet for identity. Used with a mask so only the
 * subject's region changes.
 */
export function buildModifySubjectPrompt(input: {
  anchor: Anchor;
  instruction: string;
  config: BookConfig;
  /** Whether a mask constrains the change to a region. */
  maskMode: boolean;
  /** Whether the subject's reference sheet is attached as the second image. */
  hasSheetRef: boolean;
  /** The part of the subject the mask covers ("hair"), when only a part changes. */
  part?: string;
  prompts?: PromptContext;
}): string {
  const { anchor, instruction, config, maskMode, hasSheetRef, part, prompts } = input;
  const styleText = resolveArtStyleText(config.artStyle, prompts);
  const region = maskMode
    ? "the transparent (masked) region"
    : "only the area currently showing this subject";
  return renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/modifySubject", {
    vars: {
      anchorName: anchor.name,
      description: visualDescription(anchor.name, anchor.description),
      region,
      instruction: withoutStyleAsides(instruction),
      part: part ?? "",
      artStyle: styleText,
    },
    flags: { hasSheetRef, hasPart: Boolean(part?.trim()) && maskMode },
  });
}

/**
 * Prompt for removing a DUPLICATE subject occurrence in place: the region (a
 * mask on OpenAI, or "the area showing the duplicate" on Gemini) is erased and
 * filled with matching background, leaving exactly one instance of the subject.
 */
export function buildRemoveRegionPrompt(input: {
  subjectName: string;
  config: BookConfig;
  maskMode: boolean;
  prompts?: PromptContext;
}): string {
  const { subjectName, config, maskMode, prompts } = input;
  const styleText = resolveArtStyleText(config.artStyle, prompts);
  const region = maskMode
    ? "the transparent (masked) region"
    : "the area currently showing the duplicate";
  return renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/removeRegion", {
    vars: { subjectName, region, artStyle: styleText },
  });
}

/**
 * Prompt for the wraparound cover (see `renderCoverContinuation` in
 * `illustrationRun.ts`). The only image is the canvas of the whole strip of
 * paper, with the front cover's own pixels on the right and a mask keeping
 * them; `plan` says where the back ends and the front begins, so the painter
 * knows where the spine falls.
 */
export function buildCoverContinuationPrompt(input: {
  config: BookConfig;
  prompts?: PromptContext;
  /** The book's cover design, so the back carries on its idea. */
  design?: Partial<CoverDesign> | null;
  /** Where back, spine and front sit on the canvas. */
  plan?: CoverWrapPlan | null;
}): string {
  const { config, prompts } = input;
  const styleText = resolveArtStyleText(config.artStyle, prompts);
  const coverBack = coverBackText(input.design);
  const marks = input.plan ? wrapPromptMarks(input.plan) : null;
  // The band itself, not its rounded marks: a thin spine can round to one percentage.
  const hasSpine = Boolean(input.plan && input.plan.spine.w > 0);
  return renderSinglePrompt(resolvePromptsConfig(prompts), "pageIllustration/coverContinuation", {
    vars: {
      artStyle: styleText,
      coverBack,
      backEnd: String(marks?.backEnd ?? 50),
      frontStart: String(marks?.frontStart ?? 50),
    },
    flags: { hasCoverBack: Boolean(coverBack), hasWrapSpine: hasSpine, hasWrapFold: Boolean(marks) && !hasSpine },
  });
}

export async function generateIllustrationImage(input: {
  prompt: string;
  size: string;
  creds: ProviderCredentials;
  model: string;
  providerId: Parameters<typeof getImageProvider>[0];
  references?: ReferenceImage[];
  mask?: ReferenceImage;
  quality?: ImageRequest["quality"];
  resolution?: string;
  output?: ImageRequest["output"];
  /** Number of retries after the first provider request fails. */
  retries?: number;
  /** Optional shared cap checked before every provider attempt. */
  beforeAttempt?: RetryOptions["beforeAttempt"];
  /** Cover typography is being rendered into the art — keep text allowed. */
  allowText?: boolean;
  signal?: AbortSignal;
}): Promise<ImageResult> {
  const {
    prompt,
    size,
    creds,
    model,
    providerId,
    references,
    mask,
    quality,
    resolution,
    output,
    retries,
    beforeAttempt,
    allowText,
    signal,
  } = input;
  const provider = getImageProvider(providerId);
  // Image calls are the slow, user-visible ones: one retry only, so a stalled
  // provider fails the render in bounded time instead of silently burning
  // minutes across 4 attempts. Text/vision calls keep the default 3 retries.
  return withRetry(
    () =>
      provider.generateImage(creds, {
        model,
        prompt,
        size,
        references,
        mask,
        quality,
        resolution,
        output,
        allowText,
        signal,
      }),
    { retries: retries ?? 1, beforeAttempt, signal },
  );
}
