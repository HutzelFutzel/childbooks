"use client";

/**
 * The book's languages for whatever draws its pages (the editor's canvas, the
 * preview, the print HTML): the lead, the others in their order and any color
 * the parent chose for one, so a bound span prints in its language's color
 * (`core/book/languageTone.ts`). Pages drawn outside a book (no provider)
 * print every span in its box's color.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { BookLanguageId } from "@/core/config/bookLanguages";
import type { LanguageInks } from "@/core/book/languageTone";
import type { BookLanguages } from "@/core/types";

const InksContext = createContext<LanguageInks | undefined>(undefined);

export function BookLeadLanguage({
  lead,
  others,
  colors,
  children,
}: {
  lead: BookLanguageId | undefined;
  others?: readonly BookLanguageId[];
  colors?: BookLanguages["colors"];
  children: ReactNode;
}) {
  // Keyed by content, so a save that rebuilds the config without changing the languages redraws nothing.
  const othersKey = (others ?? []).join(",");
  const colorsKey = colors ? JSON.stringify(colors) : "";
  const value = useMemo<LanguageInks | undefined>(
    () => (lead ? { lead, others: othersKey ? (othersKey.split(",") as BookLanguageId[]) : [], colors: colorsKey ? JSON.parse(colorsKey) : undefined } : undefined),
    [lead, othersKey, colorsKey],
  );
  return <InksContext.Provider value={value}>{children}</InksContext.Provider>;
}

/** The book's languages and their colors, for coloring bound words. */
export function useBookInks(): LanguageInks | undefined {
  return useContext(InksContext);
}

export function useBookLeadLanguage(): BookLanguageId | undefined {
  return useContext(InksContext)?.lead;
}
