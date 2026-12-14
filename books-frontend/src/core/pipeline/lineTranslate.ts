/**
 * A book's other languages, written from its lead line by line
 * (docs/MULTI_LANGUAGE.md, "Writing and translating").
 *
 * 1. The style card is read once from the lead (`book/styleCard.ts`); for the
 *    parent's own words a short call answers what code cannot.
 * 2. Names made of ordinary words ("Little Owl") are decided once per
 *    language, before any page, so every page says them the same way.
 * 3. Each page (or the story, before pages exist) is written in every
 *    language at the same time: one text per line id, never a line merged,
 *    split or moved, so what a page shows never changes.
 * 4. Each language is checked in parallel: its rhymes (the verse editor fixes
 *    flagged pairs, on the language's own rhyme rules), the age group's
 *    sentence length, and that everyone the lead names on a page is named
 *    on that page in the language too. A page that misses gets one repair.
 *
 * Nothing here writes the book: the result is a list of line writes for
 * `book/languageEdits.ts` → `withLineTexts` (each carries what the lead said,
 * so a write the lead has since moved past is dropped), the new names and the
 * style note. Lines the parent fixed by hand are rewritten only when the lead
 * changed under them, or when asked to (`force`).
 */
import { COVER_WORDS, coverWordLines } from "../book/coverLanguages";
import { z } from "zod";
import { getBookLanguage, type BookLanguageId } from "../config/bookLanguages";
import type { ProviderId } from "../config/options";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { PromptContext } from "../prompts/context";
import {
  buildBackTranslatePrompt,
  buildLanguageRevisePrompt,
  buildScopeAskPrompt,
  buildLinesTranslatePrompt,
  buildNamesTranslatePrompt,
  buildStyleReadPrompt,
} from "../prompts/bookLanguages";
import { resolveStoryCraftFor } from "../prompts/story";
import { createDefaultStoryBrief, wordCount } from "../story/brief";
import { checkVerse, type Pronouncer } from "../story/verse";
import { baseLanguage } from "../languages";
import type { Anchor, BookConfig, Project, ScreenplayDoc, StoryLine, StoryStyleNote } from "../types";
import { getCursor } from "../versioning";
import { bookLanguagesOf, leadLanguageOf, nameIn, isMultiLanguage } from "../book/bookLanguages";
import type { LineTextWrite } from "../book/languageEdits";
import { readStyleCard, styleCardLines, withStyleNote, type StyleCard } from "../book/styleCard";
import { SOFT_BREAK, isLineCurrent, joinLines, plainLine } from "../book/storyLines";
import { mapSettled } from "./concurrency";
import { withRetry } from "./retry";
import { splitSentences } from "./storyValidate";
import { applyVerseFixes, proposeVerseFixes } from "./storyVerse";

export interface TranslateModel {
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
}

/** Books one call under its step ("bookTranslate@de-DE"), for the cost per step and language. */
export type StepRunner = <T>(step: string, fn: () => Promise<T>) => Promise<T>;

const direct: StepRunner = (_step, fn) => fn();

/** One unit of writing: a page with lines, or the story's lines before pages exist (pageId null). */
export interface TranslateUnit {
  pageId: string | null;
  lines: StoryLine[];
  /** The page's people, places and things; null for the story (all of them). */
  anchorIds: string[] | null;
}

export interface LanguageCheck {
  lang: BookLanguageId;
  /** Lines written in this run. */
  written: number;
  /** none: prose, or a lead that does not rhyme; off: the parent chose to stay close. */
  rhymes: "ok" | "fixed" | "open" | "off" | "none";
  /** Pairs still not rhyming (or rhyming a word with itself). */
  rhymeFaults: number;
  /** Per page, who the lead names there and this language does not. */
  unnamed: { pageId: string | null; names: string[] }[];
  /** Sentences past the age group's ceiling that the lead does not have. */
  longSentences: number;
  /** Pages that could not be written (the call failed); they stay as they were. */
  failed: (string | null)[];
  /** The parent's hand fixes this run wrote over (the line changed under them, or `force`). */
  replaced: { pageId: string | null; lineId: string }[];
}

export interface BookTranslation {
  /** The language the run wrote from (absent: the lead). */
  source?: BookLanguageId;
  writes: LineTextWrite[];
  /** New names per language, by anchor id: merge into `config.languages.names`. */
  names: Partial<Record<BookLanguageId, Record<string, string>>>;
  /** The style read of own words, to store in `config.languages.style`. */
  style?: StoryStyleNote;
  checks: LanguageCheck[];
  /**
   * Set by the server when the run wrote no language at all because its calls
   * failed (see {@link translationFailed}); the run is recorded as failed.
   */
  outcome?: "failed";
}

/**
 * The languages this run was asked to write and wrote nothing in, because the
 * calls for them failed (not because everything was already up to date).
 */
export function languagesNotWritten(result: Pick<BookTranslation, "checks">): BookLanguageId[] {
  return result.checks.filter((check) => check.written === 0 && check.failed.length > 0).map((check) => check.lang);
}

/** No language got written and calls failed: the run failed, whatever it returned. */
export function translationFailed(result: Pick<BookTranslation, "checks" | "writes">): boolean {
  return result.writes.length === 0 && result.checks.length > 0 && languagesNotWritten(result).length === result.checks.length;
}

export interface TranslateBookInput {
  project: Project;
  /** The languages to write; every other language of the book when absent. */
  targets?: readonly BookLanguageId[];
  /** Only these pages (ids); every page when absent. */
  pageIds?: readonly string[];
  /** Write every line again, up-to-date ones and hand fixes included. */
  force?: boolean;
  /**
   * The language to write from; the lead when absent. Another language is the
   * source when the parent changed what happens in it (`book/languageScope.ts`):
   * every other language, the lead included, is written from it, and only
   * `lineIds` are written.
   */
  source?: BookLanguageId;
  /** Only these lines (ids), whether up to date or not. */
  lineIds?: readonly string[];
  translator: TranslateModel;
  /** The verse editor's model; null when it is switched off. */
  verse?: TranslateModel | null;
  /** The style read's model; null when it is switched off. */
  style?: TranslateModel | null;
  /** The pronouncing dictionary of a language that has one (English, on the server). */
  pronounceFor?: (lang: BookLanguageId) => Pronouncer | null;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
  /** Pages written at once per language (languages always run at the same time). */
  concurrency?: number;
}

const linesSchema = z.object({ lines: z.array(z.object({ id: z.string(), text: z.string() })) });
const namesSchema = z.object({ names: z.array(z.object({ id: z.string(), name: z.string() })) });
const styleSchema = z.object({ rhymes: z.boolean(), tone: z.string() });

/** Context around a page: this much of the lead before and after it. */
const CONTEXT_CHARS = 900;

function docOf(project: Project): ScreenplayDoc | null {
  return project.screenplay ? getCursor(project.screenplay).content : null;
}

/** What the book is written in now: its pages with lines, or its story lines before pages exist. */
export function translateUnitsOf(project: Project): TranslateUnit[] {
  // The cover's title and subtitle travel with the words, as a unit of their own (`coverLanguages.ts`).
  const cover = isMultiLanguage(project.config) ? coverWordLines(project) : [];
  const coverUnit: TranslateUnit[] = cover.length > 0 ? [{ pageId: COVER_WORDS, lines: cover, anchorIds: [] }] : [];
  const lined = (docOf(project)?.spreads ?? []).filter((spread) => spread.lines && spread.lines.length > 0);
  if (lined.length > 0) return [...coverUnit, ...lined.map((spread) => ({ pageId: spread.id, lines: spread.lines!, anchorIds: spread.anchorIds ?? [] }))];
  const story = project.config.storyLines ?? [];
  return story.length > 0 ? [...coverUnit, { pageId: null, lines: story, anchorIds: null }] : coverUnit;
}

/** A line's text as one line for a model: soft breaks become spaces. */
export function flatLine(text: string | undefined): string {
  return plainLine(text).split(SOFT_BREAK).join(" ").replace(/\s+/gu, " ").trim();
}

/** A model's line, cleaned: one line, no breaks, no runs of spaces. */
function cleanModelLine(text: string): string {
  return text.replace(/[\r\n\u2028\u2029]+/gu, " ").replace(/\s+/gu, " ").trim();
}

function unitText(lines: readonly StoryLine[], lang: BookLanguageId, texts?: ReadonlyMap<string, string>): string {
  return joinLines(
    lines.map((line) => ({ ...line, text: { ...line.text, [lang]: texts?.get(line.id) ?? flatLine(line.text[lang]) } })),
    lang,
  );
}

const lower = (text: string) => text.toLocaleLowerCase();

/** Little words a name may start with, never what it is found by. */
const NAME_SMALL_WORDS = new Set(
  "the a an der die das den dem des ein eine einen einem einer le la les un une l el los las il lo gli het een de du het del della".split(" "),
);

/**
 * Whether a text names something: one of the name's words (articles left
 * out), without its last two letters when long (so "Bär" is found in
 * "Bären", "owl" in "owls"), appears in the text. Generous on purpose: it
 * looks for a name gone missing, not for a perfect match.
 */
export function mentions(text: string, name: string): boolean {
  const words = lower(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 2 && !NAME_SMALL_WORDS.has(word));
  if (words.length === 0) return false;
  const said = lower(text);
  return words.some((word) => said.includes(word.length > 4 ? word.slice(0, Math.max(3, word.length - 2)) : word));
}

/** Who the lead names on a page and the language does not, in the language's names. */
export function unnamedOnPage(
  config: BookConfig,
  anchors: readonly Anchor[],
  unit: TranslateUnit,
  lang: BookLanguageId,
  names: Record<string, string> | undefined,
  texts: ReadonlyMap<string, string>,
  source: BookLanguageId = leadLanguageOf(config),
): string[] {
  const lead = leadLanguageOf(config);
  const sourceText = unitText(unit.lines, source);
  const target = unitText(unit.lines, lang, texts);
  const shown = unit.anchorIds ? anchors.filter((anchor) => unit.anchorIds!.includes(anchor.id)) : anchors;
  const out: string[] = [];
  for (const anchor of shown) {
    if (!mentions(sourceText, nameIn(config, anchor, source))) continue;
    const said = lang === lead ? anchor.name : names?.[anchor.id] ?? nameIn(config, anchor, lang);
    if (!mentions(target, said)) out.push(said);
  }
  return out;
}

/** Sentences past the age group's ceiling (with its tolerance). */
function longSentenceCount(text: string, limit: number): number {
  if (limit <= 0) return 0;
  const over = Math.round(limit * 1.25);
  return splitSentences(text).filter((sentence) => wordCount(sentence) > over).length;
}

/** The lines of a call under short keys (L1, L2…), so a model never mangles a real id. */
function keyed(lines: readonly StoryLine[], textOf: (line: StoryLine) => string): { text: string; idOf: Map<string, string> } {
  const idOf = new Map<string, string>();
  const rows = lines.map((line, index) => {
    const key = `L${index + 1}`;
    idOf.set(key, line.id);
    return `${key}: ${textOf(line)}`;
  });
  return { text: rows.join("\n"), idOf };
}

async function callLines(
  model: TranslateModel,
  prompt: { system: string; user: string },
  schemaName: string,
  idOf: Map<string, string>,
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const result = await withRetry(
    () =>
      getTextProvider(model.provider).generateStructured<z.infer<typeof linesSchema>>(model.creds, {
        model: model.model,
        schema: linesSchema,
        schemaName,
        temperature: 0.5,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        signal,
      }),
    { signal },
  );
  const out = new Map<string, string>();
  for (const row of result.lines ?? []) {
    const id = idOf.get(row.id.trim());
    const text = cleanModelLine(row.text ?? "");
    if (id && text && !out.has(id)) out.set(id, text);
  }
  return out;
}

/** The style card, with what a short call reads of own words when code cannot tell. */
export async function readBookStyle(input: {
  project: Project;
  lines: readonly StoryLine[];
  model?: TranslateModel | null;
  pronounce?: Pronouncer | null;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
}): Promise<{ card: StyleCard; note?: StoryStyleNote }> {
  const { project, lines, model, pronounce, prompts, signal } = input;
  const run = input.run ?? direct;
  const reading = readStyleCard(project.config, lines, { pronounce, prompts });
  if (!reading.needsModel || !model) return { card: reading.card };
  const lead = leadLanguageOf(project.config);
  try {
    const prompt = buildStyleReadPrompt({ lang: lead, story: unitText(lines, lead) }, prompts);
    const result = await run("bookStyle", () =>
      withRetry(
        () =>
          getTextProvider(model.provider).generateStructured<z.infer<typeof styleSchema>>(model.creds, {
            model: model.model,
            schema: styleSchema,
            schemaName: "book_style",
            temperature: 0,
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
            signal,
          }),
        { retries: 1, signal },
      ),
    );
    const tone = result.tone.trim().split(/\s+/u).slice(0, 6).join(" ");
    const note: StoryStyleNote = { of: reading.signature, rhymes: reading.rhymesKnown ? reading.card.rhymes : Boolean(result.rhymes), ...(tone ? { tone } : {}) };
    return { card: withStyleNote(reading.card, note, reading.rhymesKnown), note };
  } catch (err) {
    if (signal?.aborted) throw err;
    // An unread style is not a reason to stop: translate as the code read it.
    return { card: reading.card };
  }
}

/**
 * What the people, places and things made of ordinary words are called in a
 * language, decided once before the pages. Never a person's name the parent
 * gave (a cast member, or a name they chose), never one the language has.
 */
export async function nameTranslations(input: {
  config: BookConfig;
  anchors: readonly Anchor[];
  lang: BookLanguageId;
  story: string;
  model: TranslateModel;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
}): Promise<Record<string, string>> {
  const { config, anchors, lang, story, model, prompts, signal } = input;
  const run = input.run ?? direct;
  const lead = leadLanguageOf(config);
  const known = config.languages?.names?.[lang] ?? {};
  const open = anchors.filter((anchor) => !anchor.castId && !anchor.nameEdited && !known[anchor.id] && mentions(story, anchor.name));
  if (open.length === 0) return {};
  const keys = new Map<string, Anchor>();
  const entries = open.map((anchor, index) => {
    const key = `N${index + 1}`;
    keys.set(key, anchor);
    return `${key}: ${anchor.name} [${anchor.type}]`;
  });
  const prompt = buildNamesTranslatePrompt({ lead, target: lang, entries: entries.join("\n"), story: story.slice(0, 6000) }, prompts);
  try {
    const result = await run(`bookNames@${lang}`, () =>
      withRetry(
        () =>
          getTextProvider(model.provider).generateStructured<z.infer<typeof namesSchema>>(model.creds, {
            model: model.model,
            schema: namesSchema,
            schemaName: "book_names",
            temperature: 0.2,
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
            signal,
          }),
        { signal },
      ),
    );
    const taken = new Set(anchors.map((anchor) => lower(nameIn(config, anchor, lang))));
    const out: Record<string, string> = {};
    for (const row of result.names ?? []) {
      const anchor = keys.get(row.id.trim());
      const name = cleanModelLine(row.name ?? "").slice(0, 80);
      if (!anchor || !name || out[anchor.id] || lower(name) === lower(anchor.name) || taken.has(lower(name))) continue;
      taken.add(lower(name));
      out[anchor.id] = name;
    }
    return out;
  } catch (err) {
    if (signal?.aborted) throw err;
    return {};
  }
}

interface UnitResult {
  unit: TranslateUnit;
  /** Texts written for the lines this run wrote. */
  texts: Map<string, string>;
  unnamed: string[];
  longSentences: number;
}

/** Problems of one page in a language, as a repair instruction (empty when none). */
function unitProblems(
  need: readonly StoryLine[],
  texts: ReadonlyMap<string, string>,
  lead: BookLanguageId,
  lang: BookLanguageId,
  unnamed: readonly string[],
  extraLong: number,
  limit: number,
): string[] {
  const problems: string[] = [];
  const missing = need.filter((line) => !texts.get(line.id));
  if (missing.length > 0) problems.push(`${missing.length} line(s) came back empty or missing; write every line`);
  const sameBase = baseLanguage(lead) === baseLanguage(lang);
  const untouched = sameBase
    ? []
    : need.filter((line) => {
        const source = flatLine(line.text[lead]);
        return wordCount(source) >= 4 && lower(texts.get(line.id) ?? "") === lower(source);
      });
  if (untouched.length > 0) problems.push(`${untouched.length} line(s) were left in the original language; write them in the target language`);
  if (unnamed.length > 0) problems.push(`the page must still name ${unnamed.map((name) => `"${name}"`).join(", ")} as the original does`);
  if (extraLong > 0) problems.push(`${extraLong} sentence(s) run past the ${limit}-word limit for this age; make them shorter`);
  return problems;
}

/** Write the book's other languages from its lead; see the file's comment. */
export async function translateBookLines(input: TranslateBookInput): Promise<BookTranslation> {
  const { project, translator, prompts, signal, force = false } = input;
  const run = input.run ?? direct;
  const config = project.config;
  const lead = leadLanguageOf(config);
  const all = bookLanguagesOf(config);
  const source = input.source && all.includes(input.source) ? input.source : lead;
  const fromLead = source === lead;
  // From another language, only named lines are written: what the parent changed.
  if (!fromLead && !input.lineIds?.length) return { source, writes: [], names: {}, checks: [] };
  const writable = all.filter((lang) => lang !== source);
  const targets = (input.targets ?? writable).filter((lang) => writable.includes(lang));
  const only = input.lineIds ? new Set(input.lineIds) : null;
  const anchors = project.anchors ?? [];
  const allUnits = translateUnitsOf(project);
  const units = input.pageIds ? allUnits.filter((unit) => unit.pageId !== null && input.pageIds!.includes(unit.pageId)) : allUnits;
  const empty: BookTranslation = { ...(fromLead ? {} : { source }), writes: [], names: {}, checks: [] };
  if (targets.length === 0 || units.length === 0) return empty;

  // The story's lines: the cover's title and subtitle are translated with them but never read as verse.
  const bookLines = allUnits.filter((unit) => unit.pageId !== COVER_WORDS).flatMap((unit) => unit.lines);
  const leadStory = unitText(bookLines, lead);
  const { card, note } = await readBookStyle({ project, lines: bookLines, model: input.style, pronounce: input.pronounceFor?.(lead) ?? null, prompts, signal, run });
  const craft = resolveStoryCraftFor(config.ageRangeId, prompts);
  const limit = craft.structure.maxSentenceWords;
  const isVerse = card.form === "verse";

  const writeLanguage = async (lang: BookLanguageId) => {
    const rhymeMode = lang === lead ? "rhyme" : config.languages?.rhyme?.[lang] ?? "rhyme";
    const rhymes = card.rhymes && rhymeMode === "rhyme";
    const newNames =
      lang === lead ? {} : await nameTranslations({ config, anchors, lang, story: leadStory, model: translator, prompts, signal, run });
    const names: Record<string, string> = { ...(config.languages?.names?.[lang] ?? {}), ...newNames };
    const sourceStory = fromLead ? leadStory : unitText(bookLines, source);
    const nameLines = anchors
      .filter((anchor) => mentions(sourceStory, nameIn(config, anchor, source)))
      .map((anchor) => {
        const from = nameIn(config, anchor, source);
        const said = lang === lead ? anchor.name : names[anchor.id] ?? anchor.name;
        return said === from ? `- ${from} (stays ${from})` : `- ${from} → ${said}`;
      })
      .join("\n");
    const styleText = styleCardLines(card);

    const writeUnit = async (unit: TranslateUnit): Promise<UnitResult | null> => {
      const need = unit.lines.filter(
        (line) => flatLine(line.text[source]) && (only ? only.has(line.id) : force || !isLineCurrent(line, lang, lead)),
      );
      if (need.length === 0) return null;
      const needIds = new Set(need.map((line) => line.id));
      const kept = unit.lines.filter((line) => !needIds.has(line.id) && flatLine(line.text[lang]));
      const at = allUnits.indexOf(unit);
      const before = at > 0 ? unitText(allUnits[at - 1]!.lines, source).slice(-CONTEXT_CHARS) : "";
      const after = at >= 0 && at + 1 < allUnits.length ? unitText(allUnits[at + 1]!.lines, source).slice(0, CONTEXT_CHARS) : "";
      const context = [before && `(before)\n${before}`, after && `(after)\n${after}`].filter(Boolean).join("\n");
      const { text: lines, idOf } = keyed(need, (line) => flatLine(line.text[source]));
      const keptText = kept.map((line) => `- ${flatLine(line.text[lang])}`).join("\n");
      const prompt = (repairInstruction?: string) =>
        buildLinesTranslatePrompt(
          {
            config,
            lead: source,
            target: lang,
            styleCard: styleText,
            rhymes: isVerse && rhymes && unit.pageId !== COVER_WORDS,
            stayClose: isVerse && card.rhymes && rhymeMode === "close" && unit.pageId !== COVER_WORDS,
            names: nameLines,
            context,
            kept: keptText,
            lines,
            repairInstruction,
          },
          prompts,
        );
      const leadLong = longSentenceCount(unitText(unit.lines, source), limit);
      const judge = (texts: Map<string, string>) => {
        const unnamed = unitPictureCheck(unit, texts);
        const long = isVerse ? 0 : Math.max(0, longSentenceCount(unitText(unit.lines, lang, texts), limit) - leadLong);
        const problems = unitProblems(need, texts, source, lang, unnamed, long, limit);
        return { unnamed, long, problems };
      };
      const unitPictureCheck = (unitArg: TranslateUnit, texts: Map<string, string>) =>
        unnamedOnPage(config, anchors, unitArg, lang, names, texts, source);

      const first = await run(`bookTranslate@${lang}`, () => callLines(translator, prompt(), "book_translate", idOf, signal));
      let texts = first;
      let verdict = judge(first);
      if (verdict.problems.length > 0) {
        try {
          const second = await run(`bookRepair@${lang}`, () =>
            callLines(translator, prompt(`${verdict.problems.join("; ")}.`), "book_translate", idOf, signal),
          );
          // The repair fills what the first left empty, and is kept when it is no worse.
          const merged = new Map(first);
          for (const [id, text] of second) merged.set(id, text);
          const again = judge(merged);
          if (again.problems.length <= verdict.problems.length) {
            texts = merged;
            verdict = again;
          }
        } catch (err) {
          if (signal?.aborted) throw err;
        }
      }
      return { unit, texts, unnamed: verdict.unnamed, longSentences: verdict.long };
    };

    const settled = await mapSettled(units, (unit) => writeUnit(unit), { concurrency: input.concurrency ?? 4 });
    if (signal?.aborted) throw signal.reason ?? new Error("aborted");
    const results: UnitResult[] = [];
    const failed: (string | null)[] = [];
    settled.forEach((entry, index) => {
      if (entry.status === "fulfilled") {
        if (entry.value) results.push(entry.value);
      } else failed.push(units[index]!.pageId);
    });

    // The verse in this language, read whole (a stanza can cross a page): fix the flagged pairs.
    const written = new Map<string, string>();
    for (const result of results) for (const [id, text] of result.texts) written.set(id, text);
    let rhymeState: LanguageCheck["rhymes"] = !isVerse || !card.rhymes ? "none" : rhymeMode === "close" ? "off" : "ok";
    let rhymeFaults = 0;
    if (rhymeState === "ok") {
      const rows = bookLines.filter((line) => flatLine(line.text[lead]));
      const rowText = (line: StoryLine) => written.get(line.id) ?? flatLine(line.text[lang]);
      const complete = rows.every((line) => rowText(line));
      if (complete) {
        const whole = joinLines(rows.map((line) => ({ ...line, text: { ...line.text, [lang]: rowText(line) } })), lang);
        const pronounce = input.pronounceFor?.(lang) ?? null;
        const faults = (text: string) =>
          checkVerse(text, { locale: lang, pronounce }).problems.filter((p) => p.kind === "noRhyme" || p.kind === "sameWord").length;
        rhymeFaults = faults(whole);
        // Only lines written in this run may change: a hand fix stays as the parent left it.
        const fixable = rows.some((line) => written.has(line.id));
        if (rhymeFaults > 0 && input.verse && fixable) {
          try {
            const brief = config.storyBrief ?? createDefaultStoryBrief("own");
            const proposed = await run(`bookVerse@${lang}`, () =>
              proposeVerseFixes({
                story: whole,
                brief,
                config: { ageRangeId: config.ageRangeId, readingModeId: config.readingModeId, contentLocale: lang },
                provider: input.verse!.provider,
                model: input.verse!.model,
                creds: input.verse!.creds,
                pronounce,
                signal,
                prompts,
              }),
            );
            if (proposed && proposed.fixes.length > 0) {
              const rowsOf = (text: string) =>
                text
                  .split("\n")
                  .map((row) => row.trim())
                  .filter(Boolean);
              const protectedBroken = (text: string) => {
                const next = rowsOf(text);
                if (next.length !== rows.length) return 1_000;
                return rows.filter((line, i) => !written.has(line.id) && next[i] !== rowText(line)).length * 100;
              };
              const applied = applyVerseFixes(whole, proposed.fixes, { locale: lang, pronounce, issues: protectedBroken });
              if (applied.kept.length > 0 && protectedBroken(applied.story) === 0) {
                const next = rowsOf(applied.story);
                rows.forEach((line, i) => {
                  if (written.has(line.id) && next[i] && next[i] !== rowText(line)) written.set(line.id, next[i]!);
                });
                const after = faults(applied.story);
                rhymeState = after < rhymeFaults ? (after === 0 ? "fixed" : "open") : "open";
                rhymeFaults = after;
              } else rhymeState = "open";
            } else rhymeState = "open";
          } catch (err) {
            if (signal?.aborted) throw err;
            rhymeState = "open";
          }
        } else if (rhymeFaults > 0) rhymeState = "open";
      }
    }

    const unnamed = results
      .map((result) => {
        const texts = new Map([...result.texts].map(([id]) => [id, written.get(id)!] as const));
        return { pageId: result.unit.pageId, names: unnamedOnPage(config, anchors, result.unit, lang, names, texts, source) };
      })
      .filter((entry) => entry.names.length > 0);
    const writes: LineTextWrite[] = results.flatMap((result) =>
      result.unit.lines
        .filter((line) => written.has(line.id) && result.texts.has(line.id))
        .map((line) => ({
          pageId: result.unit.pageId,
          lineId: line.id,
          lang,
          text: written.get(line.id)!,
          by: "translation" as const,
          from: line.text[source] ?? "",
          ...(fromLead ? {} : { fromLang: source }),
        })),
    );
    const replaced = results.flatMap((result) =>
      result.unit.lines
        .filter((line) => written.has(line.id) && result.texts.has(line.id) && line.made?.[lang]?.hand)
        .map((line) => ({ pageId: result.unit.pageId, lineId: line.id })),
    );
    const check: LanguageCheck = {
      lang,
      written: writes.length,
      rhymes: rhymeState,
      rhymeFaults,
      unnamed,
      longSentences: results.reduce((sum, result) => sum + result.longSentences, 0),
      failed,
      replaced,
    };
    return { writes, names: newNames, check };
  };

  const perLanguage = await Promise.all(targets.map(writeLanguage));
  const names: BookTranslation["names"] = {};
  targets.forEach((lang, i) => {
    if (Object.keys(perLanguage[i]!.names).length > 0) names[lang] = perLanguage[i]!.names;
  });
  // The lead's words land first, so the other languages record what it says now.
  const writes = perLanguage.flatMap((entry) => entry.writes).sort((a, b) => Number(b.lang === lead) - Number(a.lang === lead));
  return {
    ...(fromLead ? {} : { source }),
    writes,
    names,
    ...(note ? { style: note } : {}),
    checks: perLanguage.map((entry) => entry.check),
  };
}

/** A language's name for the reader, in English, from a locale ("de" → "German"). */
function readerLanguageName(locale: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(locale) ?? locale;
  } catch {
    return getBookLanguage(locale).englishName;
  }
}

/**
 * "What it says": each line of a language the parent may not read, in their
 * own language, by line id. Made only on request; the caller keeps it until
 * the line changes.
 */
export async function backTranslateLines(input: {
  lines: readonly { id: string; text: string }[];
  source: BookLanguageId;
  /** The parent's studio language ("de", "en-US"). */
  readerLocale: string;
  model: TranslateModel;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
}): Promise<Record<string, string>> {
  const { lines, source, readerLocale, model, prompts, signal } = input;
  const run = input.run ?? direct;
  const shown = lines.filter((line) => flatLine(line.text));
  if (shown.length === 0) return {};
  const asLines = shown.map((line) => ({ id: line.id, text: { [source]: line.text } }) as StoryLine);
  const { text, idOf } = keyed(asLines, (line) => flatLine(line.text[source]));
  const prompt = buildBackTranslatePrompt({ source, readerLanguage: readerLanguageName(readerLocale), lines: text }, prompts);
  const out = await run(`bookBackTranslate@${source}`, () => callLines(model, prompt, "book_back_translate", idOf, signal));
  return Object.fromEntries(out);
}

const scopeSchema = z.object({ changesWhatHappens: z.boolean() });

/**
 * Does an edit in one language change what happens or what is shown, so the
 * other languages must follow (`book/languageScope.ts`, a "meaning" change)?
 * Null when the call fails: the caller decides (it carries the edit along).
 */
export async function askChangeScope(input: {
  lang: BookLanguageId;
  before: string;
  after: string;
  model: TranslateModel;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
}): Promise<boolean | null> {
  const { lang, before, after, model, prompts, signal } = input;
  const run = input.run ?? direct;
  const prompt = buildScopeAskPrompt({ lang, before: before.slice(0, 2000), after: after.slice(0, 2000) }, prompts);
  try {
    const result = await run(`bookScope@${lang}`, () =>
      withRetry(
        () =>
          getTextProvider(model.provider).generateStructured<z.infer<typeof scopeSchema>>(model.creds, {
            model: model.model,
            schema: scopeSchema,
            schemaName: "book_scope",
            temperature: 0,
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
            signal,
          }),
        { retries: 1, signal },
      ),
    );
    return Boolean(result.changesWhatHappens);
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/**
 * A chat request that names one language ("in the English, call her
 * Grandma"): only that language's lines change, by id. The changes are the
 * parent's own (written as hand fixes), so a later translation keeps them
 * until the lead changes under them.
 */
export async function reviseLanguageLines(input: {
  project: Project;
  lang: BookLanguageId;
  instruction: string;
  model: TranslateModel;
  prompts?: PromptContext;
  signal?: AbortSignal;
  run?: StepRunner;
}): Promise<LineTextWrite[]> {
  const { project, lang, instruction, model, prompts, signal } = input;
  const run = input.run ?? direct;
  // A change to the story's tone or words, not to the cover's title.
  const units = translateUnitsOf(project).filter((unit) => unit.pageId !== COVER_WORDS);
  const lines = units.flatMap((unit) => unit.lines.filter((line) => flatLine(line.text[lang])).map((line) => ({ unit, line })));
  if (lines.length === 0) return [];
  const { text, idOf } = keyed(
    lines.map((entry) => entry.line),
    (line) => flatLine(line.text[lang]),
  );
  const prompt = buildLanguageRevisePrompt({ config: project.config, lang, instruction: instruction.slice(0, 1500), lines: text }, prompts);
  const changed = await run(`bookRevise@${lang}`, () => callLines(model, prompt, "book_revise", idOf, signal));
  return lines
    .filter(({ line }) => changed.has(line.id) && changed.get(line.id) !== flatLine(line.text[lang]))
    .map(({ unit, line }) => ({
      pageId: unit.pageId,
      lineId: line.id,
      lang,
      text: changed.get(line.id)!,
      by: "reader" as const,
      // Dropped if the parent changed the line meanwhile.
      from: line.text[lang] ?? "",
      fromLang: lang,
    }));
}
