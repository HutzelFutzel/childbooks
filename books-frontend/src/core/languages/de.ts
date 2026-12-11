/**
 * German. Spelling is regular enough to decide a rhyme both ways from the
 * letters: two words rhyme when they sound alike from the stressed vowel on
 * (long-vowel markers, doubled letters and final hardening evened out).
 * Stress follows German's rule of thumb: the first syllable of the stem, past
 * an unstressed prefix; small function words read unstressed.
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER } from "./bands";

const DE_WEAK = new Set(
  "der die das den dem des ein eine einen einem einer und oder aber im in an am auf zu zum zur mit von vom bei aus für ist sind war es er sie wir ihr ich du sich so wie als dann denn doch noch nur schon auch hat hab hast mein dein sein uns euch".split(
    " ",
  ),
);
const DE_PREFIX = /^(be|ge|er|ver|zer|ent|emp)(?=[^aeiouäöü]*[aeiouäöü])/;

/** German spelling made to sound alike: long-vowel markers and doubled letters dropped, final hardening. */
function germanSound(word: string): string {
  return word
    .toLowerCase()
    .replace(/qu/g, "kv")
    .replace(/ß/g, "s")
    .replace(/äu/g, "eu")
    .replace(/ai/g, "ei")
    .replace(/ä/g, "e")
    .replace(/ie|ih/g, "i")
    .replace(/([aeouöü])h(?![aeiouäöü])/g, "$1")
    .replace(/dt$|d$/g, "t")
    .replace(/g$/, "k")
    .replace(/b$/, "p")
    .replace(/ck/g, "k")
    .replace(/tz/g, "z")
    .replace(/([bcdfgklmnprstz])\1/g, "$1")
    .replace(/aa/g, "a")
    .replace(/ee/g, "e")
    .replace(/oo/g, "o");
}

const DE_VOWELS = /eu|ei|au|[aeiouöüy]/g;

function germanSyllableCount(word: string): number {
  return Math.max(1, (germanSound(word).match(DE_VOWELS) ?? []).length);
}

function germanSyllables(word: string): string {
  const count = germanSyllableCount(word);
  if (count === 1) return DE_WEAK.has(word) ? "0" : "1";
  return DE_PREFIX.test(word) ? "01" + "0".repeat(count - 2) : "1" + "0".repeat(count - 1);
}

/** From the stressed vowel on: the last vowel, unless it is the e of an unstressed ending (-e, -en, -er, -el, -em, -es, -et). */
function germanTail(word: string): string {
  const sound = germanSound(word);
  const vowels = [...sound.matchAll(DE_VOWELS)];
  if (vowels.length === 0) return sound;
  let pick = vowels[vowels.length - 1]!;
  const rest = sound.slice(pick.index!);
  // A final "-her" is stressed (hinterher, daher, vorher); other endings in e are not.
  const stressedHer = rest === "er" && sound[pick.index! - 1] === "h";
  if (vowels.length > 1 && pick[0] === "e" && /^e[nrlmst]?$/.test(rest) && !stressedHer) pick = vowels[vowels.length - 2]!;
  return sound.slice(pick.index!);
}

function germanRhyme(a: string, b: string): boolean {
  return germanTail(a) === germanTail(b);
}


export const de: LanguagePack = {
  code: "de",
  englishName: "German",
  review: "native-reviewed",
  verse: {
    system: "accentual",
    syllables: (word) => germanSyllables(word),
    rhymes: (a, b) => germanRhyme(a, b),
    wornRhymes: [
      ["haus", "maus", "raus", "aus"],
      ["herz", "schmerz"],
      ["sonne", "wonne"],
      ["nacht", "lacht", "gemacht", "gedacht"],
      ["glück", "zurück", "stück"],
    ],
    rules:
      "Reine Reime only (pure rhymes): from the stressed vowel on, the words sound exactly alike (Haus/Maus, Wagen/tragen). Never impure rhymes such as Kinder/Winter, Mond/kommt or über/drüben, and never an umlaut rhymed with a plain vowel (schön/gehn).",
  },
  craft: {
    stockPhrases: [
      "lernte, dass", "hatte gelernt", "das wichtigste ist", "von diesem tag an", "von da an",
      "der schönste tag", "es war einmal", "und wenn sie nicht gestorben",
      "das herz ging", "überglücklich", "strahlte über das ganze gesicht", "voller freude",
      "kicherte", "glitzer", "funkel", "magisch", "zauberhaft",
      "plötzlich", "auf einmal", "sanft", "kuschelig", "mit aller kraft",
      "freundschaft ist", "echte freunde", "gemeinsam schafften", "zusammen schafften",
      "kleine held", "mutige kleine",
    ],
    fillerWords: ["sehr", "wirklich", "ganz", "eigentlich", "irgendwie", "fing an zu", "begann zu", "ein bisschen"],
    moral: /(?<![\p{L}])(gelernt|lernte|lektion|verstand(en)?,? dass|wichtig(ste)? (ist|war)|der wahre schatz)(?![\p{L}])/iu,
    wornTitles: [
      "Der letzte …", "Bevor das … ausgeht", "Der Tag, an dem …", "Der kleine …, der …", "… und das große …",
      "Das große …-Abenteuer", "Der magische …", "…s großer Tag", "Wo die … wohnen",
    ],
  },
  metreExamples: {
    "two-beat": "Platsch, platsch, / Bad ist da. / Ente quakt: / Hurra!",
    chant: "Stampfen, stampfen, Berg hinauf, / Fridolin hört gar nicht auf.",
    bounce: "Und der Wind in den Bäumen, der pustete sehr, / und die Äpfel, die purzelten kreuz und quer.",
    steady: "Der Fuchs ging los, den Mond zu sehn, / mit einer Leiter, das war schön.",
    ballad: "Die Leuchtturmwärter-Tochter Lea / rief Möwen übers Meer; / sie rief sie einmal in der Nacht, / da kam der Sturm daher.",
    lullaby: "Schlafe nun, Kleines, die Sterne sind wach, / und leise, ganz leise, schläft auch das Dach.",
  },
  examples: [
  {
    id: "de-ente-wanne",
    bands: [...BABY, ...TODDLER],
    voices: ["warm", "sound-play"],
    text: "Wo ist Ente?\nNicht im Schuh.\nNicht im Topf.\n\nDa ist Ente!\nIn der Wanne.\nQuietsch, quietsch!\nSie schwimmt zu dir.",
  },
  {
    id: "de-pfuetze-papa",
    bands: [...TODDLER, "3y"],
    voices: ["sound-play", "dry-funny"],
    text: "Pitsch, patsch, Pfütze.\nPaula springt hinein.\n\nPlatsch! Die Hose nass.\nPlatsch! Die Mütze nass.\nPlatsch! Der Hund ist nass\nund schüttelt sich – brrrrr –\n\njetzt ist auch Papa nass.",
  },
  {
    id: "de-haus-atmet",
    bands: [...TODDLER, ...PRESCHOOL],
    voices: ["hushed", "wonder"],
    text: "Im Hof ist es still geworden. Die Schaukel schwingt noch einmal, dann nicht mehr. Die Amsel singt ihr letztes Stück vom Dach.\n\nOben im Fenster brennt ein kleines Licht. Dahinter liegt Lotte unter ihrer Decke und hört zu, wie das Haus atmet.",
  },
  {
    id: "de-stein-warm",
    bands: ["2y", ...PRESCHOOL],
    voices: ["warm", "hushed"],
    text: "Paul hat einen Stein gefunden. Er ist grau und rund und passt genau in seine Hand.\n\nPaul nimmt ihn mit zum Bäcker, zum Spielplatz und in die Badewanne. Abends legt er ihn neben das Kopfkissen.\n\n„Gute Nacht, Stein“, sagt Paul.\nDer Stein sagt nichts. Aber er ist noch warm.",
  },
  {
    id: "de-regen-frieda",
    bands: [...TODDLER, ...PRESCHOOL],
    voices: ["sound-play", "warm"],
    verse: true,
    text: "Regen tropft aufs Fensterbrett,\nFrieda liegt noch warm im Bett.\nRegen trommelt auf das Dach –\nFrieda ist schon längst hellwach.\n\nStiefel an und Jacke zu,\nMütze auf und raus im Nu,\nspringt sie in die größte Pfütze.\nPlatsch! Da schwimmt die Mütze.",
  },
  {
    id: "de-gustav-maeher",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["dry-funny"],
    text: "Oma Hilde besaß einen Rasenmäher, der Gustav hieß und nur ansprang, wenn man ihm vorher etwas Nettes sagte.\n\n„Du bist heute wunderbar grün“, sagte Oma Hilde. Gustav rührte sich nicht.\n„Du hast schöne Räder.“ Nichts.\n\nDa beugte sich Jakob über den Motor und flüsterte: „Der Rasenmäher von Herrn Bauer ist viel lauter als du.“\n\nGustav sprang so schnell an, dass Oma Hilde ihren Hut verlor.",
  },
  {
    id: "de-rote-tuer",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["cheeky"],
    text: "Das ist Ida. Ida darf auf keinen Fall die rote Tür aufmachen. Das hat ihr großer Bruder gesagt.\n\nDu darfst sie übrigens auch nicht aufmachen.\n\nAlso blätter jetzt bloß nicht um.",
  },
  {
    id: "de-fuchs-muehle",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["folk-tale"],
    text: "In der ersten Nacht klopfte der Fuchs an die Tür der Mühle und bat um Brot. Die Müllerin gab ihm einen Kanten.\n\nIn der zweiten Nacht klopfte er wieder und bat um Milch. Sie gab ihm eine Schale.\n\nIn der dritten Nacht klopfte er nicht. Er saß nur vor der Tür, und als am Morgen der Wolf durchs Tal kam, fand er die Mühle bewacht.",
  },
  {
    id: "de-kroete-reifen",
    bands: ["4-5", ...EARLY, "8-9"],
    voices: ["brisk", "dry-funny"],
    text: "Der Fahrradreifen zischte, und dann war es still. Mitten im Wald. Mitten am Nachmittag.\n\nUnd mitten auf dem Weg, genau dort, wo Leni hätte bremsen müssen, saß eine Kröte und sah sie an, als hätte sie das alles geplant.",
  },
  {
    id: "de-opa-gleich",
    bands: [...EARLY, ...OLDER],
    voices: ["close-inner", "dry-funny"],
    text: "Wenn Opa „gleich“ sagt, meint er nicht dasselbe wie andere Leute. Bei Mama dauert gleich so lange wie ein Lied im Radio. Bei Opa dauert gleich so lange, bis die Tomaten rot sind.\n\nEmil hat das aufgeschrieben, auf die Rückseite eines Einkaufszettels, damit er später Beweise hat.",
  },
  {
    id: "de-keller-kirschen",
    bands: OLDER,
    voices: ["wonder", "close-inner"],
    text: "Im Keller von Tante Rosa roch es nach Äpfeln und nach etwas Älterem darunter. Die Regale reichten bis zur Decke, und auf jedem Glas stand in ihrer schiefen Schrift ein Jahr. 1987. 1993. 2004.\n\nJonas zog eins heraus und hielt es gegen die Glühbirne. Darin schwamm, als Kirschen, ein Sommer, in dem er noch nicht geboren war.",
  },
  {
    id: "de-emeinschaft",
    bands: OLDER,
    voices: ["dry-funny", "cheeky"],
    text: "Die Gesamtschule Waldheim hatte drei Ziele, die in goldenen Buchstaben über dem Eingang standen: Wissen. Gemeinschaft. Pünktlichkeit.\n\nDas G von Gemeinschaft war 2011 abgefallen. Seitdem stand dort Emeinschaft, und niemand reparierte es. Der Hausmeister sagte, so sei es ehrlicher.",
  },
  ],
};
