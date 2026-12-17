/**
 * What the short-story choice says to the parent: spread the story over more
 * pages (it can then be ordered as a hardcover, and the words get room) or
 * keep it short (fewer pages to draw; it prints as a softcover). The cover
 * itself is picked at checkout. Never page counts or point sizes they did not
 * choose.
 */
import type { FitOption } from "../../core/guide/bookFit";

type T = (key: string) => string;

export function fitOptionText(option: FitOption, t: T): { title: string; hint: string } {
  if (option.id === "hardcover") return { title: t("fitHardcoverTitle"), hint: t("fitHardcoverHint") };
  return { title: t("fitSoftcoverTitle"), hint: t(option.fitPages ? "fitSoftcoverRoomHint" : "fitSoftcoverHint") };
}
