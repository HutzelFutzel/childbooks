/**
 * Apply the ink measured from a page's artwork to the text laid over it.
 *
 * The measurement happens once, where the picture is rendered
 * (`IllustrationImage.textInk`, one reading per layout text slot). This module
 * only decides which boxes may take it: layout-owned story text whose color the
 * reader has not chosen. Pure.
 */
import type { IllustrationImage, PageDesign, TextBox } from "../../core/types";
import type { InkChoice } from "../../core/book/regionAnalysis";
import { DARK_INK, LIGHT_INK } from "../../core/book/regionAnalysis";
import { bookInkTreatment, inkKey, type BookInk } from "../../core/book/bookInk";
import { getPreset } from "./presets";

/** Plate laid under words the picture can't carry on its own (the calm treatment's scrim). */
const LIGHT_PLATE = "rgba(255,255,255,0.78)";
/** The same plate for a book printed in white ink. */
const DARK_PLATE = "rgba(24,28,40,0.62)";

/** Whether new artwork may re-ink this box. */
export function boxTakesAutoInk(box: TextBox): boolean {
  if (box.colorSource === "user") return false;
  if (box.colorSource === "auto") return true;
  // Older boxes carry no flag: only those still wearing their preset's color.
  return box.color.toLowerCase() === getPreset(box.presetId).defaults.text.toLowerCase();
}

function halo(ink: Pick<InkChoice, "tone">): NonNullable<TextBox["effects"]>["shadow"] {
  return {
    color: ink.tone === "dark" ? "#ffffff" : "#000000",
    blur: 0.008,
    offsetX: 0,
    offsetY: 0,
    opacity: ink.tone === "dark" ? 0.85 : 0.6,
    target: "text",
  };
}

function inked(box: TextBox, ink: Pick<InkChoice, "color" | "tone" | "treatment">, plate: boolean, slotPresetId: string): TextBox {
  const { shadow: _drop, ...effects } = box.effects ?? {};
  void _drop;
  const base: TextBox = {
    ...box,
    colorSource: "auto",
    paragraphs: box.paragraphs.map((p) => ({
      ...p,
      spans: p.spans.map(({ color: _c, ...span }) => {
        void _c;
        return span;
      }),
    })),
  };
  if (plate) {
    const solid = getPreset("solid");
    const light = ink.tone === "light";
    return {
      ...base,
      color: light ? LIGHT_INK : DARK_INK,
      presetId: solid.id,
      fill: light ? DARK_PLATE : LIGHT_PLATE,
      stroke: solid.defaults.stroke,
      padding: solid.padding,
      ...(Object.keys(effects).length > 0 ? { effects } : { effects: undefined }),
    };
  }
  // A plate this module added for earlier artwork comes off again.
  const hadAutoPlate = box.presetId === "solid" && (box.fill === LIGHT_PLATE || box.fill === DARK_PLATE);
  const preset = getPreset(hadAutoPlate ? slotPresetId : box.presetId);
  return {
    ...base,
    color: ink.color,
    ...(hadAutoPlate
      ? {
          presetId: preset.id,
          fill: preset.defaults.fill,
          stroke: preset.defaults.stroke,
          padding: preset.padding,
        }
      : {}),
    effects: ink.treatment === "shadow" ? { ...effects, shadow: halo(ink) } : effects,
  };
}

/**
 * Re-ink a page for its current artwork, once per artwork (`inkFor`). Returns
 * the page unchanged when nothing applies.
 */
export function applyMeasuredInk(
  pageDesign: PageDesign,
  art: Pick<IllustrationImage, "blobId" | "textInk" | "layoutCheck"> | undefined,
  /** Each layout slot's own preset, restored when an automatic plate comes off. */
  slotPresets: Record<string, string | undefined> = {},
  /** The book's one ink (`core/book/bookInk.ts`): every page in it, with the same plates. Without it, the page's own reading. */
  book: BookInk | null = null,
): PageDesign {
  if (!art?.blobId || !art.textInk) return pageDesign;
  const key = inkKey(art.blobId, book);
  if (pageDesign.inkFor === key) return pageDesign;
  const readings = art.textInk;
  const scrimAll = art.layoutCheck?.fallback === "scrim";
  let changed = false;
  const textBoxes = pageDesign.textBoxes.map((box) => {
    const reading = box.slotId ? readings[box.slotId] : undefined;
    if (!reading || box.role !== "story-body" || box.hidden || !boxTakesAutoInk(box)) return box;
    changed = true;
    const presetId = slotPresets[box.slotId!] ?? "plain";
    if (book) {
      const treatment = scrimAll ? "plate" : bookInkTreatment(reading, book);
      const ink = { color: book.ink, tone: book.tone, treatment: treatment === "halo" ? ("shadow" as const) : ("none" as const) };
      return withoutUndefined(inked(box, ink, treatment === "plate", presetId));
    }
    const plate = scrimAll || reading.treatment === "scrim";
    // On its own, a page's plate is the light one with dark words.
    return withoutUndefined(inked(box, plate ? { ...reading, tone: "dark" } : reading, plate, presetId));
  });
  return { ...pageDesign, ...(changed ? { textBoxes } : {}), inkFor: key };
}

/** The design is stored as a Firestore blob, which rejects undefined values. */
function withoutUndefined(box: TextBox): TextBox {
  const out = { ...box } as Record<string, unknown>;
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out as unknown as TextBox;
}
