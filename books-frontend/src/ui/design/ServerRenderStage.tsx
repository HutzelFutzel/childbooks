"use client";

/**
 * The page headless Chrome photographs.
 *
 * This is the browser half of server-side rendering: it mounts the very same
 * `PrintBook` the editor draws with, at print resolution, and then does
 * nothing. No canvas, no serialization, no `html-to-image` — the renderer on
 * the other side takes ordinary screenshots of ordinary painted DOM, which is
 * why the illustrations survive the trip (WebKit dropping images inside the
 * SVG that `html-to-image` builds is what shipped books with no pictures in
 * them, and no error to say so).
 *
 * It talks to the backend with the job's single-use token instead of a user
 * session, because a screenshot has no business holding real credentials.
 *
 * The contract with the renderer is one object on `window`:
 *   `{ ready: true, captures: [...], viewport }` — laid out, here's what to
 *   photograph and how big a page is; or
 *   `{ error }` — this book can't be rendered, and why.
 * Anything else means still working, so the renderer waits.
 */
import { BookLeadLanguage } from "./bookLeadLanguage";
import { spineTitleOf } from "../../core/book/coverLanguages";
import { leadLanguageOf, otherLanguagesOf } from "../../core/book/bookLanguages";
import type { BookLanguageId } from "../../core/config/bookLanguages";
import type { BookLanguages } from "../../core/types";
import { useEffect, useRef, useState } from "react";
import { EXPORT_DPI } from "../../core/config/options";
import { coverLinesOf, spineTextOf } from "../../core/book/coverLines";
import { coverSpineWidthIn } from "../../core/print/geometry";
import { fitSpineTitleSize } from "../../core/print/coverColors";
import { computeSpineBrandLayout } from "../../core/book/format";
import { renderFingerprint } from "../../core/print/fingerprint";
import { getCursor } from "../../core/versioning";
import { COVER_BACK_ID, COVER_FRONT_ID, type BookDesign, type Project } from "../../core/types";
import { backendUrl } from "../../platform/backend";
import { fontStack, loadFontReady } from "../typography/fonts";
import { MIN_TITLED_SPINE_IN } from "../../core/book/format";
import { foldBackFromWrap, loadArtworkFromUrls, spineArtFrom, spineArtFromWrap, spineColorsFrom, type LoadedArtwork } from "./artwork";
import { foldBackPlan, printableCoverWrap, wrapSpineRows } from "../../core/print/coverWrap";
import { bookProductForConfig } from "../../core/book";
import { waitForStageReady } from "./bookExport";
import { buildDesignPages } from "./designInit";
import { PrintBook, PrintSpine, SPINE_TYPE, spineTitleMaxSizePx } from "./PrintBook";
import {
  artworkBlobIds,
  buildCoverPlan,
  buildEbookTargets,
  buildInteriorPlan,
  expectedImageCount,
  SPINE_CAPTURE_ID,
  type PlannedTarget,
} from "./printTargets";

/** What the renderer asked for. Mirrors `DocumentRequest` on the backend. */
type DocumentRequest =
  | { kind: "ebook" }
  | { kind: "interior"; padToPages: number }
  | {
      kind: "cover";
      sku?: string;
      padToPages?: number;
      cover: { widthIn: number; heightIn: number; panelWidthIn: number; flapWidthIn?: number };
    };

/** One page for the renderer to photograph, and where it belongs. */
interface CaptureSpec {
  id: string;
  role: "interior" | "ebook" | "cover-front" | "cover-back" | "spine";
  index: number;
  label: string;
  widthIn: number;
  heightIn: number;
  /** Whether coming out blank means a failed render rather than a blank page. */
  mustHaveInk: boolean;
  /**
   * How far from the bottom of a back-cover capture the permanent logo's box
   * starts (outer extension + safety margin), so the server's blank-page check
   * can ignore exactly the area the logo occupies.
   */
  logoInsetIn?: number;
  /** Bleed strips to synthesize after capture; trim pixels remain untouched. */
  bleedFill?: { top: number; right: number; bottom: number; left: number };
}

interface RenderState {
  targets: PlannedTarget[];
  captures: CaptureSpec[];
  design: BookDesign;
  artwork: LoadedArtwork;
  /** Sanitized mask SVGs fetched and decoded before capture. */
  imageMasks: LoadedArtwork;
  /** The admin-configured backcover logo's public URL, or null if unset. */
  backCoverLogoUrl: string | null;
  /** Intrinsic height÷width of the backcover logo (drives the fixed-edge rule). */
  backCoverLogoAspect: number | null;
  /** Admin-configured fixed edge (cm) for the backcover logo. */
  backCoverLogoSizeCm: number | null;
  /** The book's lead language: other languages print in their own tone. */
  lead: BookLanguageId;
  others: BookLanguageId[];
  languageColors?: BookLanguages["colors"];
  spine?: {
    widthPx: number;
    heightPx: number;
    bleedPx: number;
    text: string;
    author: string;
    fontFamily: string;
    /** Title size measured to fit the spine's length. */
    fontSizePx?: number;
    background: string;
    /** The spine painted from the cover art, when there is art to paint it from. */
    backgroundImage?: string;
    color: string;
    /** A glow behind the title, on a painted wraparound spine. */
    halo?: { color: string; alpha: number };
    brandColor: string | null;
  };
}

/** How large one picture is drawn relative to its own pixels (page laid out at print DPI). */
interface ArtworkUse {
  blobId: string;
  scale: number;
  naturalWidth: number;
  naturalHeight: number;
}

declare global {
  interface Window {
    __bookRender?: {
      ready?: boolean;
      error?: string;
      captures?: CaptureSpec[];
      viewport?: { width: number; height: number };
      artwork?: ArtworkUse[];
    };
  }
}

/** How much smaller the spine title may get to carry a second language's title too. */
const SPINE_BOTH_SHARE = 0.8;
/** A spine this wide has room for the author after the title. */
const MIN_AUTHOR_SPINE_IN = 0.5;

export function ServerRenderStage() {
  const [state, setState] = useState<RenderState | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);

  // Phase 1 — fetch the job, plan the pages, pull the artwork in. Nothing is
  // mounted until every illustration is in hand: a stage that mounts first and
  // fetches after is a stage that can be photographed while it's still empty.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    void (async () => {
      try {
        setState(await prepare());
      } catch (err) {
        window.__bookRender = { error: (err as Error)?.message ?? "The book could not be prepared." };
      }
    })();
  }, []);

  // Phase 2 — once it's mounted and settled, tell the renderer to start.
  useEffect(() => {
    if (!state) return;
    void (async () => {
      try {
        const stage = stageRef.current;
        if (!stage) throw new Error("The render stage did not mount.");
        await waitForStageReady(stage, {
          expectedImages:
            expectedImageCount(state.targets, state.design, state.artwork.artwork) +
            Object.keys(state.imageMasks.artwork).length,
        });
        window.__bookRender = {
          ready: true,
          captures: state.captures,
          viewport: viewportFor(state),
          artwork: measureArtwork(stage, state.artwork.artwork),
        };
      } catch (err) {
        window.__bookRender = { error: (err as Error)?.message ?? "The book could not be laid out." };
      }
    })();
  }, [state]);

  if (!state) return null;

  return (
    <div ref={stageRef} data-render-stage>
      <BookLeadLanguage lead={state.lead} others={state.others} colors={state.languageColors}>
      <PrintBook
        targets={state.targets}
        design={state.design}
        artwork={state.artwork.artwork}
        imageMasks={state.imageMasks.artwork}
        forExport
        backCoverLogoUrl={state.backCoverLogoUrl}
        backCoverLogoAspect={state.backCoverLogoAspect}
        backCoverLogoSizeCm={state.backCoverLogoSizeCm}
      />
      </BookLeadLanguage>
      <div aria-hidden style={{ display: "none" }}>
        {Object.entries(state.imageMasks.artwork).map(([id, url]) => (
          // Explicit preload participates in waitForStageReady; CSS masks do not
          // appear in querySelectorAll("img") on their own.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={id} src={url} alt="" />
        ))}
      </div>
      {state.spine && (
        <PrintSpine
          id={SPINE_CAPTURE_ID}
          widthPx={state.spine.widthPx}
          heightPx={state.spine.heightPx}
          bleedPx={state.spine.bleedPx}
          text={state.spine.text}
          author={state.spine.author}
          fontFamily={state.spine.fontFamily}
          fontSizePx={state.spine.fontSizePx}
          background={state.spine.background}
          backgroundImage={state.spine.backgroundImage}
          color={state.spine.color}
          halo={state.spine.halo}
          brandColor={state.spine.brandColor}
        />
      )}
    </div>
  );
}

/**
 * The largest factor each picture is drawn at. The stage is laid out at
 * EXPORT_DPI CSS pixels per inch and photographed at device scale 1, so a factor
 * of 2 means the picture has half the pixels its printed size needs. Cropped
 * (`object-fit: cover`) art is drawn at the larger of the two axis factors.
 * Never throws: a missing measurement only means print preparation measures again.
 */
function measureArtwork(stage: HTMLElement, artwork: Record<string, string>): ArtworkUse[] {
  try {
    const byUrl = new Map<string, string>();
    for (const [blobId, url] of Object.entries(artwork)) {
      byUrl.set(url, blobId);
      try {
        byUrl.set(new URL(url, window.location.href).href, blobId);
      } catch {
        // A URL the page can't resolve can't match an <img> either.
      }
    }
    const uses = new Map<string, ArtworkUse>();
    for (const img of Array.from(stage.querySelectorAll("img"))) {
      const blobId = byUrl.get(img.currentSrc) ?? byUrl.get(img.src);
      if (!blobId || !img.naturalWidth || !img.naturalHeight) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const scale = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      const prev = uses.get(blobId);
      if (!prev || scale > prev.scale) {
        uses.set(blobId, { blobId, scale, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
      }
    }
    return [...uses.values()];
  } catch {
    return [];
  }
}

/** The largest single page, so the renderer's viewport can hold one whole. */
function viewportFor(state: RenderState): { width: number; height: number } {
  let width = 1;
  let height = 1;
  for (const t of state.targets) {
    width = Math.max(width, t.clip ? t.clip.widthPx : t.surfaceWidthPx);
    height = Math.max(height, t.surfaceHeightPx);
  }
  if (state.spine) {
    width = Math.max(width, state.spine.widthPx);
    height = Math.max(height, state.spine.heightPx);
  }
  return { width, height };
}

/** Job credentials, straight off the URL the renderer opened. */
function credentials(): { uid: string; job: string; token: string } {
  const params = new URLSearchParams(window.location.search);
  const uid = params.get("uid") ?? "";
  const job = params.get("job") ?? "";
  const token = params.get("token") ?? "";
  if (!uid || !job || !token) throw new Error("This render link is incomplete.");
  return { uid, job, token };
}

async function prepare(): Promise<RenderState> {
  const { uid, job, token } = credentials();
  const base = `/internal/render/${encodeURIComponent(uid)}/${encodeURIComponent(job)}`;
  // A job with several covers is drawn in passes, one cover each; the worker
  // says which one this load is for, and the backend answers with its documents.
  const pass = new URLSearchParams(window.location.search).get("pass");
  const passQuery = pass && /^\d+$/.test(pass) ? `&pass=${pass}` : "";
  const res = await fetch(backendUrl(`${base}?token=${encodeURIComponent(token)}${passQuery}`));
  if (!res.ok) throw new Error("This render link is no longer valid.");
  const payload = (await res.json()) as {
    fingerprint: string;
    documents: DocumentRequest[];
    project: Project;
    imageMaskUrls: Record<string, string>;
    backCoverLogoUrl: string | null;
    backCoverLogoAspect: number | null;
    backCoverLogoSizeCm: number | null;
    brandPrimaryColor?: string | null;
  };

  const project = payload.project;
  const design = project.design;
  if (!design) throw new Error("This book hasn't been designed yet.");

  // The fingerprint the buyer was quoted against has to be the book we're
  // about to render. If the project moved on in between, rendering it anyway
  // would file a different book under the version they were promised.
  if (renderFingerprint(project, design) !== payload.fingerprint) {
    throw new Error("This book changed while we were getting ready. Please try again.");
  }

  const pages = buildDesignPages(project);
  const targets: PlannedTarget[] = [];
  const captures: CaptureSpec[] = [];
  let spineRequest: RenderState["spine"] | undefined;
  let spineFromBlobId: string | undefined;
  let spineBackBlobId: string | undefined;
  let spineWrap: { blobId: string; rows: { top: number; height: number } } | undefined;
  let foldWrap:
    | { backBlobId: string; spineBlobId: string; plan: Parameters<typeof foldBackFromWrap>[0]["plan"] }
    | undefined;
  // The spine is the one line of type seen on a shelf: set it like the cover title.
  const spineFont = design.defaultTitleFontFamily ?? design.defaultFontFamily;

  for (const doc of payload.documents) {
    if (doc.kind === "ebook") {
      const ebook = buildEbookTargets(project, pages, EXPORT_DPI);
      targets.push(...ebook);
      ebook.forEach((t, index) => captures.push(spec(t, "ebook", index, design)));
    } else if (doc.kind === "interior") {
      const interior = buildInteriorPlan(project, pages, EXPORT_DPI);
      targets.push(...interior.targets);
      interior.targets.forEach((t, index) =>
        captures.push(spec(t, "interior", t.documentIndex ?? index, design)),
      );
    } else {
      const cover = buildCoverPlan(project, pages, EXPORT_DPI, {
        coverHeightIn: doc.cover.heightIn,
      });
      targets.push(...cover.targets);
      for (const t of cover.targets) {
        captures.push(spec(t, t.id === COVER_BACK_ID ? "cover-back" : "cover-front", 0, design));
      }

      // The spine is ours to draw: it isn't a design page, it's the band
      // between the two panels, sized by how thick this order's book is.
      const spineWidthIn = coverSpineWidthIn(doc.cover);
      if (spineWidthIn > 0) {
        const text = spineWidthIn >= MIN_TITLED_SPINE_IN ? spineTextOf(project) : "";
        spineRequest = {
          widthPx: Math.max(1, Math.round(spineWidthIn * EXPORT_DPI)),
          heightPx: Math.round(doc.cover.heightIn * EXPORT_DPI),
          bleedPx: cover.geometry.bleedPx,
          text,
          author: text && spineWidthIn >= MIN_AUTHOR_SPINE_IN ? coverLinesOf(project).author : "",
          fontFamily: fontStack(spineFont),
          background: "#e8e2d6",
          color: "#1f2933",
          brandColor: payload.brandPrimaryColor ?? null,
        };
        spineFromBlobId = pages.find((p) => p.id === COVER_FRONT_ID)?.blobId;
        spineBackBlobId = pages.find((p) => p.id === COVER_BACK_ID)?.blobId;
        // A wraparound's back and spine were painted as one with this front:
        // the spine is that painting, stretched to this order's band.
        const wrap = printableCoverWrap(project, spineFromBlobId, spineBackBlobId);
        if (wrap) {
          const rows = wrapSpineRows({
            coverHeightIn: doc.cover.heightIn,
            trimHeightIn: bookProductForConfig(project.config).trim.heightIn,
            bleedIn: wrap.bleedIn,
          });
          spineWrap = {
            blobId: wrap.spineBlobId,
            rows: { top: rows.topIn / doc.cover.heightIn, height: rows.heightIn / doc.cover.heightIn },
          };
        }
        captures.push({
          id: SPINE_CAPTURE_ID,
          role: "spine",
          index: 0,
          label: "Spine",
          widthIn: spineWidthIn,
          heightIn: doc.cover.heightIn,
          mustHaveInk: false,
        });
      } else {
        // No spine on this order, though the wraparound was painted with one:
        // the back is rebuilt to meet the front at the fold (`foldBackPlan`).
        const frontBlobId = pages.find((p) => p.id === COVER_FRONT_ID)?.blobId;
        const backBlobId = pages.find((p) => p.id === COVER_BACK_ID)?.blobId;
        const wrap = printableCoverWrap(project, frontBlobId, backBlobId);
        if (wrap && backBlobId && wrap.bandIn > 0) {
          const product = bookProductForConfig(project.config);
          foldWrap = {
            backBlobId,
            spineBlobId: wrap.spineBlobId,
            plan: (size) =>
              foldBackPlan({
                trimWidthIn: product.trim.widthIn,
                trimHeightIn: product.trim.heightIn,
                bleedIn: wrap.bleedIn,
                bandIn: wrap.bandIn,
                ...size,
              }),
          };
        }
      }
    }
  }

  if (targets.length === 0) throw new Error("This book has no pages to render.");

  const blobIds = artworkBlobIds(targets, design);
  const sources: Record<string, string> = {};
  for (const id of blobIds) {
    sources[id] = backendUrl(
      `${base}/blob/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`,
    );
  }
  const artwork = await loadArtworkFromUrls(sources);
  let wrapSpineUrl: string | undefined;
  if (spineWrap) {
    try {
      const loaded = await loadArtworkFromUrls({
        [spineWrap.blobId]: backendUrl(
          `${base}/blob/${encodeURIComponent(spineWrap.blobId)}?token=${encodeURIComponent(token)}`,
        ),
      });
      wrapSpineUrl = loaded.artwork[spineWrap.blobId];
    } catch {
      // Painted from the covers' edges instead, as for any cover.
      wrapSpineUrl = undefined;
    }
  }
  if (foldWrap && artwork.artwork[foldWrap.backBlobId]) {
    try {
      const loaded = await loadArtworkFromUrls({
        [foldWrap.spineBlobId]: backendUrl(
          `${base}/blob/${encodeURIComponent(foldWrap.spineBlobId)}?token=${encodeURIComponent(token)}`,
        ),
      });
      const spineUrl = loaded.artwork[foldWrap.spineBlobId];
      const rebuilt = spineUrl
        ? await foldBackFromWrap({ backUrl: artwork.artwork[foldWrap.backBlobId]!, spineUrl, plan: foldWrap.plan })
        : null;
      if (rebuilt) artwork.artwork[foldWrap.backBlobId] = rebuilt;
    } catch {
      // The back prints as painted: only what crossed the fold is a band apart.
    }
  }
  let imageMasks: LoadedArtwork;
  try {
    imageMasks = await loadArtworkFromUrls(payload.imageMaskUrls ?? {});
  } catch {
    throw new Error("One of this book's image shapes could not be loaded.");
  }

  if (spineRequest) {
    // The title is fitted first: a wraparound spine is treated only where it runs.
    let titleLengthPx = 0;
    if (spineRequest.text) {
      const lead = await fitSpineTitle(spineRequest, spineFont);
      spineRequest = { ...spineRequest, fontSizePx: lead.sizePx };
      titleLengthPx = lead.lengthPx;
      // A book in several languages: "Lead title · Second title" when both still read at nearly the lead's size.
      const leadText = spineRequest.text;
      const both = spineTitleOf(project, leadText, () => true);
      if (both.both) {
        const bothFit = await fitSpineTitle({ ...spineRequest, text: both.text }, spineFont);
        const chosen = spineTitleOf(project, leadText, () => bothFit.sizePx >= lead.sizePx * SPINE_BOTH_SHARE);
        if (chosen.both) {
          spineRequest = { ...spineRequest, text: chosen.text, fontSizePx: bothFit.sizePx };
          titleLengthPx = bothFit.lengthPx;
        }
      }
    }
    const titleLayout = computeSpineBrandLayout({
      heightPx: spineRequest.heightPx,
      bleedPx: spineRequest.bleedPx,
      dpi: EXPORT_DPI,
    });
    const fromWrap =
      wrapSpineUrl && spineWrap
        ? await spineArtFromWrap({
            spineUrl: wrapSpineUrl,
            widthPx: spineRequest.widthPx,
            heightPx: spineRequest.heightPx,
            rows: spineWrap.rows,
            ...(spineRequest.text && spineRequest.fontSizePx
              ? {
                  title: {
                    centerYPx: titleLayout.titleCenterYPx,
                    lengthPx: titleLengthPx,
                    sizePx: spineRequest.fontSizePx,
                  },
                }
              : {}),
          })
        : null;
    const painted =
      fromWrap ??
      (await spineArtFrom({
        frontUrl: spineFromBlobId ? artwork.artwork[spineFromBlobId] : undefined,
        backUrl: spineBackBlobId ? artwork.artwork[spineBackBlobId] : undefined,
        widthPx: spineRequest.widthPx,
        heightPx: spineRequest.heightPx,
      }));
    if (painted) {
      spineRequest = {
        ...spineRequest,
        background: painted.background,
        backgroundImage: painted.url,
        color: painted.text,
        ...(painted.halo ? { halo: painted.halo } : {}),
      };
    } else if (spineFromBlobId) {
      const colors = await spineColorsFrom(artwork.artwork[spineFromBlobId]);
      spineRequest = { ...spineRequest, background: colors.background, color: colors.text };
    }
  }

  return {
    targets,
    captures,
    design,
    artwork,
    imageMasks,
    backCoverLogoUrl: payload.backCoverLogoUrl,
    backCoverLogoAspect: payload.backCoverLogoAspect,
    backCoverLogoSizeCm: payload.backCoverLogoSizeCm,
    spine: spineRequest,
    lead: leadLanguageOf(project.config),
    others: otherLanguagesOf(project.config),
    ...(project.config.languages?.colors ? { languageColors: project.config.languages.colors } : {}),
  };
}

/**
 * The spine title's size: as large as the spine's width carries, shrunk just
 * enough that title, dot and author fit along the spine. Measured in the real
 * face once it has loaded, the same way `PrintSpine` sets it, so a long title
 * is made smaller rather than cut off mid-word.
 */
async function fitSpineTitle(
  spine: NonNullable<RenderState["spine"]>,
  family: string,
): Promise<{ sizePx: number; lengthPx: number }> {
  const maxSizePx = spineTitleMaxSizePx(spine.widthPx);
  const layout = computeSpineBrandLayout({
    heightPx: spine.heightPx,
    bleedPx: spine.bleedPx,
    dpi: EXPORT_DPI,
  });
  const availableLengthPx = layout.titleAreaHeightPx * SPINE_TYPE.lengthShare;
  // Without a measurement, assume the line runs its whole length.
  const unmeasured = { sizePx: maxSizePx, lengthPx: availableLengthPx };
  try {
    await loadFontReady(family);
    await document.fonts?.load(`700 100px ${spine.fontFamily}`, spine.text);
    if (spine.author) await document.fonts?.load(`small-caps 400 72px ${spine.fontFamily}`, spine.author);
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return unmeasured;
    const T = SPINE_TYPE;
    ctx.font = `700 100px ${spine.fontFamily}`;
    let length = ctx.measureText(spine.text).width + T.titleTrackingEm * 100 * spine.text.length;
    if (spine.author) {
      const authorPx = 100 * T.authorScale;
      ctx.font = `small-caps 400 ${authorPx}px ${spine.fontFamily}`;
      length +=
        T.separatorEm * 100 +
        ctx.measureText(spine.author).width +
        T.authorTrackingEm * authorPx * spine.author.length;
    }
    const sizePx = fitSpineTitleSize({
      maxSizePx,
      // A hair of slack for rounding between canvas and DOM text.
      availableLengthPx: availableLengthPx * 0.98,
      measuredAt100: length,
    });
    return { sizePx, lengthPx: Math.min(availableLengthPx, (length * sizePx) / 100) };
  } catch {
    return unmeasured;
  }
}

/** Describe one target for the renderer. */
function spec(
  target: PlannedTarget,
  role: CaptureSpec["role"],
  index: number,
  design: BookDesign,
): CaptureSpec {
  const mustHaveInk = expectsInk(design, target);
  const mode = design.printSettings?.bleedMode ?? "fit";
  const bleedEdges = illustrationBleedEdges(design, target, mode);
  // An edge the DOM renderer already grew art across keeps only what lies
  // beyond that growth (a hardcover's hidden wrap); other edges need it all.
  const fitPx =
    mode === "fit" ? Math.min(target.bleedPx, target.fitBleedPx ?? target.bleedPx) : 0;
  const fillFor = (edge: "top" | "right" | "bottom" | "left"): number => {
    const want = target.bleedFill?.[edge] ?? 0;
    if (bleedEdges[edge] === "extend") return want;
    if (bleedEdges[edge] === "fitted") {
      // Sub-pixel rounding between the plan and the renderer is not a wrap.
      const rest = Math.floor(want - fitPx);
      return rest > 1 ? rest : 0;
    }
    return 0;
  };
  const bleedFill = target.bleedFill
    ? {
        top: fillFor("top"),
        right: fillFor("right"),
        bottom: fillFor("bottom"),
        left: fillFor("left"),
      }
    : null;
  const needsBleedFill =
    bleedFill &&
    bleedFill.top + bleedFill.right + bleedFill.bottom + bleedFill.left > 0;
  return {
    id: target.id,
    role,
    index,
    label: target.label,
    widthIn: target.widthIn,
    heightIn: target.heightIn,
    mustHaveInk,
    ...(role === "cover-back" && target.safetyMarginIn != null
      ? { logoInsetIn: target.bleedPx / EXPORT_DPI + target.safetyMarginIn }
      : {}),
    ...(mustHaveInk && needsBleedFill ? { bleedFill } : {}),
  };
}

type EdgeFill = "none" | "fitted" | "extend";

/**
 * How each trim edge's bleed gets its pixels.
 *
 * - `none`: no illustration reaches it; the page background already paints the
 *   real bleed surface and must survive untouched.
 * - `fitted`: the DOM renderer grew the art across the bleed (fit mode), up to
 *   the target's `fitBleedPx`; only anything beyond that needs filling.
 * - `extend`: art stops at the trim; the server extends the composed edge.
 *
 * Legacy pages with no illustration element use their page bitmap full-frame.
 */
function illustrationBleedEdges(
  design: BookDesign,
  target: PlannedTarget,
  mode: "fit" | "mirror",
): Record<"top" | "right" | "bottom" | "left", EdgeFill> {
  const frames = (design.pages[target.page.id]?.images ?? []).filter(
    (image) => image.kind === "illustration",
  );
  if (frames.length === 0) {
    const fill: EdgeFill = !target.page.blobId ? "none" : mode === "fit" ? "fitted" : "extend";
    return { top: fill, right: fill, bottom: fill, left: fill };
  }

  const edges: Record<"top" | "right" | "bottom" | "left", EdgeFill> = {
    top: "none",
    right: "none",
    bottom: "none",
    left: "none",
  };
  const mark = (edge: keyof typeof edges, fill: EdgeFill) => {
    // Any frame that needs the edge extended wins over one that was fitted.
    if (edges[edge] !== "extend") edges[edge] = fill;
  };
  const tolerance = 0.001;
  const aspect = Math.max(0.001, target.page.aspect);
  for (const image of frames) {
    if (
      image.hidden ||
      image.fit === "contain" ||
      image.imageMaskId
    ) {
      continue;
    }
    // Unrotated frames are expanded into the actual bleed surface by the DOM
    // renderer. Rotated or rounded frames are extended from the composed edge
    // because axis-aligned frame expansion would alter their shape.
    const fill: EdgeFill =
      mode === "fit" &&
      Math.abs(image.rotation ?? 0) <= 0.001 &&
      (image.corner ?? 0) <= 0
        ? "fitted"
        : "extend";
    const radians = ((image.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const centerX = image.rect.x + image.rect.w / 2;
    const centerY = image.rect.y + image.rect.h / 2;
    // Rotation happens in page pixels. Convert its axis-aligned bounds back to
    // normalized page coordinates so non-square pages remain accurate.
    const extentX = (cos * image.rect.w + (sin * image.rect.h) / aspect) / 2;
    const extentY = (sin * image.rect.w * aspect + cos * image.rect.h) / 2;
    if (centerY - extentY <= tolerance) mark("top", fill);
    if (centerX + extentX >= 1 - tolerance) mark("right", fill);
    if (centerY + extentY >= 1 - tolerance) mark("bottom", fill);
    if (centerX - extentX <= tolerance) mark("left", fill);
  }
  return edges;
}

/**
 * Whether this page's design still expects its illustration to show up as ink.
 *
 * Mirrors `CompositedPage`: legacy art without a frame still paints as the page
 * background, while current art paints through its illustration element. A
 * frame the user hid is a page that's SUPPOSED to be without that art, not a
 * render that failed.
 */
function expectsInk(design: BookDesign, target: PlannedTarget): boolean {
  if (!target.page.blobId) return false;
  const illustrations = (design.pages[target.page.id]?.images ?? []).filter(
    (im) => im.kind === "illustration",
  );
  if (illustrations.length === 0) return true;
  return illustrations.some((im) => !im.hidden);
}
