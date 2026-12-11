/**
 * Turkish. Spelling is phonetic: every vowel is a syllable, and a rhyme
 * (kafiye) is decided from the letters. A rhyme runs from the last vowel to
 * the end, and for a word that ends in a vowel the consonant before it too
 * (kedi/dedi, elma/alma, dağ/bağ), so a shared final vowel alone is no rhyme.
 * Children's verse often repeats a suffix after the rhyme (redif); the
 * check looks at the word as written.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";
import { devoiced, spelledRhyme } from "./spelledRhyme";

const WEAK = new Set("ve ile de da ki mi mı mu mü bir bu şu o ben sen biz siz".split(" "));
const VOWELS = /[aeıioöuüâîû]/g;

function lower(word: string): string {
  return word.toLocaleLowerCase("tr").replace(/â/g, "a").replace(/î/g, "i").replace(/û/g, "u");
}

function tail(word: string): string {
  const w = lower(word);
  const vowels = [...w.matchAll(VOWELS)];
  if (vowels.length === 0) return w;
  const last = vowels[vowels.length - 1]!;
  const from = last.index! === w.length - 1 && last.index! > 0 ? last.index! - 1 : last.index!;
  return w.slice(from);
}

export const tr: LanguagePack = {
  code: "tr",
  englishName: "Turkish",
  review: "needs-native-review",
  // The common-word list misses most verb forms (past tenses, persons), so ordinary verbs read as rare.
  // No rare-word budget until the list is built from stems.
  words: { rareWordBudget: false },
  verse: {
    system: "syllabic",
    syllables: (word) => {
      const count = Math.max(1, (lower(word).match(VOWELS) ?? []).length);
      if (count === 1) return WEAK.has(lower(word)) ? "0" : "1";
      return stressFromEnd(count, 1);
    },
    rhymes: (a, b) => spelledRhyme(tail(a), tail(b), (ending) => devoiced(ending.replace(/c/g, "ç"))),
    wornRhymes: [
      ["gönül", "gül", "bülbül"],
      ["yar", "var", "bahar"],
      ["can", "canan", "heyecan"],
      ["gece", "hece", "bilmece"],
      ["güneş", "eş", "ateş"],
    ],
    rules:
      "Full rhymes (tam or zengin kafiye): the last vowel and every sound after it match, and for a word ending in a vowel the consonant before it too (kedi/dedi, dağ/bağ, elma/alma). A repeated suffix after the rhyme (redif) is welcome, but the suffix alone is no rhyme (geliyor/gidiyor needs a rhyme before -iyor). Turkish verse is measured in syllables (hece ölçüsü): keep the lines of a stanza to the same count.",
  },
  craft: {
    stockPhrases: [
      "öğrendi ki", "şunu öğrendi", "en önemli şey", "o günden sonra", "o günden beri",
      "en güzel gün", "bir varmış bir yokmuş", "mutlu mesut yaşadılar", "kalbi küt küt", "sevinçle doldu",
      "kocaman bir gülümsemeyle", "kulaklarına kadar gülümsedi", "gözleri parladı", "ışıl ışıl", "sihirli",
      "pırıl pırıl", "birden", "aniden", "yavaşça", "tüm gücüyle", "birlikte, ",
      "arkadaşlık demek", "gerçek dostlar", "dostluğun gücü", "küçük kahraman", "cesur küçük",
    ],
    fillerWords: ["çok", "gerçekten", "sadece", "oldukça", "biraz", "başladı", "bir şekilde", "aslında"],
    moral: /(?<![\p{L}])(öğrendi|öğrendiler|ders|anladı ki|anladılar ki|en önemli(si)? (şey )?(budur|buydu)|gerçek hazine)(?![\p{L}])/iu,
    wornTitles: [
      "Son …", "… Sönmeden Önce", "… Günü", "Küçük …", "… ve Büyük …",
      "…'nin Büyük Macerası", "Sihirli …", "…'nin Büyük Günü",
    ],
  },
  metreExamples: {
    "two-beat": "Şap, şap, / küvette. / Ördek vak vak / der işte.",
    chant: "Tıpış tıpış yokuş yukarı, / gider kuzu Sarı Sarı.",
    bounce: "Bahçede bir rüzgâr esiyordu yaramaz mı yaramaz, / elmalar yuvarlanıp şarkı söylüyordu, bu az mı az.",
    steady: "Tilki gitti Ay'ı bulmaya, / merdivenle çıktı yukarıya.",
    ballad: "Fenerci kızı küçük Ela / martılara ıslık çalardı; / bir gece fırtına çağırdı, / onu cebinde saklardı.",
    lullaby: "Uyu yavrum, baykuş daha uyanık, / dalda türkü söyler, sesi alçacık.",
  },
  examples: [
    {
      id: "tr-ayi-yatak",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Ayıcık nerede?\nKutuda değil.\nÇizmede değil.\n\nİşte Ayıcık!\nYatakta.\nDefne'nin altında.\nEzilmiş, sıcacık,\nve bekliyor.",
    },
    {
      id: "tr-kova-delik",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Can'ın bir kovası var. Kovanın bir deliği var.\n\nCan kovayı kumla dolduruyor. Şşşşt, kum kaçıyor.\nCan yine dolduruyor. Şşşşt.\n\n\"Kova,\" diyor Can, \"yapma.\"\nKova durmuyor.\n\nCan da kovayı başına geçiriyor, şapka gibi.\nŞşşşt.\nArtık Can'ın saçları kumdan.",
    },
    {
      id: "tr-kurbaga-su",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "Bahçe kapısının yanında\nkurbağa Lale oturur;\nzıplar, şıpırdar, vıraklar,\nyağmur gelince coşturur.\n\nŞemsiyeyle bir çocuk geçer,\ntasmasız bir köpek koşar.\nLale yağmura göz kırpar,\nsu birikintisi taşar.",
    },
    {
      id: "tr-dede-hemen",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Dedem \"hemen\" dediğinde, başkalarının kastettiği şeyi kastetmez. Annemin hemen'i radyoda bir şarkı kadar sürer. Dedemin hemen'i domatesler kızarana kadar sürer.\n\nEmir bunu alışveriş listesinin arkasına yazdı, ileride kanıtı olsun diye.",
    },
  ],
};
