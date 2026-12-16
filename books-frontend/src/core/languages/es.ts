/**
 * Spanish. Spelling shows the stress (a written accent, else the vowel/n/s
 * rule), so a full rhyme (rima consonante) is decided from the letters: from
 * the stressed vowel on, the words sound the same (luna/cuna, ratón/montón).
 * Two words that share only their vowels (rima asonante: casa/sala) are
 * "unknown", not wrong: assonance is a real Spanish rhyme, just not the one a
 * rhyming picture book is written in.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";
import { nucleiOf, romanceTail, stripAccents } from "./romance";

const ACCENTED = /[áéíóú]/;
const WEAK = new Set("el la los las un una y o a de del al en con por que se me te le lo mi tu su es".split(" "));

/** Spanish spelling made to sound alike for rhyme: silent h, b/v, ll/y, c/z/s as one, qu/gu. */
function sound(word: string): string {
  return word
    .toLowerCase()
    .replace(/h/g, "")
    .replace(/qu/g, "k")
    .replace(/gu(?=[eiéí])/g, "g")
    .replace(/g(?=[eiéí])/g, "j")
    .replace(/c(?=[eiéí])/g, "s")
    .replace(/z/g, "s")
    .replace(/c/g, "k")
    .replace(/v/g, "b")
    .replace(/ll/g, "y")
    .replace(/y$/, "i")
    .replace(/ü/g, "u")
    .replace(/x/g, "ks");
}

/** Which nucleus carries the stress, counted from the end (1 = last). */
function stressFromEndOf(word: string, count: number): number {
  const nuclei = nucleiOf(word);
  const marked = nuclei.findIndex((n) => ACCENTED.test(n.text));
  if (marked >= 0) return nuclei.length - marked;
  if (count <= 1) return 1;
  return /[aeiouns]$/.test(word) ? 2 : 1;
}

function syllables(word: string): string {
  const count = Math.max(1, nucleiOf(word).length);
  if (count === 1) return WEAK.has(word) ? "0" : "1";
  return stressFromEnd(count, stressFromEndOf(word, count));
}

function rhymes(a: string, b: string): boolean | null {
  const ta = romanceTail(sound(a), stressFromEndOf(a, nucleiOf(a).length));
  const tb = romanceTail(sound(b), stressFromEndOf(b, nucleiOf(b).length));
  if (ta === tb) return true;
  // Same vowels only (asonante): a rhyme in Spanish verse, not a full one; code cannot call it wrong.
  const vowels = (t: string) => stripAccents(t).replace(/[^aeiou]/g, "");
  return vowels(ta) === vowels(tb) ? null : false;
}

export const es: LanguagePack = {
  code: "es",
  englishName: "Spanish",
  review: "needs-native-review",
  verse: {
    system: "syllabic",
    syllables: (word) => syllables(word),
    rhymes: (a, b) => rhymes(a, b),
    wornRhymes: [
      ["corazón", "canción", "ilusión", "emoción"],
      ["amor", "flor", "color", "calor"],
      ["luna", "cuna", "una", "fortuna"],
      ["estrella", "bella", "ella"],
      ["día", "alegría", "fantasía"],
    ],
    rules:
      "Rima consonante only: from the stressed vowel to the end the words sound exactly the same (luna/cuna, ratón/montón, ventana/mañana). Never a rhyme that only shares the vowels (casa/sala) inside a rhyming pair, and never the same word or the same suffix doing the work (cantando/saltando counts as weak). Spanish verse is measured in syllables: keep the lines of a stanza to the same count, with the last stress in the same place.",
  },
  craft: {
    stockPhrases: [
      "aprendió que", "había aprendido", "lo más importante", "desde aquel día", "desde ese día",
      "a partir de ese momento", "el mejor día", "había una vez", "érase una vez", "colorín colorado",
      "y vivieron felices", "el corazón le latía", "lleno de alegría", "llena de alegría", "con una gran sonrisa",
      "sonrió de oreja a oreja", "los ojos le brillaban", "brillaba", "mágic", "destell",
      "de repente", "de pronto", "suavemente", "con todas sus fuerzas", "juntos, ",
      "la amistad es", "verdaderos amigos", "el poder de", "pequeño valiente", "pequeña valiente",
    ],
    fillerWords: ["muy", "realmente", "solo", "bastante", "un poco", "empezó a", "comenzó a", "de alguna manera", "más o menos"],
    moral: /(?<![\p{L}])(aprendi(ó|eron)|lección|comprendi(ó|eron) que|lo (más )?importante (es|era)|el verdadero tesoro)(?![\p{L}])/iu,
    wornTitles: [
      "El último …", "Antes de que se apague …", "El día que …", "El pequeño … que …", "… y el gran …",
      "La gran aventura de …", "El … mágico", "El gran día de …",
    ],
  },
  metreExamples: {
    "two-beat": "Chap, chap, / agua va. / Pato dice: / ¡cuac, cuac, ya!",
    chant: "Pisa, pisa, cuesta arriba, / va la oveja Valentina.",
    bounce: "Por la huerta corría un viento travieso y veloz, / y las peras rodaban, cantaban a una sola voz.",
    steady: "El zorro fue a buscar la luna / con una escalera y una aceituna.",
    ballad: "La hija del farero, Inés, / silbaba a las gaviotas; / silbó una noche una tormenta / y se escondió en las botas.",
    lullaby: "Duérmete, niño, que el búho está en vela, / y canta muy bajo la vieja cancela.",
  },
  examples: [
    {
      id: "es-oso-cama",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "¿Dónde está Oso?\nEn la caja, no.\nEn la bota, no.\n\n¡Aquí está Oso!\nEn la cama.\nDebajo de Lola.\nAplastado, calentito\ny esperando.",
    },
    {
      id: "es-cubo-agujero",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Teo tiene un cubo. El cubo tiene un agujero.\n\nTeo lo llena de arena. Shhhh, se escapa.\nTeo lo llena otra vez. Shhhh.\n\n—Cubo —dice Teo—, para ya.\nEl cubo no para.\n\nAsí que Teo se pone el cubo de sombrero.\nShhhh.\nAhora Teo tiene el pelo de arena.",
    },
    {
      id: "es-rana-charco",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "En el charco de la esquina\nvive Rita, la ranita.\nSalta, salta, chapotea,\ny la lluvia la visita.\n\nPasa un niño con paraguas,\npasa un perro sin correa.\nRita guiña desde el agua\ny la tarde chapotea.",
    },
    {
      id: "es-abuela-pronto",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Cuando la abuela dice «enseguida», no quiere decir lo mismo que el resto del mundo. El enseguida de mamá dura lo que una canción en la radio. El de la abuela dura hasta que los tomates se ponen rojos.\n\nMarcos lo ha apuntado en el reverso de la lista de la compra, para tener pruebas.",
    },
  ],
  regions: {
    "es-419": { stockPhrases: ["la pasó súper", "estaba feliz feliz"] },
  },
};
