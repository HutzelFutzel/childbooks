/**
 * French. A rhyme is the last sounded vowel and what is sounded after it
 * (chat/rat, lune/plume), and French spelling hides much of that: silent
 * endings (-e, -es, -ent, -t, -s, -x), many spellings of one sound (o, au,
 * eau). Code evens out the common ones and can confirm a rhyme, but a
 * mismatch is "unknown", never "wrong": the spelling cannot prove a rhyme
 * fails. Verse is measured in syllables, counted without the final mute e.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";

const WEAK = new Set("le la les un une des de du et à au aux en il elle on je tu nous vous ils elles se ce ne pas que qui mon ton son ma ta sa mes tes ses y".split(" "));

/** The word after an elision (l'eau → eau). */
function afterElision(word: string): string {
  const parts = word.toLowerCase().split(/['’]/);
  return parts[parts.length - 1] ?? word;
}

/** The sounded end of a French word, its spelling evened out. */
function soundEnd(raw: string): string {
  let w = afterElision(raw).normalize("NFC");
  // 1. A plural s after a mute e, then the silent final consonants (-s, -t, -x, -d, -p, -z) and -er/-ez/-et.
  w = w.replace(/ées?$/, "é").replace(/([^aeiouyéèêëàâîïôûù])es$/, "$1e");
  w = w.replace(/(er|ez|ed)$/, "é").replace(/et$/, "è").replace(/([aeiouyéèêëàâîïôûùnm])[stxdpz]+$/, "$1");
  // 2. An e before two consonants or a final one sounds open (adresse, mer).
  w = w.replace(/e(?=[bcdfgklmnprstvz]{2}|[bcdfgklmnprstvz]$)/g, "è");
  // 3. Nasal vowels, read before the mute e goes: "lune" is not nasal, "plante" is.
  const NASAL: Record<string, string> = { a: "Ã", e: "Ã", "è": "Ã", o: "Õ" };
  w = w.replace(/(ai|ei|[aeèoiuy])([nm])(?![aeiouyéèêëàâîïôûùnm])/g, (_m, vowel: string) => NASAL[vowel] ?? "Ẽ");
  // 4. The mute e at the end.
  w = w.replace(/([^aeiouy])e$/, "$1").replace(/([aiouy])e$/, "$1");
  // 5. Many spellings, one sound.
  return w
    .replace(/eaux?|aux?|ô/g, "o")
    .replace(/ai|ei|ê|ë/g, "è")
    .replace(/oi/g, "wa")
    .replace(/ou|où|oû/g, "U")
    .replace(/eu|œu|œ/g, "ø")
    .replace(/qu|c(?![eiyéè])|k/g, "k")
    .replace(/c(?=[eiyéè])|ç/g, "s")
    .replace(/ph/g, "f")
    .replace(/gn/g, "ñ")
    .replace(/([bcdfgklmnprstvz])\1/g, "$1")
    .replace(/[îï]/g, "i")
    .replace(/[âà]/g, "a")
    .replace(/û|ù/g, "u");
}

const SOUND_VOWEL = /[aeiouyéèøÃÕẼUw]+/g;

export function rhymeTail(word: string): string {
  const end = soundEnd(word);
  const vowels = [...end.matchAll(SOUND_VOWEL)];
  const last = vowels[vowels.length - 1];
  return last ? end.slice(last.index) : end;
}

function syllableCount(word: string): number {
  const w = afterElision(word).replace(/([^aeiouy])es?$/, "$1").replace(/([^aeiouy])ent$/, "$1");
  return Math.max(1, (w.match(/[aeiouyéèêëàâîïôûùœ]+/g) ?? []).length);
}

export const fr: LanguagePack = {
  code: "fr",
  englishName: "French",
  review: "needs-native-review",
  verse: {
    system: "syllabic",
    syllables: (word) => {
      const count = syllableCount(word);
      if (count === 1) return WEAK.has(afterElision(word)) ? "0" : "1";
      return stressFromEnd(count, 1);
    },
    rhymes: (a, b) => (rhymeTail(a) === rhymeTail(b) && rhymeTail(a) !== "" ? true : null),
    wornRhymes: [
      ["cœur", "bonheur", "fleur", "douceur"],
      ["amour", "jour", "toujours", "autour"],
      ["nuit", "lit", "bruit", "minuit"],
      ["étoile", "voile", "toile"],
      ["joie", "toi", "moi", "fois"],
    ],
    rules:
      "Rime suffisante at least: the last sounded vowel and every sound after it are the same (chat/rat, lune/plume, bateau/château), and for a short word the consonant before the vowel too. Rhyme by sound, not by spelling. Never rhyme a word with itself or rely on the same suffix (-ment/-ment). French verse is counted in syllables: keep the lines of a stanza to the same count (a final mute e is not counted), with the stress on the last sounded syllable.",
  },
  craft: {
    stockPhrases: [
      "apprit que", "avait appris", "la chose la plus importante", "à partir de ce jour", "depuis ce jour",
      "le plus beau jour", "il était une fois", "ils vécurent heureux", "son cœur battait", "rempli de joie",
      "remplie de joie", "avec un grand sourire", "sourit jusqu'aux oreilles", "ses yeux brillaient", "scintill",
      "magique", "étincel", "soudain", "tout à coup", "doucement", "de toutes ses forces", "ensemble, ",
      "l'amitié, c'est", "de vrais amis", "le pouvoir de", "petit courageux", "petite courageuse",
    ],
    fillerWords: ["très", "vraiment", "juste", "assez", "un peu", "commença à", "se mit à", "en quelque sorte"],
    moral: /(?<![\p{L}])(apprit|appris|leçon|comprit que|compris que|l'important (c'est|était)|le (vrai|véritable) trésor)(?![\p{L}])/iu,
    wornTitles: [
      "Le dernier …", "Avant que … ne s'éteigne", "Le jour où …", "Le petit … qui …", "… et le grand …",
      "La grande aventure de …", "Le … magique", "Le grand jour de …",
    ],
  },
  metreExamples: {
    "two-beat": "Plouf, plouf, / dans le bain. / Coin-coin fait / le canard Lin.",
    chant: "Tape, tape, sur le chemin, / va le lapin Valentin.",
    bounce: "Dans le verger dansait un vent fou de malice, / et les pommes roulaient en chantant dans l'herbe lisse.",
    steady: "Le renard partit chercher la lune / avec une échelle et une prune.",
    ballad: "La fille du gardien de phare, Lou, / sifflait les goélands; / elle siffla, un soir, une tempête / et la cacha dans ses gants.",
    lullaby: "Dodo, mon petit, le hibou veille encore, / il chante tout bas jusqu'à l'aurore.",
  },
  examples: [
    {
      id: "fr-ours-lit",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Où est Nounours ?\nPas dans la boîte.\nPas dans la botte.\n\nVoilà Nounours !\nDans le lit.\nSous Zoé.\nTout écrasé, tout chaud,\net il attend.",
    },
    {
      id: "fr-seau-trou",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Léon a un seau. Le seau a un trou.\n\nLéon le remplit de sable. Chhhh, tout s'en va.\nLéon le remplit encore. Chhhh.\n\n« Seau, dit Léon, arrête. »\nLe seau n'arrête pas.\n\nAlors Léon met le seau sur sa tête, comme un chapeau.\nChhhh.\nMaintenant, Léon a des cheveux de sable.",
    },
    {
      id: "fr-grenouille-flaque",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "Dans la flaque au bout du chemin\nvit la grenouille Capucine.\nElle saute, plouf, chaque matin,\net la pluie la trouve si fine.\n\nPasse un garçon sous son chapeau.\nPasse un chien qui court sans laisse.\nCapucine fait un clin d'œil à l'eau,\net la pluie danse avec adresse.",
    },
    {
      id: "fr-papi-tout-de-suite",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Quand Papi dit « tout de suite », il ne veut pas dire la même chose que tout le monde. Le tout de suite de Maman dure le temps d'une chanson à la radio. Celui de Papi dure jusqu'à ce que les tomates soient rouges.\n\nJules l'a noté au dos de la liste des courses, pour avoir des preuves.",
    },
  ],
  regions: {
    "fr-CA": { stockPhrases: ["c'était la plus belle journée"], fillerWords: ["genre", "pas mal"] },
  },
};
