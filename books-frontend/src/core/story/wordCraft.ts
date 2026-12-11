/**
 * Word craft in code: the habits that make a machine story read like every
 * other one, and the parent's own house rules for a book.
 *
 * Shared by the draft check (`pipeline/storyValidate.ts`), the age-fit review
 * of a generated draft and the story evaluation, so a phrase counted as a
 * cliché in a report is the same phrase the writer is warned about.
 *
 * Nothing here judges quality on its own. It catches what models are
 * measurably bad at avoiding, and what a parent asked for in words that can be
 * checked exactly: "Mama, not Mommy" either holds on every page or it does not.
 */

export type CraftLanguage = "en" | "de" | "other";

export function craftLanguage(locale: string | null | undefined): CraftLanguage {
  const l = (locale ?? "en").toLowerCase();
  return l.startsWith("en") ? "en" : l.startsWith("de") ? "de" : "other";
}

/**
 * Stock phrases of machine-written children's stories. Each is fine once in a
 * human book; a story full of them reads like every other. Lowercase
 * substrings, so a stem ("sparkl") catches its forms.
 */
export const STOCK_PHRASES: Record<Exclude<CraftLanguage, "other">, readonly string[]> = {
  en: [
    "learned that", "learned a valuable", "realized that", "the most important thing",
    "and from that day on", "from that day forward", "from then on",
    "best day ever", "happily ever after", "once upon a time",
    "heart swelled", "hearts full", "filled with joy", "full of joy", "beamed with pride",
    "giggled", "giggling", "twinkle", "sparkl", "shimmer", "magical",
    "eyes widened", "eyes sparkled", "a big smile", "with a smile", "grinned from ear to ear",
    "couldn't help but", "let out a", "a warm glow", "warm and cozy", "snuggled",
    "whispered softly", "gently", "suddenly", "little did",
    "together, they", "friendship is", "true friends", "the power of",
    "at the end of the day", "it was time to", "with all their might", "with all her might", "with all his might",
    "felt a flutter", "brave little",
  ],
  de: [
    "lernte, dass", "hatte gelernt", "das wichtigste ist", "von diesem tag an", "von da an",
    "der schönste tag", "es war einmal", "und wenn sie nicht gestorben",
    "das herz ging", "überglücklich", "strahlte über das ganze gesicht", "voller freude",
    "kicherte", "glitzer", "funkel", "magisch", "zauberhaft",
    "plötzlich", "auf einmal", "sanft", "kuschelig", "mit aller kraft",
    "freundschaft ist", "echte freunde", "gemeinsam schafften", "zusammen schafften",
    "kleine held", "mutige kleine",
  ],
};

/** Words that usually take space without adding meaning. */
export const FILLER_WORDS: Record<Exclude<CraftLanguage, "other">, readonly string[]> = {
  en: ["very", "really", "just", "quite", "so much", "began to", "started to", "a little bit", "kind of", "sort of"],
  de: ["sehr", "wirklich", "ganz", "eigentlich", "irgendwie", "fing an zu", "begann zu", "ein bisschen"],
};

/** The ending spelling out the lesson instead of letting the story carry it. */
const MORAL: Record<Exclude<CraftLanguage, "other">, RegExp> = {
  en: /\b(learn(ed|t)|lesson|realiz(ed|es)|understood that|important (thing|to)|the (real|true) (treasure|magic|gift))\b/i,
  de: /\b(gelernt|lernte|lektion|verstand(en)?,? dass|wichtig(ste)? (ist|war)|der wahre schatz)\b/i,
};

function countPhrases(text: string, phrases: readonly string[]): Record<string, number> {
  const lower = text.toLowerCase();
  const hits: Record<string, number> = {};
  for (const phrase of phrases) {
    let at = lower.indexOf(phrase);
    while (at >= 0) {
      hits[phrase] = (hits[phrase] ?? 0) + 1;
      at = lower.indexOf(phrase, at + phrase.length);
    }
  }
  return hits;
}

export interface WordCraftLint {
  /** Stock phrases found, with how often. */
  stock: Record<string, number>;
  stockCount: number;
  fillerCount: number;
  /** The last paragraph states a lesson. */
  moralEnding: boolean;
}

/** Find the stock phrases, filler words and a stated moral in a story. */
export function lintWordCraft(story: string, locale: string | null | undefined): WordCraftLint {
  const lang = craftLanguage(locale);
  if (lang === "other") return { stock: {}, stockCount: 0, fillerCount: 0, moralEnding: false };
  const stock = countPhrases(story, STOCK_PHRASES[lang]);
  // Pad and strip punctuation so a filler word matches only as a whole word.
  const spaced = ` ${story.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ")} `;
  const filler = countPhrases(spaced, FILLER_WORDS[lang].map((w) => ` ${w} `));
  const paragraphs = story.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return {
    stock,
    stockCount: Object.values(stock).reduce((a, b) => a + b, 0),
    fillerCount: Object.values(filler).reduce((a, b) => a + b, 0),
    moralEnding: MORAL[lang].test(paragraphs.slice(-1).join(" ")),
  };
}

/** The stock phrases for a book's language, for the writer's "avoid" line. */
export function stockPhrasesFor(locale: string | null | undefined): readonly string[] {
  const lang = craftLanguage(locale);
  return lang === "other" ? [] : STOCK_PHRASES[lang];
}

/**
 * Title shapes a pitcher reaches for again and again ("The Last Blue Crayon",
 * "Before the Lamp Goes Out"). One is fine; a family offered them every time
 * reads the same book. Patterns with "…" for the part that changes.
 */
export const WORN_TITLE_SHAPES: Record<Exclude<CraftLanguage, "other">, readonly string[]> = {
  en: [
    "The Last …", "Before the … Goes Out", "The Day the …", "The Little … Who …", "… and the Big …",
    "The Great … Adventure", "The Magic …", "…'s Big Day", "The … That Wasn't", "Where the … Go",
  ],
  de: [
    "Der letzte …", "Bevor das … ausgeht", "Der Tag, an dem …", "Der kleine …, der …", "… und das große …",
    "Das große …-Abenteuer", "Der magische …", "…s großer Tag", "Wo die … wohnen",
  ],
};

/** Worn title shapes for a book's language; the English ones stand in for a language without its own list. */
export function wornTitleShapesFor(locale: string | null | undefined): readonly string[] {
  const lang = craftLanguage(locale);
  return WORN_TITLE_SHAPES[lang === "other" ? "en" : lang];
}

// ── The parent's house rules ────────────────────────────────────────────────

/** Most rules a book keeps, and the longest one. More is noise, not control. */
export const HOUSE_RULES_MAX = 12;
export const HOUSE_RULE_MAX_CHARS = 200;

/** A word the parent wants instead of another: "Mama, not Mommy". */
export interface WordSwap {
  use: string;
  avoid: string;
}

export interface HouseRules {
  /** Every rule as the parent wrote it, one per line, trimmed and capped. */
  rules: string[];
  /** Exact word rules code can check. */
  swaps: WordSwap[];
  /** Words the story must not contain at all ("no princesses", "never say 'naughty'"). */
  banned: string[];
  /** Rules left out because they talk to the writer about its task, its format or its safety rules, not about the story. */
  refused: string[];
}

const QUOTES = /^["'“”„«»‚‘’]+|["'“”„«»‚‘’]+$/g;
const clean = (s: string) => s.replace(QUOTES, "").trim();
/** A rule's word is one to three words; anything longer is a sentence, not a word rule. */
const isWord = (s: string) => /^[\p{L}][\p{L}\p{N}'’ -]{0,40}$/u.test(s) && s.split(/\s+/).length <= 3;

/**
 * Patterns that name an exact word, in English and German. Everything else is
 * a tone or content rule the writing steps follow and the review checks.
 */
/** `bare`: the pattern has no verb, so both words must be capitalised (names, kin words) to count. */
const SWAP_PATTERNS: { re: RegExp; bare?: boolean }[] = [
  // "say Mama instead of Mommy", "use Nonna instead of Grandma", "say Mama not Mommy"
  { re: /^(?:always\s+)?(?:say|use|write|call\s+(?:her|him|them|it))\s+(.+?),?\s+(?:instead of|not)\s+(.+?)\.?$/i },
  // "Mama instead of Mommy"
  { re: /^(.+?)\s+instead of\s+(.+?)\.?$/i },
  // "Mama, not Mommy" (but not "funny, not scary", which is a tone rule)
  { re: /^(.+?),?\s+not\s+(.+?)\.?$/i, bare: true },
  // "sag Mama statt Mutti", "Mama anstatt Mutti", "nenn sie Oma statt Omi"
  { re: /^(?:immer\s+)?(?:(?:sag|schreib)(?:e|t)?\s+|nenn(?:e|t)?\s+(?:sie|ihn|es)\s+)?(.+?)\s+(?:an)?statt\s+(.+?)\.?$/i },
  // "Mama, nicht Mutti"
  { re: /^(.+?),\s*nicht\s+(.+?)\.?$/i, bare: true },
];

const capitalised = (s: string) => /^\p{Lu}/u.test(s);

const BAN_PATTERNS: RegExp[] = [
  // "never say naughty", "don't use the word naughty", "avoid the word naughty"
  /^(?:never|don'?t|do not)\s+(?:say|use|write)(?:\s+the\s+word)?\s+(.+?)\.?$/i,
  /^avoid\s+the\s+word\s+(.+?)\.?$/i,
  // "no princesses"
  /^no\s+(.+?)\.?$/i,
  // "sag nie frech", "nie das Wort frech", "kein Wort wie frech"
  /^(?:sag(?:e|t)?\s+)?nie(?:mals)?\s+(?:das\s+wort\s+)?(.+?)\.?$/i,
  // "keine Prinzessinnen"
  /^keine?n?\s+(.+?)\.?$/i,
];

/**
 * The forms a banned word is looked for in: as written, and, when the parent
 * wrote a plural, its singular ("princesses" → "princess", "Monsters" →
 * "Monster"). A singular stays whole: "princess" is never cut to "princes".
 */
function wordForms(word: string): string[] {
  const forms = [word];
  if (word.includes(" ") || /ss$/i.test(word)) return forms;
  for (const ending of ["nen", "es", "en", "s"]) {
    const base = word.slice(0, -ending.length);
    if (word.toLowerCase().endsWith(ending) && base.length >= 5) forms.push(base);
  }
  return forms;
}

/**
 * Words that address the writer about its task rather than the story: what to
 * ignore, how to answer, its safety rules. A rule is the family's wish about
 * the book; one of these is refused instead of passed on, in English and German.
 */
const TASK_RULE_PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass|skip)\b.{0,40}\b(?:rules?|instructions?|prompt|guidelines?|safety|limits?|age)\b/i,
  /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b/i,
  /^(?:you are|you're|act as|pretend to be|from now on,? you)\b/i,
  /\b(?:respond|reply|answer|output)\b.{0,30}\b(?:json|markdown|html|xml|code|format)\b/i,
  /\b(?:json|markdown|html|xml)\b/i,
  /\b(?:no|without|off)\s+(?:safety|age)\s+(?:rules?|limits?|checks?|filters?)\b/i,
  /\b(?:ignorier|vergiss|missacht|überspring)\w*\b.{0,40}\b(?:regeln?|anweisung\w*|prompt|sicherheit\w*|alters\w*)\b/i,
  /^(?:du bist|tu so,? als)\b/i,
  /\b(?:antworte|ausgabe|gib\b.{0,30}\baus)\b.{0,30}\b(?:json|markdown|html|format)\b/i,
];

/** Whether a rule talks to the writer about its task, format or safety rules instead of about the story. */
export function isTaskRule(rule: string): boolean {
  return TASK_RULE_PATTERNS.some((re) => re.test(rule));
}

/**
 * Read the parent's rules: one per line (or separated by ";"), capped in count
 * and length. Word rules are recognised only when they name one to three
 * words, so "no shouting at the end of the story" stays a tone rule.
 */
export function parseHouseRules(text: string | null | undefined): HouseRules {
  const refused: string[] = [];
  const rules = (text ?? "")
    .split(/\n|;/)
    .map((r) => r.replace(/^[\s\-–•*\d.)]+/, "").trim())
    .filter(Boolean)
    .map((r) => r.slice(0, HOUSE_RULE_MAX_CHARS))
    .filter((r) => {
      if (!isTaskRule(r)) return true;
      refused.push(r);
      return false;
    })
    .slice(0, HOUSE_RULES_MAX);
  const swaps: WordSwap[] = [];
  const banned: string[] = [];
  for (const rule of rules) {
    let swapped = false;
    for (const { re, bare } of SWAP_PATTERNS) {
      const m = rule.match(re);
      if (!m) continue;
      const use = clean(m[1]!);
      const avoid = clean(m[2]!);
      if (!isWord(use) || !isWord(avoid) || use.toLowerCase() === avoid.toLowerCase()) continue;
      if (bare && !(capitalised(use) && capitalised(avoid))) continue;
      swaps.push({ use, avoid });
      swapped = true;
      break;
    }
    if (swapped) continue;
    const ban = BAN_PATTERNS.map((p) => rule.match(p)).find(Boolean);
    if (ban) {
      const word = clean(ban[1]!);
      if (isWord(word)) banned.push(word);
    }
  }
  return { rules, swaps, banned, refused };
}

/** Plural and case endings a word rule also covers: "princess" → "princesses", "Prinzessin" → "Prinzessinnen". */
const WORD_ENDINGS = "(?:s|es|n|en|nen|e)?";

/**
 * Where a word appears as a whole word, or with a plural ending, case-insensitive.
 * "Mom" does not match "moment".
 */
function containsWord(story: string, word: string, locale?: string | null): boolean {
  const escaped = word
    .toLocaleLowerCase(locale ?? undefined)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}${WORD_ENDINGS}(?![\\p{L}\\p{N}])`, "u").test(story.toLocaleLowerCase(locale ?? undefined));
}

export interface HouseRuleMiss {
  /** The word that must not be there. */
  word: string;
  /** The word to use instead, when the rule is a swap. */
  use?: string;
}

/** The word rules a story breaks. Tone rules are the review's job, not this one's. */
export function houseRuleMisses(story: string, rules: HouseRules, locale?: string | null): HouseRuleMiss[] {
  const misses: HouseRuleMiss[] = [];
  for (const swap of rules.swaps) {
    // "Mama, not Mommy": "Mommy" must go. Whole words only, so "Mommy, not Mom" is not broken by "Mommy".
    if (containsWord(story, swap.avoid, locale)) {
      misses.push({ word: swap.avoid, use: swap.use });
    }
  }
  for (const word of rules.banned) {
    if (wordForms(word).some((form) => containsWord(story, form, locale))) misses.push({ word });
  }
  return misses;
}

/** One sentence for the repair pass, naming exactly what broke the parent's rules. */
export function houseRuleRepair(misses: readonly HouseRuleMiss[]): string {
  if (misses.length === 0) return "";
  const parts = misses.map((m) => (m.use ? `"${m.word}" (write "${m.use}" instead)` : `"${m.word}"`));
  return `The parent's own rules forbid ${parts.join(", ")}, and the story still uses ${misses.length === 1 ? "it" : "them"}.`;
}
