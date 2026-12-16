/**
 * The parent's writing rules for every book: kept on their account and laid
 * under each book's own rules before any writing step runs.
 *
 * A book's own rule wins: an account rule about the same word as one of the
 * book's rules is left out, so "Mommy, not Mama" for one book is not fought by
 * "Mama, not Mommy" for all of them. Together they stay inside the rule cap,
 * the book's first.
 */
import type { StoryBrief } from "../types";
import { HOUSE_RULE_MAX_CHARS, HOUSE_RULES_MAX, isTaskRule, parseHouseRules } from "./wordCraft";

/** Most rules an account keeps (a book keeps up to HOUSE_RULES_MAX, its own first). */
export const ACCOUNT_RULES_MAX = 8;
/** Longest text the account page sends. */
export const ACCOUNT_RULES_MAX_CHARS = 2000;

export interface CleanAccountRules {
  /** The rules as stored: one per line, trimmed, capped. Empty when there are none. */
  text: string;
  rules: string[];
  /** Rules left out because they address the writer, not the story. */
  refused: string[];
  /** Rules beyond the cap. */
  dropped: string[];
}

/** The account's rules as they are stored and shown: one per line, task-like ones refused, at most ACCOUNT_RULES_MAX. */
export function cleanAccountRules(text: unknown): CleanAccountRules {
  const raw = typeof text === "string" ? text.slice(0, ACCOUNT_RULES_MAX_CHARS) : "";
  const refused: string[] = [];
  const lines = raw
    .split(/\n|;/)
    .map((r) => r.replace(/^[\s\-–•*\d.)]+/, "").trim().slice(0, HOUSE_RULE_MAX_CHARS))
    .filter(Boolean)
    .filter((r) => {
      if (!isTaskRule(r)) return true;
      refused.push(r);
      return false;
    });
  const all = uniqueRules(lines);
  const rules = all.slice(0, ACCOUNT_RULES_MAX);
  return { text: rules.join("\n"), rules, refused, dropped: all.slice(ACCOUNT_RULES_MAX) };
}

function uniqueRules(rules: readonly string[]): string[] {
  const seen = new Set<string>();
  return rules.filter((rule) => {
    const key = rule.toLowerCase().replace(/[.!]+$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** One book's rules and the account's, as one list: the book's first, account rules that clash with them left out. */
export function mergeHouseRules(bookText: string | null | undefined, accountText: string | null | undefined): string {
  const book = parseHouseRules(bookText);
  const account = parseHouseRules(accountText);
  if (account.rules.length === 0) return book.rules.join("\n");
  const bookWords = new Set(
    [...book.swaps.flatMap((s) => [s.use, s.avoid]), ...book.banned].map((w) => w.toLowerCase()),
  );
  const clashes = (rule: string) => {
    const one = parseHouseRules(rule);
    const words = [...one.swaps.flatMap((s) => [s.use, s.avoid]), ...one.banned].map((w) => w.toLowerCase());
    return words.some((w) => bookWords.has(w));
  };
  const fromAccount = account.rules.slice(0, ACCOUNT_RULES_MAX).filter((rule) => !clashes(rule));
  return uniqueRules([...book.rules, ...fromAccount]).slice(0, HOUSE_RULES_MAX).join("\n");
}

/** The brief with the account's rules laid under its own. Unchanged when the account has none. */
export function withAccountRules<T extends StoryBrief | null | undefined>(brief: T, accountText: string | null | undefined): T {
  if (!brief || !accountText?.trim()) return brief;
  const merged = mergeHouseRules(brief.details?.rules?.text, accountText);
  if (!merged) return brief;
  return { ...brief, details: { ...(brief.details ?? {}), rules: { ...(brief.details?.rules ?? {}), text: merged } } } as T;
}
