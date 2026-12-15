/**
 * English. Rhymes are decided from pronunciations (a Pronouncer, the CMU
 * dictionary on the server): two words rhyme when everything from their last
 * stressed vowel on sounds the same. A word the dictionary does not know (a
 * child's name) falls back to its spelling, and a spelling that does not match
 * is "unknown", never "wrong": English spelling cannot prove a rhyme fails.
 * Stress comes from the same pronunciations, small function words read
 * unstressed.
 */
import type { Pronouncer } from "../story/verse";
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER } from "./bands";

const EN_WEAK = new Set(
  "a an the and or but if of to in on at by for from with as is am are was were be been it its his her my your our their him them us me we he she they i you that than so can will has had have do does".split(
    " ",
  ),
);

const VOWEL_PHONE = /\d$/;

/** From the last stressed vowel to the end, stress digits dropped: what must match for a rhyme. */
function phoneTail(phones: readonly string[]): string {
  let at = -1;
  for (let i = phones.length - 1; i >= 0; i -= 1) {
    if (/[12]$/.test(phones[i]!)) {
      at = i;
      break;
    }
  }
  for (let i = phones.length - 1; at < 0 && i >= 0; i -= 1) if (VOWEL_PHONE.test(phones[i]!)) at = i;
  if (at < 0) return phones.join(" ");
  const tail = phones.slice(at).map((phone) => phone.replace(/\d$/, ""));
  // Before an r the dictionary spells one sound two ways (here/smear, there/bear, more/four).
  if (tail[1] === "R") tail[0] = R_VOWELS[tail[0]!] ?? tail[0]!;
  return tail.join(" ");
}

const R_VOWELS: Record<string, string> = { IY: "IH", EY: "EH", OW: "AO", UW: "UH" };

/** English spelling's guess at a rhyme tail: the last vowel group and what follows, a silent e dropped. */
function spellingTail(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length > 3 && /[^aeiou]e$/.test(w)) w = w.slice(0, -1);
  const match = w.match(/[aeiouy]+[^aeiouy]*$/);
  return match ? match[0] : w;
}

function englishSyllables(word: string, pronounce?: Pronouncer | null): string {
  const known = pronounce?.(word)?.[0];
  if (known) {
    const vowels = known.filter((phone) => VOWEL_PHONE.test(phone));
    if (vowels.length === 1) return EN_WEAK.has(word) ? "0" : "1";
    return vowels.map((phone) => (/[12]$/.test(phone) ? "1" : "0")).join("");
  }
  let w = word.replace(/[^a-z]/g, "");
  if (!w) return "";
  if (w.length > 2 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) w = w.slice(0, -1);
  if (/[^td]ed$/.test(w)) w = w.slice(0, -2) + "d";
  const count = Math.max(1, (w.match(/[aeiouy]+/g) ?? []).length);
  if (count === 1) return EN_WEAK.has(word) ? "0" : "1";
  return "1" + "0".repeat(count - 1);
}

function englishRhyme(a: string, b: string, pronounce?: Pronouncer | null): boolean | null {
  const pa = pronounce?.(a);
  const pb = pronounce?.(b);
  if (pa && pb) {
    const tails = new Set(pa.map(phoneTail));
    return pb.some((phones) => tails.has(phoneTail(phones)));
  }
  return spellingTail(a) === spellingTail(b) ? true : null;
}


/**
 * Forms of an English word to look up when the word itself is not on the
 * common list: the list has "cuddle" and "cuddling", not "cuddled".
 */
function englishBaseForms(word: string): string[] {
  const forms: string[] = [];
  const add = (stem: string) => {
    if (stem.length >= 3) forms.push(stem, `${stem}e`);
    // hugged → hug, running → run
    if (stem.length >= 4 && stem.at(-1) === stem.at(-2)) forms.push(stem.slice(0, -1));
  };
  if (word.endsWith("ied") || word.endsWith("ies") || word.endsWith("ier")) forms.push(`${word.slice(0, -3)}y`);
  if (word.endsWith("iest")) forms.push(`${word.slice(0, -4)}y`);
  if (word.endsWith("ed")) add(word.slice(0, -2));
  if (word.endsWith("ing")) add(word.slice(0, -3));
  if (word.endsWith("es")) forms.push(word.slice(0, -2));
  if (word.endsWith("s") && !word.endsWith("ss")) forms.push(word.slice(0, -1));
  if (word.endsWith("er") || word.endsWith("est")) add(word.slice(0, word.endsWith("er") ? -2 : -3));
  if (word.endsWith("ly")) forms.push(word.slice(0, -2));
  return forms;
}

export const en: LanguagePack = {
  code: "en",
  englishName: "English",
  review: "native-reviewed",
  words: { baseForms: englishBaseForms },
  verse: {
    system: "accentual",
    syllables: (word, pronounce) => englishSyllables(word, pronounce),
    rhymes: (a, b, pronounce) => englishRhyme(a, b, pronounce),
    wornRhymes: [
      ["night", "light", "bright", "tight", "sight"],
      ["day", "play", "way", "away", "say"],
      ["fun", "sun", "run", "done"],
      ["bed", "head", "said"],
      ["tree", "free", "me", "see", "be"],
      ["you", "too", "do", "new"],
      ["heart", "start", "apart"],
    ],
    rules:
      "Full rhymes only: everything from the last stressed vowel to the end of the word sounds the same (cat/hat, along/song, tumble/rumble). No near-rhymes (time/line, home/stone) and no rhymes that only look alike on the page (love/move).",
  },
  craft: {
    stockPhrases: [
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
    fillerWords: ["very", "really", "just", "quite", "so much", "began to", "started to", "a little bit", "kind of", "sort of"],
    moral: /\b(learn(ed|t)|lesson|realiz(ed|es)|understood that|important (thing|to)|the (real|true) (treasure|magic|gift))\b/i,
    wornTitles: [
      "The Last …", "Before the … Goes Out", "The Day the …", "The Little … Who …", "… and the Big …",
      "The Great … Adventure", "The Magic …", "…'s Big Day", "The … That Wasn't", "Where the … Go",
    ],
  },
  metreExamples: {
    "two-beat": "Splash, splash, / in the tub. / Duck says quack, / rub-a-dub.",
    chant: "Stomping, stomping, up the hill, / Fergus never could keep still.",
    bounce: "When the wind in the orchard went whooshing around, / every apple went bump on the soft, muddy ground.",
    steady: "The fox went out to find the moon / and took a ladder and a spoon.",
    ballad: "The lighthouse keeper's daughter Bea / could whistle down the gulls; / she whistled up a storm one night / and hid among the hulls.",
    lullaby: "Hushabye, little one, cuddle up tight, / the owls in the meadow are singing goodnight.",
  },
  examples: [
  {
    id: "en-bear-bed",
    bands: [...BABY, ...TODDLER],
    voices: ["warm", "hushed"],
    text: "Where is Bear?\nNot in the box.\nNot in the boot.\n\nHere is Bear!\nIn the bed.\nUnder Lou.\nSquashed and warm\nand waiting.",
  },
  {
    id: "en-tap-talking",
    bands: [...BABY, ...TODDLER],
    voices: ["sound-play"],
    text: "Drip. Drop. Drip.\nThe tap is talking.\n\nPlop! goes the spoon.\nSplat! go the peas.\n\nMmm, says Ada.\nMore.",
  },
  {
    id: "en-bucket-hat",
    bands: [...TODDLER, "3y"],
    voices: ["dry-funny", "warm", "sound-play"],
    text: "Bo has a bucket. The bucket has a hole.\n\nBo fills it with sand. Shhhhh — out it runs.\nBo fills it again. Shhhhh.\n\n“Bucket,” says Bo, “stop it.”\nThe bucket does not stop it.\n\nSo Bo wears the bucket as a hat.\nShhhhh.\nNow Bo has sand hair.",
  },
  {
    id: "en-boots-warm",
    bands: [...TODDLER, "3y"],
    voices: ["hushed", "wonder"],
    text: "The digger is parked. Its bucket is down.\nThe cat is a loaf on the windowsill.\nOutside, the street lamp hums its one long note.\n\nIda’s boots stand side by side by the door,\nstill a little muddy,\nstill warm.",
  },
  {
    id: "en-harbor-home",
    bands: PRESCHOOL,
    voices: ["hushed", "warm"],
    text: "The boats come home to the harbor. One by one they bump the wall, soft as a knock from a friend. The ropes go round the posts. The gulls fold up.\n\nAnd Tom, on Papa’s shoulders, is the last thing on the whole quay still awake. Almost.",
  },
  {
    id: "en-mud-who",
    bands: PRESCHOOL,
    voices: ["sound-play", "dry-funny", "cheeky"],
    verse: true,
    text: "Mud on the boots,\nmud on the mat,\nmud on the dog\nand the dog’s new hat.\n\nMud on the window,\nmud on the door —\nwho could have tracked it\nacross the floor?\n\n“Not me,” says Teddy.\n“Not me,” says Sue.\nThe dog says nothing.\n(The dog knows who.)",
  },
  {
    id: "en-moon-garden",
    bands: PRESCHOOL,
    voices: ["hushed", "warm", "wonder"],
    verse: true,
    text: "The moon came up the garden wall\nas round and quiet as a ball.\nIt peeked inside the rabbit’s run,\nwhere rabbits sleep when days are done.\n\nIt touched the swing, it touched the shed,\nit touched the roof above my head.\nAnd at the window, nose to glass,\nit found a girl who watched it pass.",
  },
  {
    id: "en-pockets-doris",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["dry-funny"],
    text: "Mr. Pockets had seventeen pockets. In one pocket he kept a pencil. In another he kept a sandwich. In the pocket over his heart he kept a frog the size of a thumb. Her name was Doris. Doris did not care for the sandwich pocket, and she said so every day at lunch.",
  },
  {
    id: "en-otto-cake",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["cheeky"],
    text: "This is Otto. Otto is about to eat a whole cake.\n\nDon’t tell him the cake belongs to the bear.\n\nSeriously. Don’t.\n\n…\n\nOh. You told him.",
  },
  {
    id: "en-snail-letters",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["wonder", "dry-funny"],
    text: "In the morning the garden was full of snails. They had been busy all night, writing silver letters on the path. Nell crouched down to read them. She could not read yet. Neither, she suspected, could the snails, but they had written a great deal anyway.",
  },
  {
    id: "en-wind-scarf",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["folk-tale"],
    text: "The first night, the wind came to Grandmother’s door and asked for a coat. She gave it her red scarf.\n\nThe second night, the wind came and asked for a hat. She gave it the tea cozy.\n\nThe third night, the wind came and asked for nothing at all. It only sat on the roof, wearing everything, and kept the chimney smoke from blowing into Pip’s window.",
  },
  {
    id: "en-kite-nine",
    bands: ["4-5", ...EARLY],
    voices: ["brisk"],
    text: "The kite pulled. Ava pulled back. The kite pulled harder, and Ava’s boots began to slide across the grass — one step, two steps, three — towards the pond.\n\n“Let go!” shouted her brother.\n\nAva did not let go. She dug in her heels, leaned back like the end of a tug-of-war rope, and counted to ten in her biggest voice. On nine, the wind gave up.",
  },
  {
    id: "en-bridge-crow",
    bands: [...EARLY, "8-9"],
    voices: ["brisk"],
    text: "The rope bridge creaked. Below it, the stream was louder than it had looked from the top. Jonah put one foot on the first plank. It held. He put his weight on the second. It held — and then, with a sound like a cracker snapping, it didn’t.\n\nJonah grabbed the rope. His sneaker dangled over nothing. Above him, a crow landed on the post and watched, as if it had paid for a ticket.",
  },
  {
    id: "en-kit-age-four",
    bands: [...EARLY, ...OLDER],
    voices: ["close-inner", "wonder"],
    text: "Dad said the new house had character. Mira looked for it everywhere. Character was not in the kitchen, which smelled of someone else’s soup. It was not in the bathroom, where the tap coughed twice before it ran.\n\nShe found it at last in her bedroom cupboard: a pencil line on the wall, very low down, and next to it, in careful letters, KIT, AGE 4.",
  },
  {
    id: "en-shoebox-bus",
    bands: [...EARLY, "8-9"],
    voices: ["cheeky"],
    text: "Most stories begin at the beginning. This one begins in the middle, because the beginning was long and dull and involved a great deal of waiting for a bus.\n\nSo: the middle. Here is Priya, on the bus at last, holding a shoebox with holes in the lid. Something in the shoebox is scratching. You will want to know what it is. So did the bus driver.",
  },
  {
    id: "en-ice-listening",
    bands: OLDER,
    voices: ["wonder", "close-inner"],
    text: "The lake froze the week Gran went into hospital. Theo walked out to the edge each afternoon and listened to it. Ice, it turned out, was not silent. It boomed and ticked and pinged like a wire someone had plucked a long way off.\n\nHe didn’t tell anyone he listened. It felt like the kind of thing that would stop working if you explained it.",
  },
  {
    id: "en-fennimore",
    bands: OLDER,
    voices: ["dry-funny", "cheeky"],
    text: "The Fennimore Academy for Gifted Children had only ever had one gifted child, and he had left in 1974 to become a dentist. Since then the school had made do. It had a trophy cabinet full of trophies for things like Best Attendance (Autumn) and Most Improved Handwriting (Left Hand Only), and a headmistress who believed, sincerely, that every child was gifted at something. She had not yet found out what Lucy was gifted at. Neither had Lucy.",
  },
  {
    id: "en-tunnel-water",
    bands: OLDER,
    voices: ["brisk", "close-inner"],
    text: "The torch died at the third turn of the tunnel. For a moment Nadia could hear only her own breath, too fast, and Sami’s, slower, as if he were deciding not to panic.\n\nThen she heard the other thing: water, somewhere ahead, running in a place where the map said there was no water at all.",
  },
  {
    id: "en-ferryman",
    bands: OLDER,
    voices: ["folk-tale", "wonder"],
    text: "There was once a ferryman who never spoke. People said he had given his voice to the river in exchange for knowing where the rocks were. Every day he poled them across, the farmers and the fishwives and the soldiers going home, and every day the river was a little lower.\n\nOn the morning it was low enough to walk across, the ferryman sat down on the bank and, for the first time in forty years, cleared his throat.",
  },
  ],
  regions: {
    "en-GB": { stockPhrases: ["learnt that", "brilliant day"] },
  },
};
