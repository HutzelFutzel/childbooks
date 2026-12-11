/**
 * What a family has already been pitched: the angles and the working titles of
 * their recent story ideas, so the next ideas are new to them.
 *
 * Dealing angles at random (`premiseAngles.ts`) keeps one round of ideas
 * varied, but across rounds and books a family met the same few shapes again,
 * and the titles drifted to the same few forms ("The Last Blue Crayon",
 * "Before the Lamp Goes Out"). The memory is short and recent on purpose: an
 * angle may come back once the family has seen the others.
 *
 * Kept on the profile (`users/{uid}.storyIdeas`), written only by the backend,
 * so it is in the data export and erased with the account. It holds titles,
 * never the story text.
 */

export interface StoryIdeaMemory {
  /** Angle ids, newest first. */
  angles: { id: string; at: number }[];
  /** Working titles, newest first. */
  titles: { title: string; at: number }[];
}

/** Titles remembered: enough to see a pattern, short enough to fit a prompt. */
export const IDEA_MEMORY_TITLES = 24;
/** Angles remembered: about one full round of a band's angles. */
export const IDEA_MEMORY_ANGLES = 16;
/** Titles shown to the pitcher. */
export const IDEA_MEMORY_PROMPT_TITLES = 12;
const TITLE_MAX = 120;

export function emptyIdeaMemory(): StoryIdeaMemory {
  return { angles: [], titles: [] };
}

/** A stored memory, read defensively: anything malformed is dropped, the rest kept. */
export function cleanIdeaMemory(raw: unknown): StoryIdeaMemory {
  if (!raw || typeof raw !== "object") return emptyIdeaMemory();
  const value = raw as { angles?: unknown; titles?: unknown };
  const angles = Array.isArray(value.angles)
    ? value.angles
        .filter((a): a is { id: string; at: number } => Boolean(a) && typeof a.id === "string" && typeof a.at === "number")
        .map((a) => ({ id: a.id.slice(0, 60), at: a.at }))
    : [];
  const titles = Array.isArray(value.titles)
    ? value.titles
        .filter((t): t is { title: string; at: number } => Boolean(t) && typeof t.title === "string" && typeof t.at === "number")
        .map((t) => ({ title: t.title.trim().slice(0, TITLE_MAX), at: t.at }))
        .filter((t) => t.title)
    : [];
  return { angles: angles.slice(0, IDEA_MEMORY_ANGLES), titles: titles.slice(0, IDEA_MEMORY_TITLES) };
}

/** The memory with these ideas added as the newest; repeats move to the front, the oldest fall off. */
export function rememberIdeas(
  memory: StoryIdeaMemory,
  ideas: readonly { angle?: string; title?: string }[],
  now: number,
): StoryIdeaMemory {
  const angles = [...ideas.map((i) => i.angle?.trim()).filter((a): a is string => Boolean(a)).map((id) => ({ id, at: now }))];
  const titles = [...ideas.map((i) => i.title?.trim().slice(0, TITLE_MAX)).filter((t): t is string => Boolean(t)).map((title) => ({ title, at: now }))];
  const seenAngles = new Set<string>();
  const seenTitles = new Set<string>();
  return {
    angles: [...angles, ...memory.angles]
      .filter((a) => (seenAngles.has(a.id) ? false : (seenAngles.add(a.id), true)))
      .slice(0, IDEA_MEMORY_ANGLES),
    titles: [...titles, ...memory.titles]
      .filter((t) => {
        const key = t.title.toLocaleLowerCase();
        return seenTitles.has(key) ? false : (seenTitles.add(key), true);
      })
      .slice(0, IDEA_MEMORY_TITLES),
  };
}

/** Recently used angle ids, oldest last; dealing puts these behind the fresh ones. */
export function recentAngleIds(memory: StoryIdeaMemory | null | undefined): string[] {
  return (memory?.angles ?? []).map((a) => a.id);
}

/** The titles the pitcher is told the family has already seen. */
export function recentTitles(memory: StoryIdeaMemory | null | undefined): string[] {
  return (memory?.titles ?? []).slice(0, IDEA_MEMORY_PROMPT_TITLES).map((t) => t.title);
}
