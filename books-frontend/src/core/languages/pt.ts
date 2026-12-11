/**
 * Portuguese (Portugal and Brazil). Spelling shows the stress: a written
 * accent or a tilde, else the ending rule (words ending in a, e, o, am, em,
 * ens, with or without s, are stressed on the next-to-last syllable; the rest
 * on the last). A rhyme runs from the stressed vowel to the end
 * (gato/sapato, mão/pão), decided from the letters with s/z/ç and c/qu
 * evened out.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER, stressFromEnd } from "./bands";
import { nucleiOf, romanceTail } from "./romance";

const ACCENTED = /[áéíóúâêô]/;
const TILDE = /[ãõ]/;
const WEAK = new Set("o a os as um uma e de do da dos das em no na com por que se me te lhe é ao à".split(" "));

/**
 * The word as its syllables fall: nasal diphthongs (ão, õe, ãe) as one vowel,
 * and an unaccented final -ia, -io, -ua (dia, rio, lua) split in two, since
 * Portuguese stresses the i or u there (an earlier stress is written: história).
 */
function spelled(word: string): string {
  const w = word.toLowerCase().replace(/ão/g, "ãu").replace(/õe/g, "õi").replace(/ãe/g, "ãi");
  return ACCENTED.test(w) || TILDE.test(w) ? w : w.replace(/([iu])([aeo]s?)$/, "$1·$2");
}

/** Portuguese spelling made to sound alike for rhyme. */
function sound(word: string): string {
  return spelled(word)
    .replace(/(?<![cln])h/g, "")
    .replace(/qu(?=[eiéí])/g, "k")
    .replace(/gu(?=[eiéí])/g, "g")
    .replace(/ç/g, "s")
    .replace(/ss/g, "s")
    .replace(/c(?=[eiéíê])/g, "s")
    .replace(/c/g, "k")
    .replace(/z$/g, "s")
    .replace(/am$/g, "ãu");
}

function stressOf(word: string, count: number): number {
  if (count <= 1) return 1;
  const nuclei = nucleiOf(spelled(word));
  const marked = nuclei.findIndex((n) => ACCENTED.test(n.text));
  if (marked >= 0) return nuclei.length - marked;
  const tilde = nuclei.findIndex((n) => TILDE.test(n.text));
  if (tilde >= 0) return nuclei.length - tilde;
  return /([aeo]s?|am|em|ens)$/.test(spelled(word)) ? 2 : 1;
}

function syllables(word: string): string {
  const count = Math.max(1, nucleiOf(spelled(word)).length);
  if (count === 1) return WEAK.has(word) ? "0" : "1";
  return stressFromEnd(count, stressOf(word, count));
}

function rhymes(a: string, b: string): boolean {
  const ta = romanceTail(sound(a), stressOf(a, nucleiOf(spelled(a)).length)).replace("·", "");
  const tb = romanceTail(sound(b), stressOf(b, nucleiOf(spelled(b)).length)).replace("·", "");
  return ta === tb;
}

export const pt: LanguagePack = {
  code: "pt",
  englishName: "Portuguese",
  review: "needs-native-review",
  verse: {
    system: "syllabic",
    syllables: (word) => syllables(word),
    rhymes: (a, b) => rhymes(a, b),
    wornRhymes: [
      ["coração", "canção", "emoção", "ilusão", "mão"],
      ["amor", "flor", "cor", "calor"],
      ["lua", "rua", "sua", "tua"],
      ["estrela", "bela", "janela"],
      ["alegria", "dia", "magia", "fantasia"],
    ],
    rules:
      "Full rhymes only: from the stressed vowel to the end the words sound exactly the same (gato/sapato, mão/pão, janela/panela). Never a rhyme that only shares the vowels inside a rhyming pair, never the same word, and not the same verb ending doing all the work (-ando/-ando, -ar/-ar). Portuguese verse is measured in syllables: keep the lines of a stanza to the same count, with the last stress in the same place.",
  },
  craft: {
    stockPhrases: [
      "aprendeu que", "tinha aprendido", "a coisa mais importante", "a partir daquele dia", "desde aquele dia",
      "o melhor dia", "era uma vez", "e viveram felizes", "o coração batia", "cheio de alegria", "cheia de alegria",
      "com um grande sorriso", "sorriu de orelha a orelha", "os olhos brilhavam", "brilhav", "mágic", "cintil",
      "de repente", "suavemente", "com todas as forças", "juntos, ",
      "a amizade é", "verdadeiros amigos", "o poder da", "pequeno corajoso", "pequena corajosa",
    ],
    fillerWords: ["muito", "realmente", "mesmo", "bastante", "um pouco", "começou a", "pôs-se a", "de alguma forma"],
    moral: /(?<![\p{L}])(aprendeu|aprenderam|lição|percebeu que|perceberam que|o (mais )?importante (é|era)|o verdadeiro tesouro)(?![\p{L}])/iu,
    wornTitles: [
      "O último …", "Antes que se apague …", "O dia em que …", "O pequeno … que …", "… e o grande …",
      "A grande aventura de …", "O … mágico", "O grande dia de …",
    ],
  },
  metreExamples: {
    "two-beat": "Chape, chape, / banho já. / Diz o pato: / quá, quá, quá!",
    chant: "Passo a passo, monte acima, / lá vai a cabra Carolina.",
    bounce: "Pelo pomar corria um vento maroto e veloz, / e as maçãs rebolavam cantando com uma só voz.",
    steady: "A raposa foi buscar a lua / com uma escada e uma perua.",
    ballad: "A filha do faroleiro, Bia, / chamava as gaivotas; / chamou de noite uma tempestade / e escondeu-a nas botas.",
    lullaby: "Dorme, menino, que a coruja está acordada, / e canta baixinho no ramo da estrada.",
  },
  examples: [
    {
      id: "pt-urso-cama",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Onde está o Urso?\nNa caixa, não.\nNa bota, não.\n\nAqui está o Urso!\nNa cama.\nDebaixo da Lia.\nEsmagado, quentinho\ne à espera.",
    },
    {
      id: "pt-balde-buraco",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "O Tomás tem um balde. O balde tem um buraco.\n\nO Tomás enche-o de areia. Chhhh, foge tudo.\nO Tomás enche-o outra vez. Chhhh.\n\n— Balde — diz o Tomás —, para com isso.\nO balde não para.\n\nEntão o Tomás põe o balde na cabeça, como um chapéu.\nChhhh.\nAgora o Tomás tem cabelo de areia.",
    },
    {
      id: "pt-ra-poca",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "Numa poça junto ao muro\nmora a rã Filomena.\nSalta, salta, faz splash,\nnunca está serena.\n\nPassa um menino de chapéu,\npassa um cão sem coleira.\nFilomena pisca o olho\ne a chuva brinca à beira.",
    },
    {
      id: "pt-avo-ja",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Quando o avô diz «já vou», não quer dizer o mesmo que as outras pessoas. O já vou da mãe dura o tempo de uma canção na rádio. O já vou do avô dura até os tomates ficarem vermelhos.\n\nO Rui escreveu isto nas costas da lista das compras, para ter provas.",
    },
  ],
  regions: {
    "pt-BR": { stockPhrases: ["começou a sorrir", "estava muito feliz"], fillerWords: ["meio que", "tipo"] },
  },
};
