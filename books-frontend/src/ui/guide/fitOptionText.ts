/**
 * What a pages-and-text-size choice says to the parent: what they care about
 * (easy-to-read text, a shorter book, a hardcover), never page counts or point
 * sizes they did not choose. Shared by the chat's card and the Story tab's line.
 */
import type { FitOption } from "../../core/guide/bookFit";

type T = (key: string) => string;

export function fitOptionText(option: FitOption, t: T): { title: string; hint: string } {
  switch (option.id) {
    case "pages":
      return { title: t("fitRoomyTitle"), hint: t(option.cover === "hardcover" ? "fitRoomyHardHint" : "fitRoomyHint") };
    case "smaller":
      return { title: t("fitCompactTitle"), hint: t("fitCompactHint") };
    case "hardcover":
      return { title: t("fitHardcoverTitle"), hint: t("fitHardcoverHint") };
    case "keep":
      return { title: t("fitSoftcoverTitle"), hint: t("fitSoftcoverHint") };
  }
}
