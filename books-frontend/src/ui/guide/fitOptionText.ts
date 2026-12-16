/**
 * What a cover choice says to the parent: why it matters (a hardcover lasts
 * and gives the words more room; a softcover is lighter and costs less), never
 * page counts or point sizes they did not choose.
 */
import type { FitOption } from "../../core/guide/bookFit";

type T = (key: string) => string;

export function fitOptionText(option: FitOption, t: T): { title: string; hint: string } {
  if (option.id === "hardcover") return { title: t("fitHardcoverTitle"), hint: t("fitHardcoverHint") };
  return { title: t("fitSoftcoverTitle"), hint: t(option.fitPages ? "fitSoftcoverRoomHint" : "fitSoftcoverHint") };
}
