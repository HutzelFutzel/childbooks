/**
 * Names the reader typed, resolved to the things in the book.
 *
 * The interpreter passes names, never ids it invented: "Amanda", "the dog",
 * "watercolor". This finds the one thing each name means, or reports that
 * several match (the chat asks which) or none does. Matching forgives case,
 * accents and one typo on longer names, and nothing looser — a wrong match
 * redraws the wrong child.
 */
import { briefOf, namedCast } from "../../story/brief";
import { kinRole } from "../kinship";
import type { Anchor, Project, StoryCastMember } from "../../types";

export type Resolution<T> =
  | { kind: "one"; value: T }
  | { kind: "many"; values: T[] }
  | { kind: "none" };

export function foldName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’`]s\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length]![b.length]!;
}

/** Best matches for a name among labelled things: exact first, then first-name, then one typo. */
export function matchByName<T>(name: string, items: readonly T[], labels: (item: T) => string[]): Resolution<T> {
  const wanted = foldName(name);
  if (!wanted) return { kind: "none" };
  const tiers: ((label: string) => boolean)[] = [
    (label) => label === wanted,
    (label) => label.split(" ")[0] === wanted || wanted.split(" ")[0] === label,
    (label) => wanted.length >= 4 && distance(label, wanted) <= 1,
  ];
  for (const tier of tiers) {
    const hits = items.filter((item) => labels(item).map(foldName).some(tier));
    if (hits.length === 1) return { kind: "one", value: hits[0]! };
    if (hits.length > 1) return { kind: "many", values: hits };
  }
  return { kind: "none" };
}

export function castOf(project: Project): StoryCastMember[] {
  return namedCast(briefOf(project.config)).filter((member) => member.name.trim());
}

/**
 * The one person a name means. A name or an alias wins; failing that, a family word
 * ("dad", "Vater", "my father") finds the one person who is that, by name or by alias.
 * Two fathers are "many", so the chat asks which, exactly as it does for two Sams.
 */
export function resolvePerson(project: Project, name: string): Resolution<StoryCastMember> {
  const cast = castOf(project);
  const named = matchByName(name, cast, (member) => [member.name, ...(member.aliases ?? [])]);
  if (named.kind !== "none") return named;
  const role = kinRole(name);
  if (!role) return named;
  const kin = cast.filter((member) => [member.name, ...(member.aliases ?? [])].some((label) => kinRole(label) === role));
  if (kin.length === 1) return { kind: "one", value: kin[0]! };
  if (kin.length > 1) return { kind: "many", values: kin };
  return named;
}

/**
 * Words that mean every person in the book, not one of them: "we all have pale
 * skin", "everyone wears glasses", "alle haben blonde Haare". A look said this
 * way belongs on each person; held for somebody called "everyone", it would
 * wait for a person who never arrives and the portraits would be invented.
 */
const EVERYONE_WORDS = new Set([
  "everyone", "everybody", "all", "all of them", "all of us", "them all", "us all", "we all", "they all",
  "we", "us", "each", "each of them", "each of us", "the whole family", "whole family",
  "the family", "family", "our family", "my family", "the people", "all the people", "everyone in the book",
  "alle", "jeder", "jede", "wir", "wir alle", "sie alle", "uns", "die ganze familie", "ganze familie",
  "die familie", "familie", "unsere familie", "meine familie", "alle personen",
]);

const TWINS_WORDS = new Set(["twins", "the twins", "both twins", "our twins", "my twins", "zwillinge", "die zwillinge", "beide zwillinge", "unsere zwillinge"]);

/**
 * The people a group word means, when it is not somebody's name: everyone in the
 * book for "we all", the twins for "the twins" when the book has exactly one pair.
 * Null when the words are not a group, or the group is not clear.
 */
export function resolveGroup(project: Project, words: string): StoryCastMember[] | null {
  const key = foldName(words);
  const cast = castOf(project);
  if (EVERYONE_WORDS.has(key)) return cast;
  if (TWINS_WORDS.has(key)) {
    const pairs = (briefOf(project.config).relations ?? []).filter((relation) => relation.type === "twins");
    if (pairs.length !== 1) return null;
    const twins = cast.filter((member) => pairs[0]!.ids.includes(member.id));
    return twins.length >= 2 ? twins : null;
  }
  return null;
}

export function resolveAnchor(project: Project, name: string): Resolution<Anchor> {
  const anchors = (project.anchors ?? []).filter((anchor) => anchor.type !== "character");
  return matchByName(name, anchors, (anchor) => [anchor.name, ...(anchor.aliasNames ?? [])]);
}

export function resolveOption<T extends { id: string; label: string }>(
  name: string,
  options: readonly T[],
): Resolution<T> {
  return matchByName(name, options, (option) => [option.id, option.label]);
}

/** Whole-word occurrences of a name in a text, across scripts. */
export function nameRegExp(name: string): RegExp {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
}

export function countMentions(text: string, name: string): number {
  if (!name.trim()) return 0;
  return text.match(nameRegExp(name))?.length ?? 0;
}
