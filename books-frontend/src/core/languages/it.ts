/**
 * Italian. Most words are stressed on the next-to-last syllable; a written
 * accent marks a stressed last one (città, perché). A rhyme runs from the
 * stressed vowel to the end (gatto/piatto, cuore/fiore), and Italian spelling
 * is regular enough to decide it from the letters. A word stressed earlier
 * still (tàvola) cannot be told from its spelling; it is read as the common
 * case, which only ever makes a rhyme look closer than it is.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";
import { nucleiOf, romanceTail } from "./romance";

const FINAL_ACCENT = /[àèéìòù]$/;
const WEAK = new Set("il lo la i gli le un una e o a di da in con su per che si mi ti ci vi è".split(" "));

/** Italian spelling made to sound alike for rhyme: c/ch/k, g/gh, silent h. */
function sound(word: string): string {
  return word
    .toLowerCase()
    .replace(/ch/g, "k")
    .replace(/gh/g, "g")
    .replace(/h/g, "")
    .replace(/c(?![eiéèì])/g, "k");
}

function stressOf(word: string, count: number): number {
  if (count <= 1) return 1;
  return FINAL_ACCENT.test(word) ? 1 : 2;
}

function syllables(word: string): string {
  const count = Math.max(1, nucleiOf(word).length);
  if (count === 1) return WEAK.has(word) ? "0" : "1";
  return stressFromEnd(count, stressOf(word, count));
}

function rhymes(a: string, b: string): boolean {
  const ta = romanceTail(sound(a), stressOf(a, nucleiOf(a).length));
  const tb = romanceTail(sound(b), stressOf(b, nucleiOf(b).length));
  return ta === tb;
}

export const it: LanguagePack = {
  code: "it",
  englishName: "Italian",
  review: "needs-native-review",
  verse: {
    system: "syllabic",
    syllables: (word) => syllables(word),
    rhymes: (a, b) => rhymes(a, b),
    wornRhymes: [
      ["cuore", "amore", "fiore", "colore"],
      ["sole", "parole", "vuole"],
      ["luna", "una", "fortuna"],
      ["stella", "bella", "quella"],
      ["felicità", "città", "là", "qua"],
    ],
    rules:
      "Rima perfetta only: from the stressed vowel to the end the words sound exactly the same (gatto/piatto, cuore/fiore, sasso/passo). Never an assonance (mare/pane) inside a rhyming pair, never the same word, and not the same verb ending doing all the work (-are/-are, -ando/-ando). Italian verse is measured in syllables: keep the lines of a stanza to the same count, with the last stress in the same place.",
  },
  craft: {
    stockPhrases: [
      "imparò che", "aveva imparato", "la cosa più importante", "da quel giorno", "da allora in poi",
      "il giorno più bello", "c'era una volta", "e vissero felici", "il cuore le batteva", "il cuore gli batteva",
      "pieno di gioia", "piena di gioia", "con un grande sorriso", "sorrise da un orecchio all'altro",
      "gli occhi le brillavano", "gli occhi gli brillavano", "scintill", "magic", "luccic",
      "all'improvviso", "improvvisamente", "dolcemente", "con tutte le sue forze", "insieme, ",
      "l'amicizia è", "veri amici", "il potere del", "piccolo coraggioso", "piccola coraggiosa",
    ],
    fillerWords: ["molto", "davvero", "proprio", "abbastanza", "un po'", "cominciò a", "iniziò a", "in qualche modo"],
    moral: /(?<![\p{L}])(imparò|impararono|lezione|capì che|capirono che|la cosa (più )?importante (è|era)|il vero tesoro)(?![\p{L}])/iu,
    wornTitles: [
      "L'ultimo …", "Prima che si spenga …", "Il giorno in cui …", "Il piccolo … che …", "… e il grande …",
      "La grande avventura di …", "Il … magico", "Il grande giorno di …",
    ],
  },
  metreExamples: {
    "two-beat": "Splash, splash, / bagno qua. / Fa la papera: / qua qua qua!",
    chant: "Passo, passo, su in salita, / va la capra Margherita.",
    bounce: "Nel frutteto soffiava un gran vento birbone, / e le mele cadevano tutte a tempo di canzone.",
    steady: "La volpe andò a pescar la luna / con una scala e una canna bruna.",
    ballad: "La figlia del guardiano, Bea, / chiamava i gabbiani; / chiamò di notte un temporale / e lo strinse fra le mani.",
    lullaby: "Fai la nanna, piccino, che il gufo è sveglio, / e canta pian piano sul ramo più vecchio.",
  },
  examples: [
    {
      id: "it-orso-letto",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Dov'è Orso?\nNella scatola, no.\nNello stivale, no.\n\nEccolo, Orso!\nNel letto.\nSotto Lia.\nSchiacciato, caldo\ne in attesa.",
    },
    {
      id: "it-secchiello-buco",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Pietro ha un secchiello. Il secchiello ha un buco.\n\nPietro lo riempie di sabbia. Sssss, scappa via.\nPietro lo riempie ancora. Sssss.\n\n«Secchiello», dice Pietro, «smettila».\nIl secchiello non la smette.\n\nCosì Pietro se lo mette in testa, come un cappello.\nSssss.\nAdesso Pietro ha i capelli di sabbia.",
    },
    {
      id: "it-rana-pozza",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "Nella pozza del cortile\nabita la rana Lina.\nSalta, salta, fa uno schizzo,\npoi si tuffa ogni mattina.\n\nPassa un bimbo con l'ombrello,\npassa un cane col collare.\nLina strizza l'occhio al cielo\ne la pioggia sta a guardare.",
    },
    {
      id: "it-nonno-subito",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Quando il nonno dice «subito», non intende quello che intendono gli altri. Il subito della mamma dura quanto una canzone alla radio. Il subito del nonno dura finché i pomodori diventano rossi.\n\nEmilio l'ha scritto sul retro della lista della spesa, così avrà le prove.",
    },
  ],
};
