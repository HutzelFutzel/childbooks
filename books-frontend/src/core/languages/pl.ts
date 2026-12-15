/**
 * Polish. Stress falls on the next-to-last syllable, so a rhyme runs from the
 * next-to-last vowel to the end (kotek/płotek, rano/siano), and a
 * one-syllable word rhymes from its only vowel. Spelling is regular enough to
 * decide a rhyme both ways once ó/u, rz/ż, ch/h and final devoicing are
 * evened out; an i before a vowel only softens the consonant (nie, pies).
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";
import { devoiced, spelledRhyme } from "./spelledRhyme";

const WEAK = new Set("i a w z na do od po o u że się to ten ta mi ci go jej ich nie by".split(" "));

/** Polish spelling made to sound alike for rhyme. */
function sound(word: string): string {
  return word
    .toLowerCase()
    .replace(/ó/g, "u")
    .replace(/rz/g, "ż")
    .replace(/ch/g, "h")
    .replace(/i(?=[aąeęouóy])/g, "j")
    // Before a consonant ą and ę sound "on", "en", and ń "n" (łące/słońce).
    .replace(/ą(?=[^aąeęiouy])/g, "on")
    .replace(/ę(?=[^aąeęiouy])/g, "en")
    .replace(/ń(?=[^aąeęiouy])/g, "n")
    .replace(/dż$/, "cz")
    .replace(/dz$/, "c")
    .replace(/dź$/, "ć")
    .replace(/ż$/, "sz")
    .replace(/ź$/, "ś")
    .replace(/w$/, "f")
    .replace(/b$/, "p")
    .replace(/d$/, "t")
    .replace(/g$/, "k")
    .replace(/z$/, "s");
}

const VOWELS = /[aąeęiouy]/g;

function syllableCount(word: string): number {
  return Math.max(1, (sound(word).match(VOWELS) ?? []).length);
}

function tail(word: string): string {
  const s = sound(word);
  const vowels = [...s.matchAll(VOWELS)];
  if (vowels.length === 0) return s;
  const pick = vowels[Math.max(0, vowels.length - 2)]!;
  return s.slice(pick.index!);
}

export const pl: LanguagePack = {
  code: "pl",
  englishName: "Polish",
  review: "needs-native-review",
  // The common-word list misses most verb forms (past tenses, persons), so ordinary verbs read as rare.
  // No rare-word budget until the list is built from stems.
  words: { rareWordBudget: false },
  verse: {
    system: "syllabic",
    syllables: (word) => {
      const count = syllableCount(word);
      if (count === 1) return WEAK.has(word) ? "0" : "1";
      return stressFromEnd(count, 2);
    },
    rhymes: (a, b) => spelledRhyme(tail(a), tail(b), (ending) => devoiced(ending.replace(/ż/g, "sz").replace(/ź/g, "ś"))),
    wornRhymes: [
      ["serce", "w rozterce"],
      ["kocha", "trocha"],
      ["noc", "moc"],
      ["dzień", "cień"],
      ["słońce", "łące", "końce"],
    ],
    rules:
      "Full feminine rhymes: from the next-to-last vowel to the end the words sound exactly the same (kotek/płotek, rano/siano, mama/sama). Never a rhyme on the grammatical ending alone (robiła/chodziła is weak), never the same word. Polish verse is measured in syllables: keep the lines of a stanza to the same count.",
  },
  craft: {
    stockPhrases: [
      "nauczył się, że", "nauczyła się, że", "najważniejsze jest", "od tego dnia", "od tamtej pory",
      "najlepszy dzień", "dawno, dawno temu", "żyli długo i szczęśliwie", "serce jej biło", "serce mu biło",
      "pełen radości", "pełna radości", "z szerokim uśmiechem", "uśmiechnął się od ucha do ucha", "oczy jej błyszczały",
      "błyszcz", "magiczn", "migota", "nagle", "delikatnie", "z całych sił", "razem, ",
      "przyjaźń to", "prawdziwi przyjaciele", "moc przyjaźni", "mały odważny", "mała odważna",
    ],
    fillerWords: ["bardzo", "naprawdę", "po prostu", "całkiem", "trochę", "zaczął", "zaczęła", "jakby"],
    moral: /(?<![\p{L}])(nauczył|nauczyła|nauczyli|lekcj|zrozumiał(a)?,? że|najważniejsze (jest|było)|prawdziwy skarb)(?![\p{L}])/iu,
    wornTitles: [
      "Ostatni …", "Zanim zgaśnie …", "Dzień, w którym …", "Mały …, który …", "… i wielki …",
      "Wielka przygoda …", "Magiczny …", "Wielki dzień …",
    ],
  },
  metreExamples: {
    "two-beat": "Chlup, chlup, / w wannie hop. / Kaczka kwacze: / kwa, kwa, stop!",
    chant: "Tupu, tupu, pod górkę, / idzie Ola z wiewiórką.",
    bounce: "A po sadzie wiał wiatr, taki psotny, że strach, / że jabłuszka spadały i turlały się w piach.",
    steady: "Lis poszedł łapać księżyc w nocy, / wziął drabinę i łyżkę do pomocy.",
    ballad: "Córeczka latarnika, Ewa, / wołała mewy z fal; / zawołała raz burzę w nocy / i schowała ją w szal.",
    lullaby: "Śpij już, maleńki, sowa nie śpi jeszcze, / nuci na gałęzi, cicho jak te deszcze.",
  },
  examples: [
    {
      id: "pl-mis-lozko",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Gdzie jest Miś?\nNie w pudełku.\nNie w kaloszu.\n\nTu jest Miś!\nW łóżku.\nPod Zosią.\nZgnieciony, cieplutki\ni czeka.",
    },
    {
      id: "pl-wiaderko-dziura",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Kuba ma wiaderko. Wiaderko ma dziurę.\n\nKuba sypie piasek. Szszsz, piasek ucieka.\nKuba sypie znowu. Szszsz.\n\n– Wiaderko – mówi Kuba – przestań.\nWiaderko nie przestaje.\n\nWięc Kuba wkłada wiaderko na głowę, jak kapelusz.\nSzszsz.\nTeraz Kuba ma piaskowe włosy.",
    },
    {
      id: "pl-zabka-kaluza",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "W kałuży koło płotu\nmieszka żabka Ola.\nSkacze, chlapie, rechocze,\nto jej ulubiona rola.\n\nIdzie chłopiec z parasolem,\nbiegnie piesek bez smyczy.\nOla mruga do deszczu,\na deszcz bębni i krzyczy.",
    },
    {
      id: "pl-dziadek-zaraz",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Kiedy dziadek mówi „zaraz”, nie ma na myśli tego samego co inni ludzie. Mamine zaraz trwa tyle, co piosenka w radiu. Dziadkowe zaraz trwa, aż pomidory zrobią się czerwone.\n\nAntek zapisał to na odwrocie listy zakupów, żeby mieć dowody.",
    },
  ],
};
