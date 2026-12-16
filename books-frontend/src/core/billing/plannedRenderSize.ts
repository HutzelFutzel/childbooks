/**
 * The canvas a page or cover render will ask for, planned before it runs.
 *
 * A page's size follows its layout (a full-bleed spread is wider than an inset
 * picture), and image tokens scale with area, so the price of one unit depends
 * on it. The quote and the job expansion plan it here, from the same layout plan
 * and model capabilities the renderer uses (`illustrationRun`), so the size a
 * unit was priced at is the size its render records in the cost window.
 */
import { spreadsById } from "../book/units";
import type { ModelSelection, Project } from "../types";
import { capabilitiesFor, type CapabilityOverrides } from "../config/modelCapabilities";
import type { LayoutsConfig } from "../config/layouts";
import { chooseImageSize } from "../pipeline/illustration";
import { resolveLayoutPlan } from "../pipeline/illustrationRun";
import { isPrintPrepAction } from "./printPrepCharge";

/** Marks a quote key priced for one output size. Placed before any print-prep suffix. */
const SIZE_MARK = "~s";

/**
 * The output size of one page or cover unit of this book, or undefined when it
 * can't be planned (not a page or cover, unknown unit, no book).
 */
export function plannedRenderSize(
  project: Project | null | undefined,
  unitId: string,
  action: string,
  imageModel: ModelSelection | null | undefined,
  capabilityOverrides?: CapabilityOverrides,
  layoutsConfig?: LayoutsConfig | null,
): string | undefined {
  if (!project || !isPrintPrepAction(action)) return undefined;
  try {
    const spread = spreadsById(project).get(unitId);
    if (!spread) return undefined;
    const caps = capabilitiesFor(imageModel, capabilityOverrides);
    return chooseImageSize(spread.kind, project.config, resolveLayoutPlan(project, spread, layoutsConfig) ?? null, caps);
  } catch {
    return undefined;
  }
}

/** A quote key priced for this output size; unchanged when the size is unknown. */
export function withSizeKey(key: string, size: string | undefined): string {
  return size ? `${key}${SIZE_MARK}${size}` : key;
}
