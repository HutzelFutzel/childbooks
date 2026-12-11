/** At most three distinct, short subtitle ideas, none repeating the title. */
export function cleanSubtitleIdeas(ideas: readonly string[] | undefined, title: string): string[] {
  const key = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = new Set([key(title)]);
  const out: string[] = [];
  for (const raw of ideas ?? []) {
    const idea = raw.trim().replace(/^["'“”„«»]+|["'“”„«»]+$/g, "").trim();
    if (!idea || idea.length > 80 || seen.has(key(idea))) continue;
    seen.add(key(idea));
    out.push(idea);
    if (out.length === 3) break;
  }
  return out;
}
