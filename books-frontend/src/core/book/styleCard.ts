/**
 * The style card: what a translation must keep of the lead's words, read once
 * from the lead (docs/MULTI_LANGUAGE.md, "Writing and translating").
 *
 * Verse or prose, the rhyme scheme and the metre, the refrains, the sound
 * words, the storyteller's voice, the tone and the age band. A story we wrote
 * already knows most of it from its brief. For the parent's own words, code
 * reads the verse, the refrains and the sound words; whether it rhymes is
 * decided by the language's own verse check, and only when that cannot tell
 * (or the tone is not known) does a short model call answer
 * (`pipeline/lineTranslate.ts` → `readStoryStyle`). That answer is stored in
 * `config.languages.style` with the signature of the words it was read from,
 * and read again only after the lead's words change.
 */
import { optionsGuidance } from "../config/storyCraft";
import { ageBandLabel } from "../config/storyCraftCatalog";
import { detailGuidance } from "../guide/storyDetails";
import { resolveStoryCraftFor } from "../prompts/story";
import type { PromptContext } from "../prompts/context";
import { metreById, metreLines } from "../story/metres";
import { checkVerse, type Pronouncer } from "../story/verse";
import { wantsVerse } from "../story/verseBrief";
import type { BookConfig, StoryLine, StoryStyleNote } from "../types";
import { leadLanguageOf } from "./bookLanguages";
import { SOFT_BREAK, joinLines, plainLine } from "./storyLines";

export interface StyleCard {
  form: "verse" | "prose";
  /** Whether the lead rhymes: the other languages rhyme too, unless the parent chose to stay close. */
  rhymes: boolean;
  scheme: "couplets" | "alternate" | "none";
  /** The metre, as the writer was told it (our rhyming drafts); empty when none was chosen. */
  metre: string;
  /** Lines that come back word for word: each must come back the same way in every language. */
  refrains: string[];
  /** Words said for their sound ("splash", "tap-tap", "whooosh"): each gets its own sound in every language. */
  soundWords: string[];
  /** The storyteller's voice and the narration, as the brief has them; empty for own words. */
  voice: string;
  /** The devices the brief chose (wordplay, repetition…), as the writer was told them. */
  devices: string;
  /** The tone in a few words, when known. */
  tone: string;
  /** The age band, for the reader's age. */
  age: string;
}

const MAX_REFRAINS = 4;
const MAX_SOUND_WORDS = 8;

/** A short signature of the lead's words: the style is read again only when it changes. */
export function styleSignature(text: string): string {
  const plain = text.replace(/\s+/gu, " ").trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < plain.length; i += 1) {
    hash ^= plain.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${plain.length.toString(36)}-${hash.toString(36)}`;
}

/** The lead's text as the verse check reads it: one row per line, soft breaks as spaces. */
export function leadVerseText(lines: readonly StoryLine[], lead: BookConfig["contentLocale"] & string): string {
  return joinLines(
    lines.map((line) => ({ ...line, text: { ...line.text, [lead]: plainLine(line.text[lead]).split(SOFT_BREAK).join(" ") } })),
    lead,
  );
}

/** Lines that come back word for word, at most a few, in their first order. */
export function refrainsOf(texts: readonly string[]): string[] {
  const counts = new Map<string, { text: string; n: number }>();
  for (const raw of texts) {
    const text = raw.replace(/\s+/gu, " ").trim();
    if (text.split(" ").length < 2) continue;
    const key = text.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, "");
    const known = counts.get(key);
    counts.set(key, { text: known?.text ?? text, n: (known?.n ?? 0) + 1 });
  }
  return [...counts.values()].filter((entry) => entry.n > 1).map((entry) => entry.text).slice(0, MAX_REFRAINS);
}

/**
 * Words said for their sound: a word said twice or more in a row ("tap tap",
 * "drip-drip"), or one with a letter held three times ("whooosh", "brrr").
 */
export function soundWordsOf(text: string): string[] {
  const found: string[] = [];
  const add = (word: string) => {
    const clean = word.toLowerCase();
    if (!found.includes(clean)) found.push(clean);
  };
  for (const match of text.matchAll(/\b(\p{L}{2,})(?:[\s-]+\1\b)+/giu)) add(match[0].replace(/\s+/gu, " "));
  for (const match of text.matchAll(/\b\p{L}*(\p{L})\1\1\p{L}*\b/giu)) add(match[0]);
  return found.slice(0, MAX_SOUND_WORDS);
}

export interface StyleReading {
  card: StyleCard;
  /**
   * A short model call should answer what code could not: whether own words
   * rhyme (the language cannot prove it either way) and their tone. False for
   * our drafts and when the stored note still matches the words.
   */
  needsModel: boolean;
  /** The signature of the lead's words the card was read from. */
  signature: string;
  /** Code (or the brief) decided whether it rhymes; a model's answer does not change it. */
  rhymesKnown: boolean;
}

/**
 * The style card for a book, from its brief, its lead lines and the stored
 * note. `pronounce` is the English pronouncing dictionary on the server.
 */
export function readStyleCard(
  config: BookConfig,
  lines: readonly StoryLine[],
  opts: { pronounce?: Pronouncer | null; prompts?: PromptContext | null } = {},
): StyleReading {
  const lead = leadLanguageOf(config);
  const text = leadVerseText(lines, lead);
  const signature = styleSignature(text);
  const brief = config.storyBrief;
  const ours = Boolean(brief) && brief!.mode !== "own" && Boolean(brief!.generatedAt);
  const check = checkVerse(text, { locale: lead, pronounce: opts.pronounce });
  const craft = resolveStoryCraftFor(config.ageRangeId, opts.prompts);
  const stored: StoryStyleNote | undefined = config.languages?.style?.of === signature ? config.languages.style : undefined;

  // Ours: the brief says whether it rhymes. Own words: the verse check, when it can tell.
  const codeRhymes: boolean | null = ours
    ? wantsVerse(brief)
    : !check.verse
      ? false
      : check.rhymeRate === null
        ? null
        : check.rhymeRate >= 0.5;
  const rhymes = codeRhymes ?? stored?.rhymes ?? false;
  const chosenMetre = ours && rhymes ? metreById(brief!.verseMetre) : null;
  const deviceIds = brief?.deviceIds && brief.deviceIds.length > 0 ? brief.deviceIds : brief?.deviceId ?? undefined;
  const devices = ours ? optionsGuidance(craft.devices, deviceIds, brief!.customDevice) : "";
  const voice = ours
    ? [
        detailGuidance("storyteller", brief!.details?.storyteller ?? null, craft),
        detailGuidance("voice", brief!.details?.voice ?? null, craft),
      ]
        .filter(Boolean)
        .join("; ")
    : "";
  const tone = stored?.tone ?? "";
  const texts = lines.map((line) => plainLine(line.text[lead]));
  const card: StyleCard = {
    form: check.verse || (ours && wantsVerse(brief)) ? "verse" : "prose",
    rhymes,
    scheme: check.verse ? check.scheme : "none",
    metre: chosenMetre ? metreLines(chosenMetre, lead) : "",
    refrains: refrainsOf(texts),
    soundWords: soundWordsOf(texts.join("\n")),
    voice,
    devices,
    tone,
    age: ageBandLabel(config.ageRangeId),
  };
  const needsModel = !ours && !stored && text.trim().length > 0 && (codeRhymes === null || !tone);
  return { card, needsModel, signature, rhymesKnown: codeRhymes !== null };
}

/** The card with what the model read for own words. */
export function withStyleNote(card: StyleCard, note: Pick<StoryStyleNote, "rhymes" | "tone">, codeDecided: boolean): StyleCard {
  return {
    ...card,
    rhymes: codeDecided ? card.rhymes : note.rhymes,
    tone: note.tone?.trim() || card.tone,
  };
}

/** The card as the translator reads it, one fact per line. */
export function styleCardLines(card: StyleCard): string {
  const out: string[] = [`Form: ${card.form === "verse" ? "verse, one line of the poem per line" : "prose"}.`];
  if (card.form === "verse") {
    out.push(
      card.rhymes
        ? `Rhyme: it rhymes${card.scheme === "alternate" ? " on alternate lines (ABAB)" : card.scheme === "couplets" ? " in couplets (AABB)" : ""}.`
        : "Rhyme: it does not rhyme.",
    );
  }
  if (card.metre) out.push(`Metre: ${card.metre}`);
  if (card.refrains.length > 0) out.push(`Refrains (each comes back the same way every time): ${card.refrains.map((r) => `"${r}"`).join("; ")}.`);
  if (card.soundWords.length > 0) out.push(`Sound words (give each its own sound in the new language): ${card.soundWords.join(", ")}.`);
  if (card.voice) out.push(`Storyteller: ${card.voice}`);
  if (card.devices) out.push(`Devices: ${card.devices}`);
  if (card.tone) out.push(`Tone: ${card.tone}.`);
  out.push(`Reader's age: ${card.age}.`);
  return out.join("\n");
}
