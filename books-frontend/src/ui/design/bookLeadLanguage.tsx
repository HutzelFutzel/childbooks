"use client";

/**
 * The book's lead language for whatever draws its pages (the editor's canvas,
 * the preview, the print HTML), so a bound span in another language prints in
 * the softer tone (`core/book/languageTone.ts`). Pages drawn outside a book
 * (no provider) print every span in its box's color.
 */
import { createContext, useContext, type ReactNode } from "react";
import type { BookLanguageId } from "@/core/config/bookLanguages";

const LeadContext = createContext<BookLanguageId | undefined>(undefined);

export function BookLeadLanguage({ lead, children }: { lead: BookLanguageId | undefined; children: ReactNode }) {
  return <LeadContext.Provider value={lead}>{children}</LeadContext.Provider>;
}

export function useBookLeadLanguage(): BookLanguageId | undefined {
  return useContext(LeadContext);
}
