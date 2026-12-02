"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "../../../state/authStore";
import { readLastBook, type LastBook } from "../../layout/lastBook";
import { studioPath } from "../../studio/studioRoutes";

export interface StudioEntry {
  href: string;
  /** Full label for the ribbon (md+). */
  label: string;
  /** Short label for the compact mobile tab. */
  short: string;
  /** Book title when the entry resumes a specific book. */
  bookTitle?: string;
  kind: "visitor" | "library" | "continue";
}

const VISITOR: StudioEntry = {
  href: "/studio",
  label: "Open the Studio",
  short: "Studio",
  kind: "visitor",
};

/**
 * Where the header's primary action should take this reader:
 *  - someone with a book open recently on this device → straight back into it
 *    (guests included: their anonymous library is real work too)
 *  - a signed-in reader without one → their library
 *  - everyone else → the Studio pitch
 *
 * Starts as the visitor entry on the server and first client render, so the
 * markup hydrates cleanly, then personalises once auth and storage are known.
 */
export function useStudioEntry(): StudioEntry {
  const ready = useAuthStore((s) => s.ready);
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const signedIn = useAuthStore((s) => Boolean(s.user) && !s.user?.isAnonymous);
  const [lastBook, setLastBook] = useState<LastBook | null>(null);

  useEffect(() => {
    setLastBook(ready ? readLastBook(uid) : null);
  }, [ready, uid]);

  if (!ready) return VISITOR;
  if (lastBook) {
    return {
      href: studioPath(lastBook.id),
      label: "Continue",
      short: "Continue",
      bookTitle: lastBook.title,
      kind: "continue",
    };
  }
  if (signedIn) {
    return { href: "/studio", label: "Your library", short: "Library", kind: "library" };
  }
  return VISITOR;
}
