import { backendFetch } from "./backend";

/** What the backend kept of the rules sent, and what it left out. */
export interface SavedWritingRules {
  text: string;
  rules: string[];
  /** Left out because they talk to the writer about its task, not about the story. */
  refused: string[];
  /** Past the most an account keeps. */
  dropped: string[];
}

/**
 * Save the parent's rules for every book (empty text clears them). The backend
 * is their only writer; the profile subscription brings the stored rules back.
 */
export async function saveWritingRules(text: string): Promise<SavedWritingRules | null> {
  try {
    const res = await backendFetch("/account/writing-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) return null;
    return (await res.json()) as SavedWritingRules;
  } catch {
    return null;
  }
}
