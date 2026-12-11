/**
 * Metres for rhyming books, each for the ages it suits.
 *
 * A verse draft is written in one named metre, so every line can be read
 * aloud on the same beat. Without one, the writer drifts between beats from
 * stanza to stanza, which is exactly what makes a parent stumble. When the
 * parent does not choose, one of the band's metres is picked at random (a calm
 * one for bedtime), the same way the storyteller's voice is.
 */

export interface Metre {
  id: string;
  label: string;
  /** The beat, for the writer: unstressed "da", stressed "DUM". */
  pattern: string;
  /** Repeating foot as stress digits (1 stressed), for the code check. */
  foot: "01" | "001" | "10" | "100";
  /** Beats per line. */
  beats: number;
  /** What it is good for, for the writer. */
  feel: string;
  /** An original line in the metre, per language. */
  example: { en: string; de: string };
  bands: readonly string[];
  /** Suits a story that winds down to sleep. */
  bedtime: boolean;
}

export const METRES: readonly Metre[] = [
  {
    id: "two-beat",
    label: "Two beats",
    pattern: "DUM-da DUM, two beats to a very short line",
    foot: "10",
    beats: 2,
    feel: "the tiniest listeners: short lines a baby can bounce to, with a beat you could clap",
    example: { en: "Splash, splash, / in the tub. / Duck says quack, / rub-a-dub.", de: "Platsch, platsch, / Bad ist da. / Ente quakt: / Hurra!" },
    bands: ["0-11m", "12-23m", "2y", "0-2"],
    bedtime: true,
  },
  {
    id: "chant",
    label: "Chant",
    pattern: "DUM-da DUM-da DUM-da DUM, four strong beats that start on the beat",
    foot: "10",
    beats: 4,
    feel: "a confident chant to march, clap or skip to; every line starts on a strong beat",
    example: { en: "Stomping, stomping, up the hill, / Fergus never could keep still.", de: "Stampfen, stampfen, Berg hinauf, / Fridolin hört gar nicht auf." },
    bands: ["12-23m", "2y", "3y", "4-5", "0-2", "3-5"],
    bedtime: false,
  },
  {
    id: "bounce",
    label: "Bounce",
    pattern: "da-da-DUM da-da-DUM da-da-DUM da-da-DUM, four galloping beats with two light syllables before each",
    foot: "001",
    beats: 4,
    feel: "lively, funny, rolling stories that gallop to the page turn; the light syllables must stay light",
    example: { en: "When the wind in the orchard went whooshing around, / every apple went bump on the soft, muddy ground.", de: "Und der Wind in den Bäumen, der pustete sehr, / und die Äpfel, die purzelten kreuz und quer." },
    bands: ["3y", "4-5", "6-7", "8-9", "3-5", "6-8"],
    bedtime: false,
  },
  {
    id: "steady",
    label: "Steady",
    pattern: "da-DUM da-DUM da-DUM da-DUM, four even beats",
    foot: "01",
    beats: 4,
    feel: "a clear, even walk for a story with a plot; calm enough for bedtime, sturdy enough for adventure",
    example: { en: "The fox went out to find the moon / and took a ladder and a spoon.", de: "Der Fuchs ging los, den Mond zu sehn, / mit einer Leiter, das war schön." },
    bands: ["3y", "4-5", "6-7", "8-9", "10-12", "3-5", "6-8", "9-12"],
    bedtime: true,
  },
  {
    id: "ballad",
    label: "Ballad",
    pattern: "da-DUM ×4, then da-DUM ×3, alternating, with lines two and four rhyming",
    foot: "01",
    beats: 4,
    feel: "a story told like an old song, for a real plot with a turn: the short line lands each stanza",
    example: { en: "The lighthouse keeper's daughter Bea / could whistle down the gulls; / she whistled up a storm one night / and hid among the hulls.", de: "Die Leuchtturmwärter-Tochter Lea / rief Möwen übers Meer; / sie rief sie einmal in der Nacht, / da kam der Sturm daher." },
    bands: ["6-7", "8-9", "10-12", "6-8", "9-12"],
    bedtime: false,
  },
  {
    id: "lullaby",
    label: "Lullaby",
    pattern: "DUM-da-da DUM-da-da, a rocking beat like a cradle",
    foot: "100",
    beats: 3,
    feel: "a slow rocking beat for winding down: soft sounds, long vowels, each stanza quieter than the last",
    example: { en: "Hushabye, little one, cuddle up tight, / the owls in the meadow are singing goodnight.", de: "Schlafe nun, Kleines, die Sterne sind wach, / und leise, ganz leise, schläft auch das Dach." },
    bands: ["0-11m", "12-23m", "2y", "3y", "4-5", "0-2", "3-5"],
    bedtime: true,
  },
];

export function isMetreId(value: unknown): value is string {
  return typeof value === "string" && METRES.some((metre) => metre.id === value);
}

export function metreById(id: string | null | undefined): Metre | null {
  return METRES.find((metre) => metre.id === id) ?? null;
}

/** The metres for a band; for bedtime, the calm ones when there are any. */
export function metresFor(ageRangeId: string, options: { bedtime?: boolean } = {}): Metre[] {
  const fit = METRES.filter((metre) => metre.bands.includes(ageRangeId));
  if (!options.bedtime) return fit;
  const calm = fit.filter((metre) => metre.bedtime);
  return calm.length > 0 ? calm : fit;
}

export function pickMetre(ageRangeId: string, options: { bedtime?: boolean; random?: () => number } = {}): Metre | null {
  const pool = metresFor(ageRangeId, options);
  if (pool.length === 0) return null;
  const roll = (options.random ?? Math.random)();
  return pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))]!;
}

/** The metre as the writer reads it, in the book's language. */
export function metreLines(metre: Metre, locale?: string | null): string {
  const example = (locale ?? "").toLowerCase().startsWith("de") ? metre.example.de : metre.example.en;
  return [
    `${metre.label}: ${metre.pattern}.`,
    `Good for ${metre.feel}.`,
    `It sounds like this (an example of the beat only, never to be copied): ${example}`,
  ].join("\n");
}

/**
 * How well a line keeps a metre: the share of its stressed syllables that fall
 * on the metre's beats, at the best starting point (a line may open with a
 * light syllable or drop one). 1 when the line has no stresses to place.
 */
export function metreFit(stresses: string, metre: Metre): number {
  const stressed = [...stresses].flatMap((digit, i) => (digit === "1" ? [i] : []));
  if (stressed.length === 0) return 1;
  const size = metre.foot.length;
  const beat = metre.foot.indexOf("1");
  let best = 0;
  for (let offset = 0; offset < size; offset += 1) {
    const on = stressed.filter((i) => (i + offset) % size === beat).length;
    best = Math.max(best, on / stressed.length);
  }
  return best;
}
