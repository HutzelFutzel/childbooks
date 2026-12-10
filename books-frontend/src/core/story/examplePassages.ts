/**
 * Example passages: the craft bar, shown, not described.
 *
 * A model told "use precise verbs and fresh images" nods and writes the same
 * story; one shown two short passages that do it writes up to them. Each
 * passage here is original to this project, written for one age group and one
 * storyteller's voice, and kept free of the stock phrases `wordCraft.ts`
 * flags. The writer is told they set the level only: nothing in them (words,
 * images, names, situations) may be reused, and the evaluation measures how
 * much of them leaks into the drafts.
 *
 * They should be read and, where needed, rewritten by a picture-book editor
 * before they are treated as final. German passages are written in German,
 * not translated.
 */
import { craftLanguage } from "./wordCraft";

export interface ExamplePassage {
  id: string;
  lang: "en" | "de";
  /** Age bands it is written for (shipped and retired ids). */
  bands: readonly string[];
  /** Storyteller voices it shows (`voiceCards.ts`). */
  voices: readonly string[];
  /** Set in verse. Verse passages are shown only to books in verse, and the other way round. */
  verse?: boolean;
  text: string;
}

const BABY = ["0-11m", "12-23m", "0-2"];
const TODDLER = ["2y", "0-2"];
const PRESCHOOL = ["3y", "4-5", "3-5"];
const EARLY = ["6-7", "6-8"];
const OLDER = ["8-9", "10-12", "9-12"];

export const EXAMPLE_PASSAGES: readonly ExamplePassage[] = [
  // ── English ──────────────────────────────────────────────────────────────
  {
    id: "en-bear-bed",
    lang: "en",
    bands: [...BABY, ...TODDLER],
    voices: ["warm", "hushed"],
    text: "Where is Bear?\nNot in the box.\nNot in the boot.\n\nHere is Bear!\nIn the bed.\nUnder Lou.\nSquashed and warm\nand waiting.",
  },
  {
    id: "en-tap-talking",
    lang: "en",
    bands: [...BABY, ...TODDLER],
    voices: ["sound-play"],
    text: "Drip. Drop. Drip.\nThe tap is talking.\n\nPlop! goes the spoon.\nSplat! go the peas.\n\nMmm, says Ada.\nMore.",
  },
  {
    id: "en-bucket-hat",
    lang: "en",
    bands: [...TODDLER, "3y"],
    voices: ["dry-funny", "warm", "sound-play"],
    text: "Bo has a bucket. The bucket has a hole.\n\nBo fills it with sand. Shhhhh — out it runs.\nBo fills it again. Shhhhh.\n\n“Bucket,” says Bo, “stop it.”\nThe bucket does not stop it.\n\nSo Bo wears the bucket as a hat.\nShhhhh.\nNow Bo has sand hair.",
  },
  {
    id: "en-boots-warm",
    lang: "en",
    bands: [...TODDLER, "3y"],
    voices: ["hushed", "wonder"],
    text: "The digger is parked. Its bucket is down.\nThe cat is a loaf on the windowsill.\nOutside, the street lamp hums its one long note.\n\nIda’s boots stand side by side by the door,\nstill a little muddy,\nstill warm.",
  },
  {
    id: "en-harbor-home",
    lang: "en",
    bands: PRESCHOOL,
    voices: ["hushed", "warm"],
    text: "The boats come home to the harbor. One by one they bump the wall, soft as a knock from a friend. The ropes go round the posts. The gulls fold up.\n\nAnd Tom, on Papa’s shoulders, is the last thing on the whole quay still awake. Almost.",
  },
  {
    id: "en-mud-who",
    lang: "en",
    bands: PRESCHOOL,
    voices: ["sound-play", "dry-funny", "cheeky"],
    verse: true,
    text: "Mud on the boots,\nmud on the mat,\nmud on the dog\nand the dog’s new hat.\n\nMud on the window,\nmud on the door —\nwho could have tracked it\nacross the floor?\n\n“Not me,” says Teddy.\n“Not me,” says Sue.\nThe dog says nothing.\n(The dog knows who.)",
  },
  {
    id: "en-moon-garden",
    lang: "en",
    bands: PRESCHOOL,
    voices: ["hushed", "warm", "wonder"],
    verse: true,
    text: "The moon came up the garden wall\nas round and quiet as a ball.\nIt peeked inside the rabbit’s run,\nwhere rabbits sleep when days are done.\n\nIt touched the swing, it touched the shed,\nit touched the roof above my head.\nAnd at the window, nose to glass,\nit found a girl who watched it pass.",
  },
  {
    id: "en-pockets-doris",
    lang: "en",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["dry-funny"],
    text: "Mr. Pockets had seventeen pockets. In one pocket he kept a pencil. In another he kept a sandwich. In the pocket over his heart he kept a frog the size of a thumb. Her name was Doris. Doris did not care for the sandwich pocket, and she said so every day at lunch.",
  },
  {
    id: "en-otto-cake",
    lang: "en",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["cheeky"],
    text: "This is Otto. Otto is about to eat a whole cake.\n\nDon’t tell him the cake belongs to the bear.\n\nSeriously. Don’t.\n\n…\n\nOh. You told him.",
  },
  {
    id: "en-snail-letters",
    lang: "en",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["wonder", "dry-funny"],
    text: "In the morning the garden was full of snails. They had been busy all night, writing silver letters on the path. Nell crouched down to read them. She could not read yet. Neither, she suspected, could the snails, but they had written a great deal anyway.",
  },
  {
    id: "en-wind-scarf",
    lang: "en",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["folk-tale"],
    text: "The first night, the wind came to Grandmother’s door and asked for a coat. She gave it her red scarf.\n\nThe second night, the wind came and asked for a hat. She gave it the tea cozy.\n\nThe third night, the wind came and asked for nothing at all. It only sat on the roof, wearing everything, and kept the chimney smoke from blowing into Pip’s window.",
  },
  {
    id: "en-kite-nine",
    lang: "en",
    bands: ["4-5", ...EARLY],
    voices: ["brisk"],
    text: "The kite pulled. Ava pulled back. The kite pulled harder, and Ava’s boots began to slide across the grass — one step, two steps, three — towards the pond.\n\n“Let go!” shouted her brother.\n\nAva did not let go. She dug in her heels, leaned back like the end of a tug-of-war rope, and counted to ten in her biggest voice. On nine, the wind gave up.",
  },
  {
    id: "en-bridge-crow",
    lang: "en",
    bands: [...EARLY, "8-9"],
    voices: ["brisk"],
    text: "The rope bridge creaked. Below it, the stream was louder than it had looked from the top. Jonah put one foot on the first plank. It held. He put his weight on the second. It held — and then, with a sound like a cracker snapping, it didn’t.\n\nJonah grabbed the rope. His sneaker dangled over nothing. Above him, a crow landed on the post and watched, as if it had paid for a ticket.",
  },
  {
    id: "en-kit-age-four",
    lang: "en",
    bands: [...EARLY, ...OLDER],
    voices: ["close-inner", "wonder"],
    text: "Dad said the new house had character. Mira looked for it everywhere. Character was not in the kitchen, which smelled of someone else’s soup. It was not in the bathroom, where the tap coughed twice before it ran.\n\nShe found it at last in her bedroom cupboard: a pencil line on the wall, very low down, and next to it, in careful letters, KIT, AGE 4.",
  },
  {
    id: "en-shoebox-bus",
    lang: "en",
    bands: [...EARLY, "8-9"],
    voices: ["cheeky"],
    text: "Most stories begin at the beginning. This one begins in the middle, because the beginning was long and dull and involved a great deal of waiting for a bus.\n\nSo: the middle. Here is Priya, on the bus at last, holding a shoebox with holes in the lid. Something in the shoebox is scratching. You will want to know what it is. So did the bus driver.",
  },
  {
    id: "en-ice-listening",
    lang: "en",
    bands: OLDER,
    voices: ["wonder", "close-inner"],
    text: "The lake froze the week Gran went into hospital. Theo walked out to the edge each afternoon and listened to it. Ice, it turned out, was not silent. It boomed and ticked and pinged like a wire someone had plucked a long way off.\n\nHe didn’t tell anyone he listened. It felt like the kind of thing that would stop working if you explained it.",
  },
  {
    id: "en-fennimore",
    lang: "en",
    bands: OLDER,
    voices: ["dry-funny", "cheeky"],
    text: "The Fennimore Academy for Gifted Children had only ever had one gifted child, and he had left in 1974 to become a dentist. Since then the school had made do. It had a trophy cabinet full of trophies for things like Best Attendance (Autumn) and Most Improved Handwriting (Left Hand Only), and a headmistress who believed, sincerely, that every child was gifted at something. She had not yet found out what Lucy was gifted at. Neither had Lucy.",
  },
  {
    id: "en-tunnel-water",
    lang: "en",
    bands: OLDER,
    voices: ["brisk", "close-inner"],
    text: "The torch died at the third turn of the tunnel. For a moment Nadia could hear only her own breath, too fast, and Sami’s, slower, as if he were deciding not to panic.\n\nThen she heard the other thing: water, somewhere ahead, running in a place where the map said there was no water at all.",
  },
  {
    id: "en-ferryman",
    lang: "en",
    bands: OLDER,
    voices: ["folk-tale", "wonder"],
    text: "There was once a ferryman who never spoke. People said he had given his voice to the river in exchange for knowing where the rocks were. Every day he poled them across, the farmers and the fishwives and the soldiers going home, and every day the river was a little lower.\n\nOn the morning it was low enough to walk across, the ferryman sat down on the bank and, for the first time in forty years, cleared his throat.",
  },

  // ── Deutsch ──────────────────────────────────────────────────────────────
  {
    id: "de-ente-wanne",
    lang: "de",
    bands: [...BABY, ...TODDLER],
    voices: ["warm", "sound-play"],
    text: "Wo ist Ente?\nNicht im Schuh.\nNicht im Topf.\n\nDa ist Ente!\nIn der Wanne.\nQuietsch, quietsch!\nSie schwimmt zu dir.",
  },
  {
    id: "de-pfuetze-papa",
    lang: "de",
    bands: [...TODDLER, "3y"],
    voices: ["sound-play", "dry-funny"],
    text: "Pitsch, patsch, Pfütze.\nPaula springt hinein.\n\nPlatsch! Die Hose nass.\nPlatsch! Die Mütze nass.\nPlatsch! Der Hund ist nass\nund schüttelt sich – brrrrr –\n\njetzt ist auch Papa nass.",
  },
  {
    id: "de-haus-atmet",
    lang: "de",
    bands: [...TODDLER, ...PRESCHOOL],
    voices: ["hushed", "wonder"],
    text: "Im Hof ist es still geworden. Die Schaukel schwingt noch einmal, dann nicht mehr. Die Amsel singt ihr letztes Stück vom Dach.\n\nOben im Fenster brennt ein kleines Licht. Dahinter liegt Lotte unter ihrer Decke und hört zu, wie das Haus atmet.",
  },
  {
    id: "de-stein-warm",
    lang: "de",
    bands: ["2y", ...PRESCHOOL],
    voices: ["warm", "hushed"],
    text: "Paul hat einen Stein gefunden. Er ist grau und rund und passt genau in seine Hand.\n\nPaul nimmt ihn mit zum Bäcker, zum Spielplatz und in die Badewanne. Abends legt er ihn neben das Kopfkissen.\n\n„Gute Nacht, Stein“, sagt Paul.\nDer Stein sagt nichts. Aber er ist noch warm.",
  },
  {
    id: "de-regen-frieda",
    lang: "de",
    bands: [...TODDLER, ...PRESCHOOL],
    voices: ["sound-play", "warm"],
    verse: true,
    text: "Regen tropft aufs Fensterbrett,\nFrieda liegt noch warm im Bett.\nRegen trommelt auf das Dach –\nFrieda ist schon längst hellwach.\n\nStiefel an und Jacke zu,\nMütze auf und raus im Nu,\nspringt sie in die größte Pfütze.\nPlatsch! Da schwimmt die Mütze.",
  },
  {
    id: "de-gustav-maeher",
    lang: "de",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["dry-funny"],
    text: "Oma Hilde besaß einen Rasenmäher, der Gustav hieß und nur ansprang, wenn man ihm vorher etwas Nettes sagte.\n\n„Du bist heute wunderbar grün“, sagte Oma Hilde. Gustav rührte sich nicht.\n„Du hast schöne Räder.“ Nichts.\n\nDa beugte sich Jakob über den Motor und flüsterte: „Der Rasenmäher von Herrn Bauer ist viel lauter als du.“\n\nGustav sprang so schnell an, dass Oma Hilde ihren Hut verlor.",
  },
  {
    id: "de-rote-tuer",
    lang: "de",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["cheeky"],
    text: "Das ist Ida. Ida darf auf keinen Fall die rote Tür aufmachen. Das hat ihr großer Bruder gesagt.\n\nDu darfst sie übrigens auch nicht aufmachen.\n\nAlso blätter jetzt bloß nicht um.",
  },
  {
    id: "de-fuchs-muehle",
    lang: "de",
    bands: [...PRESCHOOL, ...EARLY],
    voices: ["folk-tale"],
    text: "In der ersten Nacht klopfte der Fuchs an die Tür der Mühle und bat um Brot. Die Müllerin gab ihm einen Kanten.\n\nIn der zweiten Nacht klopfte er wieder und bat um Milch. Sie gab ihm eine Schale.\n\nIn der dritten Nacht klopfte er nicht. Er saß nur vor der Tür, und als am Morgen der Wolf durchs Tal kam, fand er die Mühle bewacht.",
  },
  {
    id: "de-kroete-reifen",
    lang: "de",
    bands: ["4-5", ...EARLY, "8-9"],
    voices: ["brisk", "dry-funny"],
    text: "Der Fahrradreifen zischte, und dann war es still. Mitten im Wald. Mitten am Nachmittag.\n\nUnd mitten auf dem Weg, genau dort, wo Leni hätte bremsen müssen, saß eine Kröte und sah sie an, als hätte sie das alles geplant.",
  },
  {
    id: "de-opa-gleich",
    lang: "de",
    bands: [...EARLY, ...OLDER],
    voices: ["close-inner", "dry-funny"],
    text: "Wenn Opa „gleich“ sagt, meint er nicht dasselbe wie andere Leute. Bei Mama dauert gleich so lange wie ein Lied im Radio. Bei Opa dauert gleich so lange, bis die Tomaten rot sind.\n\nEmil hat das aufgeschrieben, auf die Rückseite eines Einkaufszettels, damit er später Beweise hat.",
  },
  {
    id: "de-keller-kirschen",
    lang: "de",
    bands: OLDER,
    voices: ["wonder", "close-inner"],
    text: "Im Keller von Tante Rosa roch es nach Äpfeln und nach etwas Älterem darunter. Die Regale reichten bis zur Decke, und auf jedem Glas stand in ihrer schiefen Schrift ein Jahr. 1987. 1993. 2004.\n\nJonas zog eins heraus und hielt es gegen die Glühbirne. Darin schwamm, als Kirschen, ein Sommer, in dem er noch nicht geboren war.",
  },
  {
    id: "de-emeinschaft",
    lang: "de",
    bands: OLDER,
    voices: ["dry-funny", "cheeky"],
    text: "Die Gesamtschule Waldheim hatte drei Ziele, die in goldenen Buchstaben über dem Eingang standen: Wissen. Gemeinschaft. Pünktlichkeit.\n\nDas G von Gemeinschaft war 2011 abgefallen. Seitdem stand dort Emeinschaft, und niemand reparierte es. Der Hausmeister sagte, so sei es ehrlicher.",
  },
];

/** How many passages a draft is shown: enough to set a level, few enough not to set a template. */
export const EXAMPLES_PER_DRAFT = 2;

/**
 * The passages for one draft: the book's language (English for languages
 * without their own), the age band, verse only for verse, the chosen voice
 * first, then at random among the rest, so the same brief is not always shown
 * the same two.
 */
export function pickExamplePassages(opts: {
  locale: string | null | undefined;
  ageRangeId: string;
  voiceId?: string | null;
  verse?: boolean;
  random?: () => number;
  count?: number;
}): ExamplePassage[] {
  const lang = craftLanguage(opts.locale) === "de" ? "de" : "en";
  const random = opts.random ?? Math.random;
  const fits = EXAMPLE_PASSAGES.filter(
    (p) => p.lang === lang && p.bands.includes(opts.ageRangeId) && Boolean(p.verse) === Boolean(opts.verse),
  );
  // A verse book with no verse passage for its band still gets prose ones: the craft bar matters more than the form.
  const pool = fits.length > 0 || !opts.verse ? fits : EXAMPLE_PASSAGES.filter((p) => p.lang === lang && p.bands.includes(opts.ageRangeId));
  const ranked = pool
    .map((p) => ({ p, score: (opts.voiceId && p.voices.includes(opts.voiceId) ? 1 : 0) + random() * 0.9 }))
    .sort((a, b) => b.score - a.score);
  return ranked.slice(0, opts.count ?? EXAMPLES_PER_DRAFT).map((r) => r.p);
}

/** The passages as the writer sees them; "" when there are none. */
export function examplePassagesBlock(passages: readonly ExamplePassage[]): string {
  return passages.map((p) => `<example>\n${p.text}\n</example>`).join("\n");
}
