/**
 * Cover concepts: how a book's cover is DESIGNED, not just what it shows.
 *
 * Left to itself, an image model draws every cover the same way: the cast in the
 * middle of a scene, a serif title in plum across the top. Shelves in a real
 * bookshop look nothing like that, because a designer first picks an idea for
 * the cover (a close-up, a tiny figure in a huge world, a vignette on a field of
 * color, a frame of story things…) and then letters the title to belong to it.
 *
 * So a book gets two choices, made once and kept on its cover specs:
 *   - a {@link CoverConcept}: the composition of the front, where the title
 *     goes, and what the back cover does with the same idea;
 *   - a {@link CoverLettering}: how the words are set, when they are painted.
 *
 * {@link pickCoverDesign} chooses them from a seed (the book) while avoiding
 * what the reader's last books used, so a second or third book never looks
 * like the first. Both are prompt fragments, in English, and never name an art
 * style: the book's look is chosen elsewhere and applies to every concept.
 *
 * Pure and platform-free: the screenplay (backend), the cover render (both)
 * and the cover studio (client) read the same catalogue.
 */

export interface CoverConcept {
  id: string;
  /** Short name for the studio's picker. */
  label: string;
  /** One line for the studio's picker. */
  blurb: string;
  /**
   * What the screenplay is told to design the front around. Written for the
   * planner, who then fills it with this story's own characters and things.
   */
  plan: string;
  /** The front picture's composition, for the illustrator. */
  composition: string;
  /** Where the painted words sit in this concept. */
  titleZone: string;
  /**
   * Where an editable (not painted) title goes, so the picture leaves that
   * band calm and the text layer is seeded there.
   */
  overlayTitle: "top" | "bottom";
  /** What the back cover does with the same idea (planner and illustrator). */
  back: string;
  /** Lettering that suits this concept, best first. */
  letterings: readonly string[];
  /** The youngest reader (years) this concept suits; omitted for every age. */
  minAge?: number;
}

export interface CoverLettering {
  id: string;
  label: string;
  /** How the words are set, for the illustrator. */
  instruction: string;
}

export const COVER_LETTERINGS: readonly CoverLettering[] = [
  {
    id: "hand-chunky",
    label: "Chunky hand-lettering",
    instruction:
      "Hand-drawn display lettering: big, bouncy, slightly irregular letters of varied size and baseline, as a picture-book illustrator letters a title by hand — full of character, never a computer font. Fill the letters with one strong flat color and give them a thin darker outline or a soft drop shadow so they stand off the art.",
  },
  {
    id: "painted-brush",
    label: "Painted by the illustrator",
    instruction:
      "Letter the title in the same medium as the artwork itself — painted, inked or drawn with the same tools and texture as the picture, with visible strokes, so the words look made by the illustrator's own hand and belong to the painting rather than sitting on top of it.",
  },
  {
    id: "classic-serif",
    label: "Classic storybook serif",
    instruction:
      "Elegant, generous storybook serif lettering with refined, slightly old-fashioned character (soft wedge serifs, a little swash on a capital), like a treasured classic picture book. Set the subtitle in small, widely letter-spaced capitals, optionally between two tiny ornaments drawn from the story.",
  },
  {
    id: "arched",
    label: "Arched title",
    instruction:
      "Set the title on a gentle arc or wave that follows a shape in the picture — the curve of a hill, a rainbow, the moon, a branch, the rim of an object — so the words and the drawing move together. Keep every letter upright enough to read easily.",
  },
  {
    id: "stacked-mixed",
    label: "Stacked, mixed sizes",
    instruction:
      "Stack the title over several lines in contrasting sizes, the way a poster designer would: the one or two most important words are huge, small connecting words (the, a, and, at, of — or their equivalents in the book's language) are tiny and tucked between them. The block of words forms one tight, lively shape.",
  },
  {
    id: "in-world",
    label: "Part of the picture",
    instruction:
      "Make the title a physical thing inside the scene, lit and textured like everything around it: for example painted on a sign or a wall, chalked on a fence, stitched on a banner, cut out of paper, written in string lights or formed by leaves, clouds, ribbons or toy blocks — whatever this story's world would really hold. It must still read clearly, letter for letter, as the book's title, and be the most prominent writing in the picture.",
  },
  {
    id: "cut-paper",
    label: "Cut-paper letters",
    instruction:
      "Letters that look cut or torn from colored paper and collaged onto the cover: slightly uneven edges, each letter or word in a different paper color taken from the picture's palette, a little tilted, with a faint shadow where the paper lifts.",
  },
  {
    id: "bold-graphic",
    label: "Big bold title",
    instruction:
      "Very large, heavy, rounded display letters in a single bold color, spanning most of the cover's width, confident and graphic like a modern picture-book cover. Let the art interact with the words: a character may lean on a letter, peek from behind one, or a leaf, tail or ribbon may curl through them — without hiding any letter.",
  },
  {
    id: "label-plate",
    label: "Title on a label",
    instruction:
      "Set the title inside a drawn shape that belongs to the cover's world — a ribbon banner, an old label, a cloud, a leaf, a cartouche, a speech-bubble-like plaque — with the words neatly lettered inside it, so the shape and the lettering read as one emblem.",
  },
];

export const COVER_CONCEPTS: readonly CoverConcept[] = [
  {
    id: "close-up",
    label: "Close-up",
    blurb: "The hero, big and close, looking right at you.",
    plan:
      "A CLOSE-UP cover: the main character fills much of the front, seen close (head and shoulders or waist up), with a clear expression that tells what the book feels like — and perhaps the story's key object or companion right beside them. The background is simple: one color field or a soft hint of the setting.",
    composition:
      "Compose the front as a bold close-up: the main character is large, seen from the chest or waist up, cropped generously, looking out at the reader or at something just beside them, with an expression that carries the book's feeling. Keep the background simple and quiet — a single rich color field or a soft, out-of-focus hint of the setting — so the face is the whole cover.",
    titleZone: "in the open area above or beside the character's head",
    overlayTitle: "top",
    back: "On the back: the same simple background color or setting, with one small, quiet spot illustration — the character seen from behind walking off, or the story's key object on its own — leaving most of the back calm.",
    letterings: ["bold-graphic", "hand-chunky", "stacked-mixed", "painted-brush"],
  },
  {
    id: "big-world",
    label: "A big world",
    blurb: "Tiny heroes in a wide, wondrous place.",
    plan:
      "A WIDE-WORLD cover: the story's most wondrous setting shown big and deep, with the characters SMALL in it (about a fifth of the picture's height), so the place itself is the promise of the book. Plenty of sky, ceiling or open space.",
    composition:
      "Compose the front as a wide, deep view of the story's setting: the characters are small in it — roughly a fifth of the picture's height — doing something that invites the reader in, while the place (its landscape, room, street or garden) fills the frame with depth and atmosphere. Leave a generous open area of sky, ceiling or wall.",
    titleZone: "large across the open sky, ceiling or wall area",
    overlayTitle: "top",
    back: "On the back: the same world continues — more of the landscape or room, with one small quiet detail (an animal, a path, a lit window) and a calm open area.",
    letterings: ["arched", "classic-serif", "painted-brush", "stacked-mixed"],
    minAge: 3,
  },
  {
    id: "vignette",
    label: "Vignette on color",
    blurb: "One loose drawing floating on a field of color.",
    plan:
      "A VIGNETTE cover: a single, loosely edged illustration of the characters in one telling moment, floating on a large flat field of solid color (a color that belongs to the story, bold or soft), with no full background scene.",
    composition:
      "Compose the front as a classic picture-book vignette: one self-contained illustration of the characters in a single telling moment, with soft, loose edges that fade into a large flat field of solid paper color. No full scene, no horizon running to the edges — the color field is the background and there is generous empty ground around the drawing. Choose the field color boldly from the story (a deep teal, a warm mustard, a coral, a night blue, a fresh green…), not a default cream.",
    titleZone: "in the open color field above or below the vignette",
    overlayTitle: "bottom",
    back: "On the back: the same flat color field, with one smaller vignette of a secondary moment or the key object, and lots of open color.",
    letterings: ["hand-chunky", "cut-paper", "classic-serif", "bold-graphic"],
  },
  {
    id: "from-above",
    label: "From above",
    blurb: "A bird's-eye view, the scene laid out like a map.",
    plan:
      "A BIRD'S-EYE cover: the scene seen from high above, almost straight down, so the characters and their world form a pattern — a garden, a blanket of toys, rooftops, a pond, a table — with the characters looking up or busy in the middle of it.",
    composition:
      "Compose the front from high above, looking almost straight down: the setting spreads out like a map or a pattern (garden beds, floorboards and toys, rooftops, a pond, a picnic), and the characters are seen from above in it, one of them perhaps looking up at the reader. Strong graphic shapes, no horizon.",
    titleZone: "over a calm, open part of the ground pattern",
    overlayTitle: "top",
    back: "On the back: the same view from above continues across the ground, quieter, with one small surprising detail.",
    letterings: ["bold-graphic", "in-world", "cut-paper", "hand-chunky"],
    minAge: 3,
  },
  {
    id: "peek-through",
    label: "Peek-through",
    blurb: "We peek at the heroes through a window, leaves or a gap.",
    plan:
      "A PEEK-THROUGH cover: a foreground element from the story frames the scene — a window, a gap in a fence or hedge, parted leaves, a door opening, a tent flap — and through it we glimpse the characters, as if the reader were discovering them.",
    composition:
      "Compose the front as a peek-through: a large foreground element from the story — a window frame, a gap in a hedge or fence, parted leaves, a half-open door, a tent flap — forms a shaped frame across the cover, close to the viewer, and through the opening we see the characters a little further away, absorbed in their moment. The foreground frame is darker or more textured, the opening glows.",
    titleZone: "on the foreground frame area around the opening",
    overlayTitle: "top",
    back: "On the back: the same foreground element seen as a calm surface (the wall, the hedge, the door) with the opening closed or empty, and one small clue left behind.",
    letterings: ["in-world", "painted-brush", "label-plate", "classic-serif"],
  },
  {
    id: "in-motion",
    label: "Full of motion",
    blurb: "A dynamic diagonal, caught mid-adventure.",
    plan:
      "An ACTION cover: the characters caught mid-movement in the story's liveliest moment — running, jumping, flying, chasing, tumbling — on a strong diagonal, with wind, scarves, leaves or splashes showing the motion.",
    composition:
      "Compose the front on a strong diagonal: the characters are caught mid-movement — running, leaping, flying, chasing — seen from a low or tilted camera, with movement shown by things that trail and swirl (hair, scarves, leaves, water, sparks). Energy runs from one corner to the opposite one; leave the opposite open corner calm.",
    titleZone: "in the calm corner opposite the movement, following its diagonal",
    overlayTitle: "bottom",
    back: "On the back: the trail the movement left — footprints, a dropped thing, swirling leaves settling — in the same setting, calm and open.",
    letterings: ["bold-graphic", "hand-chunky", "stacked-mixed", "cut-paper"],
  },
  {
    id: "glow",
    label: "A pool of light",
    blurb: "Characters lit by a lamp, moon, fire or window glow.",
    plan:
      "A LIGHT cover: one strong light source from the story — a lantern, a torch, the moon, a campfire, a lit window, a glowing object — lights the characters, while the rest of the cover falls into a deep, rich color. Warm, cinematic, intimate.",
    composition:
      "Compose the front around one strong light source from the story — a lamp, lantern, torch, moon, fire, lit window or glowing object — that pools warm light on the characters, while the rest of the picture falls into a deep, rich surrounding color (night blue, forest green, plum shadow). High contrast between the glow and the dark; the light draws the eye. Keep the story's own time of day: in a daytime story the light is the sun itself — low and golden, backlighting the characters through leaves, a doorway or a window — never turn day into night.",
    titleZone: "in the deep, darker area, lettered in a light color",
    overlayTitle: "top",
    back: "On the back: the same deep color with a few small points of light (stars, fireflies, distant windows) and open calm space.",
    letterings: ["painted-brush", "classic-serif", "arched", "hand-chunky"],
  },
  {
    id: "pattern",
    label: "Pattern & character",
    blurb: "A bold repeating pattern of story things around the hero.",
    plan:
      "A PATTERN cover: a bold, design-led repeating pattern made of the story's own objects (leaves, drums, bowls, socks, stars…) covers the background, and the character(s) stand out in the middle, clean and large.",
    composition:
      "Compose the front graphically: the background is a bold, decorative repeating pattern made of this story's own small objects and motifs, in two or three colors, like a printed wallpaper or fabric. The character(s) stand out large in front of it, cleanly separated from the pattern, with a clear calm band where the pattern thins or stops.",
    titleZone: "on the calm band where the pattern thins",
    overlayTitle: "bottom",
    back: "On the back: the same pattern alone, with one of its motifs doing something unexpected (turned, colored differently, being carried off).",
    letterings: ["bold-graphic", "cut-paper", "label-plate", "stacked-mixed"],
  },
  {
    id: "frame",
    label: "Storybook frame",
    blurb: "A decorative border woven from the story's things.",
    plan:
      "A FRAMED cover: a decorative border woven from the story's own things (vines, toys, kitchen things, shells, ribbons…) frames a central picture of the characters, like a treasured heirloom book.",
    composition:
      "Compose the front with a decorative border drawn from this story's own things — vines, flowers, toys, tools, shells, ribbons — winding around a central picture of the characters, like a treasured heirloom picture book. Keep the border inside the safe area and the central picture clear and well lit; the frame may be broken where a character or object overlaps it.",
    titleZone: "in a panel within the frame, above the central picture",
    overlayTitle: "top",
    back: "On the back: a smaller, simpler version of the same border around a calm open center.",
    letterings: ["classic-serif", "label-plate", "arched", "painted-brush"],
  },
  {
    id: "cutaway",
    label: "Cutaway",
    blurb: "Inside and outside at once — a house, burrow or tree.",
    plan:
      "A CUTAWAY cover: a cross-section of the story's main place — a house with its rooms, a burrow under the ground, a tree trunk, a boat, a shop — showing inside and outside at once, with the characters inside and small surprises in other rooms.",
    composition:
      "Compose the front as a cutaway cross-section of the story's main place — a house with its rooms, a burrow beneath the ground, a hollow tree, a boat — so we see inside and outside at once. The characters are in the most important room, with small story details in the others, and open sky or earth around the cut.",
    titleZone: "in the open sky or ground around the cutaway",
    overlayTitle: "top",
    back: "On the back: the outside of the same place at a calmer moment, or the next part of the cutaway, with open space.",
    letterings: ["classic-serif", "stacked-mixed", "label-plate", "hand-chunky"],
    minAge: 3,
  },
  {
    id: "mystery",
    label: "Something to discover",
    blurb: "The hero finds something we only half see.",
    plan:
      "A CURIOSITY cover: the character discovers something we only partly see — a tail around a corner, a glow from a box, an enormous footprint, a door left ajar, something under a blanket — so the cover asks a question the book answers.",
    composition:
      "Compose the front around a question: the character is turned toward something we only partly see — a tail disappearing round a corner, a glow from a box, a shape under a blanket, a door left ajar — their curiosity or surprise is clear, and the hidden thing is placed so the eye travels from the character to it.",
    titleZone: "in the open area away from the discovered thing",
    overlayTitle: "bottom",
    back: "On the back: one more clue to the mystery, small and partly hidden, in a calm open setting.",
    letterings: ["hand-chunky", "in-world", "painted-brush", "stacked-mixed"],
  },
  {
    id: "giant-thing",
    label: "A giant thing",
    blurb: "The story's key object, enormous, with the heroes beside it.",
    plan:
      "A SCALE cover: the story's key object or animal is shown ENORMOUS — a leaf as big as a boat, a drum like a house, a bowl like a pond — with the characters small beside it, on it or in it, playful and surprising.",
    composition:
      "Compose the front around surprising scale: the story's key object or creature is shown enormous, filling much of the cover, and the characters are small beside it, on it or inside it, interacting with it playfully. The rest of the background stays simple so the scale reads instantly.",
    titleZone: "above the giant object, or across its calm surface",
    overlayTitle: "top",
    back: "On the back: the same object at its normal size, small in a calm open space, as a quiet joke.",
    letterings: ["bold-graphic", "in-world", "hand-chunky", "arched"],
  },
];

const CONCEPT_BY_ID = new Map(COVER_CONCEPTS.map((c) => [c.id, c]));
const LETTERING_BY_ID = new Map(COVER_LETTERINGS.map((l) => [l.id, l]));

export function coverConceptById(id?: string | null): CoverConcept | undefined {
  return id ? CONCEPT_BY_ID.get(id) : undefined;
}

export function coverLetteringById(id?: string | null): CoverLettering | undefined {
  return id ? LETTERING_BY_ID.get(id) : undefined;
}

/** The design a book's covers were given. */
export interface CoverDesign {
  conceptId: string;
  letteringId: string;
}

/** The youngest age of an age band id ("0-2" → 0, "10-12" → 10); null when unknown. */
export function youngestAgeOf(ageRangeId?: string | null): number | null {
  const n = Number.parseInt((ageRangeId ?? "").trim(), 10);
  return Number.isFinite(n) ? n : null;
}

/** FNV-1a: a small stable hash, so the same seed always picks the same design. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface PickCoverDesignInput {
  /** Stable per book (its id), plus anything that should give another pick (a reroll count). */
  seed: string;
  ageRangeId?: string | null;
  /**
   * Designs the reader's recent books used, most recent first. Their concepts
   * are skipped while others remain, and their letterings where possible, so
   * no two books in a row share a cover idea.
   */
  recent?: readonly Partial<CoverDesign>[];
  /** A concept that must not come back (the one being replaced by "another idea"). */
  exclude?: string | null;
}

/**
 * Choose a concept and a lettering for a book. Deterministic for a seed, so
 * the planner and a retry agree; varied across seeds and across the reader's
 * own shelf.
 */
export function pickCoverDesign(input: PickCoverDesignInput): CoverDesign {
  const age = youngestAgeOf(input.ageRangeId);
  const recent = input.recent ?? [];
  const usedConcepts = new Set(recent.map((d) => d.conceptId).filter(Boolean));
  // The last two letterings are avoided; older ones may come back.
  const usedLetterings = new Set(recent.slice(0, 2).map((d) => d.letteringId).filter(Boolean));

  const fits = COVER_CONCEPTS.filter((c) => age === null || (c.minAge ?? 0) <= age);
  const notExcluded = fits.filter((c) => c.id !== input.exclude);
  const fresh = notExcluded.filter((c) => !usedConcepts.has(c.id));
  // Once every concept has been used, avoid at least the most recent ones.
  const pool = fresh.length
    ? fresh
    : notExcluded.filter((c) => !recent.slice(0, 3).some((d) => d.conceptId === c.id));
  const concepts = pool.length ? pool : notExcluded.length ? notExcluded : COVER_CONCEPTS;

  const h = hash(input.seed);
  const concept = concepts[h % concepts.length]!;
  const letterings = concept.letterings.filter((id) => !usedLetterings.has(id));
  const options = letterings.length ? letterings : concept.letterings;
  // A second hash so the lettering does not follow the concept's index.
  const letteringId = options[hash(`${input.seed}:lettering`) % options.length]!;
  return { conceptId: concept.id, letteringId };
}

/**
 * The guidance the screenplay gets for the covers it designs. Empty when the
 * book has no known concept (an old book keeps its own covers).
 */
export function coverConceptPlanText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  if (!concept) return "";
  return `${concept.plan} The title goes ${concept.titleZone}. ${concept.back}`;
}

/** What the front illustration is told about its composition. */
export function coverCompositionText(design?: Partial<CoverDesign> | null): string {
  return coverConceptById(design?.conceptId)?.composition ?? "";
}

/** Where an editable title sits on this design's front; the top for a book without one. */
export function coverOverlayTitleAt(design?: Partial<CoverDesign> | null): "top" | "bottom" {
  return coverConceptById(design?.conceptId)?.overlayTitle ?? "top";
}

/** What the back illustration (fresh or continued from the front) is told. */
export function coverBackText(design?: Partial<CoverDesign> | null): string {
  return coverConceptById(design?.conceptId)?.back ?? "";
}

/**
 * How the painted words are set: the lettering's style and where the concept
 * puts them. Empty when the book has no known design.
 */
export function coverLetteringText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  const lettering = coverLetteringById(design?.letteringId) ?? coverLetteringById(concept?.letterings[0]);
  if (!concept && !lettering) return "";
  return [
    lettering?.instruction,
    concept ? `Place the title ${concept.titleZone}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
