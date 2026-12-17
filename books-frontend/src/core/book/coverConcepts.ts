/**
 * Cover designs: how a book's cover is DESIGNED, not just what it shows.
 *
 * Left to itself, an image model draws every cover the same way: the cast in the
 * middle of a scene, a serif title in plum across the top. Shelves in a real
 * bookshop look nothing like that, because a designer first picks an idea for
 * the cover (a close-up, a tiny figure in a huge world, a vignette on a field of
 * color, a frame of story things…) and then letters the title to belong to it.
 *
 * A book's {@link CoverDesign} is five choices, made once and kept on its covers:
 *   - a {@link CoverConcept}: the idea of the front and what the back does;
 *   - one of the concept's `scenes`: a particular take on that idea, so the
 *     same idea comes out differently on another book;
 *   - one of the concept's `zones`: where the title sits;
 *   - a {@link CoverLettering}: how the words are set, when they are painted;
 *   - a {@link CoverColor}: the one color that leads the cover.
 *
 * {@link pickCoverDesign} chooses them from a seed (the book) while avoiding
 * what the reader's last books used. Everything here is a prompt fragment in
 * English and never names an art style: the book's look is chosen elsewhere.
 *
 * Pure and platform-free: the screenplay (backend), the cover render (both),
 * the guide and the cover studio (client) read the same catalogue.
 */

export interface CoverZone {
  /** Where the painted title sits, finishing "Place the title …". */
  text: string;
  /** Where an editable (not painted) title goes on the text layer. */
  overlay: "top" | "bottom";
}

export interface CoverConcept {
  id: string;
  /** Short name for the studio's picker and the guide. */
  label: string;
  /** One line for the studio's picker. */
  blurb: string;
  /** The front's composition: the idea, for the planner and the illustrator. */
  composition: string;
  /** Particular takes on the idea; a book gets one. */
  scenes: readonly string[];
  /** Where the title can sit in this idea; a book gets one. */
  zones: readonly CoverZone[];
  /** What the back cover does with the same idea. */
  back: string;
  /** Lettering that suits this idea, best first. */
  letterings: readonly string[];
  /** The youngest reader (years) this idea suits; omitted for every age. */
  minAge?: number;
}

export interface CoverLettering {
  id: string;
  label: string;
  /** How the words are set, for the illustrator. */
  instruction: string;
}

export interface CoverColor {
  id: string;
  label: string;
  /** The color, as the prompt names it. */
  words: string;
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
      "Set the title inside a drawn shape that belongs to the cover's world — a ribbon banner, an old label, a cloud, a leaf, a cartouche, a plaque — with the words neatly lettered inside it, so the shape and the lettering read as one emblem.",
  },
];

/** One pick in this many gets a lead color; the others take their colors from the story. */
export const LEAD_COLOR_ONE_IN = 3;

/** The one color that leads a cover, when its design has one; the book's own palette treatment stays. */
export const COVER_COLORS: readonly CoverColor[] = [
  { id: "teal", label: "Deep teal", words: "a deep teal" },
  { id: "mustard", label: "Mustard", words: "a warm mustard yellow" },
  { id: "coral", label: "Coral", words: "a lively coral red" },
  { id: "night", label: "Night blue", words: "an inky night blue" },
  { id: "leaf", label: "Leaf green", words: "a fresh leaf green" },
  { id: "terracotta", label: "Terracotta", words: "a sun-baked terracotta orange" },
  { id: "sky", label: "Sky blue", words: "a clear sky blue" },
  { id: "berry", label: "Berry", words: "a berry pink" },
  { id: "forest", label: "Forest", words: "a deep forest green" },
  { id: "sunshine", label: "Sunshine", words: "a sunny buttercup yellow" },
  { id: "lilac", label: "Lilac", words: "a soft lilac" },
  { id: "tomato", label: "Tomato red", words: "a bright tomato red" },
];

const top = (text: string): CoverZone => ({ text, overlay: "top" });
const bottom = (text: string): CoverZone => ({ text, overlay: "bottom" });

export const COVER_CONCEPTS: readonly CoverConcept[] = [
  {
    id: "close-up",
    label: "Close-up",
    blurb: "The hero, big and close, looking right at you.",
    composition:
      "A bold close-up: the main character is large, seen from the chest or waist up and cropped generously, with an expression that carries the book's feeling. The background is simple and quiet — a single rich color field or a soft hint of the setting — so the face is the whole cover.",
    scenes: [
      "the character looks straight out at the reader, as if about to share a secret",
      "the character looks sideways and up at something just outside the picture, with wonder",
      "the character holds the story's key object or companion up close to their cheek",
      "the character is half-hidden behind something from the story (a leaf, a blanket, a hat brim) with only the eyes and a smile showing",
    ],
    zones: [
      top("in the open area above the character's head"),
      top("beside the head, filling the open side of the cover"),
      bottom("across the bottom, overlapping the shoulders"),
    ],
    back: "On the back: the same simple background, with one small, quiet spot illustration — the character seen from behind walking off, or the story's key object on its own — leaving most of the back calm.",
    letterings: ["bold-graphic", "hand-chunky", "stacked-mixed", "painted-brush"],
  },
  {
    id: "big-world",
    label: "A big world",
    blurb: "Tiny heroes in a wide, wondrous place.",
    composition:
      "A wide, deep view of the story's most wondrous setting with the characters SMALL in it — about a fifth of the picture's height — so the place itself is the promise of the book. Plenty of open sky, ceiling or wall.",
    scenes: [
      "the characters stand on a rise at the edge, looking out over the whole place",
      "the characters walk along a winding path that leads the eye deep into the picture",
      "the characters are tucked into one cozy corner of a huge room or landscape, busy with their moment",
      "the place is seen at its most dramatic moment of the day, the characters small against it",
    ],
    zones: [
      top("large across the open sky, ceiling or wall"),
      top("arched over the scene's horizon"),
      bottom("across a calm foreground ground area"),
    ],
    back: "On the back: the same world continues — more of the landscape or room, with one small quiet detail (an animal, a path, a lit window) and a calm open area.",
    letterings: ["arched", "classic-serif", "painted-brush", "stacked-mixed"],
    minAge: 3,
  },
  {
    id: "vignette",
    label: "Vignette on color",
    blurb: "One loose drawing floating on a field of color.",
    composition:
      "A classic picture-book vignette: one self-contained illustration of the characters in a single telling moment, with soft, loose edges that fade into a large flat field of solid paper color. No full scene, no horizon running to the edges — the color field is the background, with generous empty ground around the drawing.",
    scenes: [
      "the vignette sits low, the characters mid-action, the color field open above them",
      "the vignette is small and centered, a quiet still moment, surrounded by lots of color",
      "the vignette runs diagonally, a few small story objects scattered loosely around it like confetti",
    ],
    zones: [top("in the open color field above the vignette"), bottom("in the open color field below the vignette")],
    back: "On the back: the same flat color field, with one smaller vignette of a secondary moment or the key object, and lots of open color.",
    letterings: ["hand-chunky", "cut-paper", "classic-serif", "bold-graphic"],
  },
  {
    id: "from-above",
    label: "From above",
    blurb: "A bird's-eye view, the scene laid out like a map.",
    composition:
      "Seen from high above, almost straight down: the setting spreads out like a pattern, and the characters are seen from above in it. Strong graphic shapes, no horizon.",
    scenes: [
      "the characters lie on their backs on the ground looking up at the reader, surrounded by their things",
      "the characters cross a patterned ground (garden beds, tiles, a quilt, rooftops) on their way somewhere",
      "the characters sit at a table or on a blanket seen from above, everything around them laid out neatly",
    ],
    zones: [
      top("over a calm, open part of the ground pattern at the top"),
      bottom("over a calm, open part of the ground pattern at the bottom"),
    ],
    back: "On the back: the same view from above continues across the ground, quieter, with one small surprising detail.",
    letterings: ["bold-graphic", "in-world", "cut-paper", "hand-chunky"],
    minAge: 3,
  },
  {
    id: "peek-through",
    label: "Peek-through",
    blurb: "We peek at the heroes through an opening.",
    composition:
      "A peek-through: a large foreground element from the story forms a shaped frame across the cover, close to the viewer, and through the opening we see the characters a little further away, absorbed in their moment. The frame is darker or more textured; the opening glows.",
    scenes: [
      "the opening is a window, seen from outside, its frame and sill in the foreground",
      "the opening is a gap in leaves, a hedge or tall grass pushed aside",
      "the opening is a door or gate left ajar, light spilling through",
      "the opening is a playful shape — a knot hole, a hole in a fence, a gap between curtains or a tent flap — matching something in the story",
    ],
    zones: [top("on the foreground frame above the opening"), bottom("on the foreground frame below the opening")],
    back: "On the back: the same foreground element seen as a calm surface (the wall, the hedge, the door) with the opening closed or empty, and one small clue left behind.",
    letterings: ["in-world", "painted-brush", "label-plate", "classic-serif"],
  },
  {
    id: "in-motion",
    label: "Full of motion",
    blurb: "A dynamic diagonal, caught mid-adventure.",
    composition:
      "On a strong diagonal: the characters caught mid-movement in the story's liveliest moment, seen from a low or tilted camera, with movement shown by things that trail and swirl (hair, scarves, leaves, water, sparks). Energy runs from one corner to the opposite one.",
    scenes: [
      "they run or race from the lower left toward the upper right",
      "they leap or fly through the air, feet off the ground",
      "they tumble or slide downhill, laughing, things flying around them",
    ],
    zones: [
      top("in the calm upper corner, following the diagonal"),
      bottom("in the calm lower corner, following the diagonal"),
    ],
    back: "On the back: the trail the movement left — footprints, a dropped thing, swirling leaves settling — in the same setting, calm and open.",
    letterings: ["bold-graphic", "hand-chunky", "stacked-mixed", "cut-paper"],
  },
  {
    id: "glow",
    label: "A pool of light",
    blurb: "Characters lit by a lamp, moon, fire or the low sun.",
    composition:
      "Built around one strong light source from the story that pools light on the characters, while the rest of the picture falls into deeper, richer color. High contrast between the glow and the shadow; the light draws the eye. Keep the story's own time of day: in a daytime story the light is the sun itself — low and golden, backlighting the characters — never turn day into night.",
    scenes: [
      "the light is held by a character (a lantern, a torch, a glowing object)",
      "the light falls through a window or doorway onto the characters",
      "the characters sit around the light source (a fire, a lamp, the low sun) facing each other",
    ],
    zones: [
      top("in the deeper, darker area above, lettered in a light color"),
      bottom("in the deeper area below, lettered in a light color"),
    ],
    back: "On the back: the same deep color with a few small points of light (stars, fireflies, distant windows, sun sparkles) and open calm space.",
    letterings: ["painted-brush", "classic-serif", "arched", "hand-chunky"],
  },
  {
    id: "pattern",
    label: "Pattern & character",
    blurb: "A bold repeating pattern of story things around the hero.",
    composition:
      "Graphic: the background is a bold, decorative repeating pattern made of this story's own small objects and motifs, in two or three colors, like printed wallpaper or fabric. The character(s) stand out large in front of it, cleanly separated from the pattern.",
    scenes: [
      "the characters stand in the middle, the pattern all around",
      "one character peeks out of a gap in the pattern, as if it were a curtain",
      "the pattern is made of one repeated object, and the character holds the one real one",
    ],
    zones: [top("on a calm band at the top where the pattern stops"), bottom("on a calm band at the bottom where the pattern stops")],
    back: "On the back: the same pattern alone, with one of its motifs doing something unexpected (turned, colored differently, being carried off).",
    letterings: ["bold-graphic", "cut-paper", "label-plate", "stacked-mixed"],
  },
  {
    id: "frame",
    label: "Storybook frame",
    blurb: "A decorative border woven from the story's things.",
    composition:
      "A decorative border drawn from this story's own things — vines, flowers, toys, tools, shells, ribbons — winding around a central picture of the characters, like a treasured heirloom picture book. The border stays inside the safe area; a character or object may break out over it.",
    scenes: [
      "a full rectangular border with small story creatures hiding in it",
      "an arched, window-like frame, the scene inside like a view through it",
      "a loose, growing border that thickens in the corners and almost disappears along the sides",
    ],
    zones: [
      top("in a panel within the frame, above the central picture"),
      bottom("in a panel within the frame, below the central picture"),
    ],
    back: "On the back: a smaller, simpler version of the same border around a calm open center.",
    letterings: ["classic-serif", "label-plate", "arched", "painted-brush"],
  },
  {
    id: "cutaway",
    label: "Cutaway",
    blurb: "Inside and outside at once — a house, burrow or tree.",
    composition:
      "A cutaway cross-section of the story's main place, so we see inside and outside at once. The characters are in the most important room, with small story details in the others, and open sky or earth around the cut.",
    scenes: [
      "a house or building with its front wall taken away, rooms stacked",
      "the ground cut through: life above, a burrow or roots below",
      "a vehicle, tree or boat cut open along its length",
    ],
    zones: [top("in the open sky above the cutaway"), bottom("in the open earth or ground below the cutaway")],
    back: "On the back: the outside of the same place at a calmer moment, or the next part of the cutaway, with open space.",
    letterings: ["classic-serif", "stacked-mixed", "label-plate", "hand-chunky"],
    minAge: 3,
  },
  {
    id: "mystery",
    label: "Something to discover",
    blurb: "The hero finds something we only half see.",
    composition:
      "A cover that asks a question: the character is turned toward something we only partly see, their curiosity or surprise clear, and the hidden thing placed so the eye travels from the character to it.",
    scenes: [
      "a tail, paw or shape disappearing around a corner",
      "a glow or a sound coming out of a box, a basket or a hole",
      "an enormous footprint or trail on the ground in front of them",
      "a shape under a blanket or behind a curtain",
    ],
    zones: [top("in the open area above, away from the hidden thing"), bottom("along the bottom, away from the hidden thing")],
    back: "On the back: one more clue to the mystery, small and partly hidden, in a calm open setting.",
    letterings: ["hand-chunky", "in-world", "painted-brush", "stacked-mixed"],
  },
  {
    id: "giant-thing",
    label: "A giant thing",
    blurb: "The story's key object, enormous, with the heroes beside it.",
    composition:
      "Surprising scale: the story's key object or creature is shown enormous, filling much of the cover, and the characters are small beside it, on it or inside it, interacting with it playfully. The background stays simple so the scale reads instantly.",
    scenes: [
      "the characters ride on or sit on top of the giant thing",
      "the characters peek out from inside or behind the giant thing",
      "the characters try to carry or push the giant thing together",
    ],
    zones: [top("above the giant object"), bottom("across the calm surface of the giant object, low on the cover")],
    back: "On the back: the same object at its normal size, small in a calm open space, as a quiet joke.",
    letterings: ["bold-graphic", "in-world", "hand-chunky", "arched"],
  },
  {
    id: "silhouette",
    label: "Against the sky",
    blurb: "Bold shapes against a huge, bright sky or shape.",
    composition:
      "The characters stand against one huge, bright shape — a rising sun, the moon, a lit window, a bright sky at the horizon — so their outlines read strongly, with soft rim light on their edges and their faces still friendly and recognizable. Large simple areas of color, very graphic.",
    scenes: [
      "on a hilltop against an enormous round sun or moon",
      "in front of a big lit window, seen from the darker room",
      "on a high place (a wall, a branch, a roof) against an open sky",
    ],
    zones: [top("across the bright sky above them"), bottom("in the darker ground area below them, in a light color")],
    back: "On the back: the same sky alone, the big shape lower or higher, with a few tiny birds, stars or clouds.",
    letterings: ["painted-brush", "classic-serif", "arched", "bold-graphic"],
  },
  {
    id: "reflection",
    label: "Reflection",
    blurb: "The scene doubled in water or glass — with a twist.",
    composition:
      "The cover is split by a reflecting surface — a puddle, a pond, a lake, a shop window — and the characters are shown with their reflection. The reflection shows something slightly different from reality: a wish, a hidden friend, or who they will become in the story.",
    scenes: [
      "a character bends over a puddle and the reflection shows a playful difference",
      "the characters sit at a pond's edge, the reflection holding a surprise",
      "a character looks into a window and their reflection mirrors the story's dream",
    ],
    zones: [top("in the upper, real half"), bottom("across the calm water surface")],
    back: "On the back: only the calm water or glass with a ripple and one small reflected detail.",
    letterings: ["classic-serif", "painted-brush", "arched", "hand-chunky"],
    minAge: 3,
  },
  {
    id: "above-below",
    label: "Above and below",
    blurb: "Split view: the world above, a secret world below.",
    composition:
      "A split view across a horizontal line — the waterline, the ground, the snow surface, a table top — showing two worlds at once: the characters above, and below a hidden world the story is about (fish, roots, burrows, toys under the bed, a secret).",
    scenes: [
      "the waterline: the characters in a boat or on a jetty, life under water below",
      "the ground line: the characters in a garden or field, tunnels and creatures beneath",
      "a table or bed edge: the characters above, a hidden world of small things underneath",
    ],
    zones: [top("in the open sky of the upper world"), bottom("in the open space of the lower world")],
    back: "On the back: the split continues, the lower world quieter, one creature looking up.",
    letterings: ["stacked-mixed", "hand-chunky", "classic-serif", "cut-paper"],
    minAge: 3,
  },
  {
    id: "face-to-face",
    label: "Face to face",
    blurb: "Two characters nose to nose — the friendship is the cover.",
    composition:
      "Two of the story's characters (or the hero and the story's key creature or object) face each other in profile across the cover, close up and filling the width, almost nose to nose. Their relationship is the cover. Plain or softly suggested background.",
    scenes: [
      "they look at each other with delight, very close",
      "one is shy and the other curious, leaning in",
      "they share something small between them (a flower, a crumb, a secret)",
    ],
    zones: [top("above the two faces"), bottom("below the two faces, in the space between them")],
    back: "On the back: the two seen from behind, walking away side by side, small.",
    letterings: ["hand-chunky", "bold-graphic", "painted-brush", "stacked-mixed"],
  },
  {
    id: "looking-out",
    label: "Looking ahead",
    blurb: "We stand behind the hero, looking at what awaits.",
    composition:
      "We see the main character from behind or over their shoulder, near the bottom of the cover, looking at what lies ahead — the place, the creature or the adventure of the story — which fills the rest of the picture and draws them in.",
    scenes: [
      "standing at a doorway, looking out into the world",
      "at the edge of a forest, field, sea or city, looking in",
      "looking up at something huge and wonderful above them",
    ],
    zones: [top("in the open area of the view ahead"), top("arched across the top of the view")],
    back: "On the back: the view the character was facing, now empty and calm, waiting.",
    letterings: ["classic-serif", "arched", "painted-brush", "label-plate"],
  },
  {
    id: "ground-level",
    label: "At ground level",
    blurb: "The camera on the ground: grass like trees, the hero close.",
    composition:
      "The camera sits right on the ground: grass blades, pebbles, flowers and small creatures in the foreground are huge, and the characters are on their tummies or crouched, eye to eye with the reader at ground level. Intimate, surprising, full of small detail.",
    scenes: [
      "the character lies on their tummy looking at a tiny creature right in front of us",
      "the character crouches and reaches toward the reader through the grass",
      "small things on the ground are lined up like a path leading to the character",
    ],
    zones: [top("in the open sky above the tall grass"), top("across the upper part, over a soft blurred background")],
    back: "On the back: the same ground-level world without the characters, one small creature passing by.",
    letterings: ["hand-chunky", "in-world", "painted-brush", "bold-graphic"],
  },
  {
    id: "panels",
    label: "Little windows",
    blurb: "A grid of small scenes, the hero in the biggest one.",
    composition:
      "The cover is divided into a few framed panels or little windows (like the windows of a house, an advent calendar or a comic page), each showing a glimpse of the story — a place, a creature, a key object — with the hero in the largest panel. Clean gutters between them; one panel may be left open for the title.",
    scenes: [
      "the panels are the windows of one house, each room a story moment",
      "a neat grid of four to six squares, like a picture puzzle",
      "panels of different sizes, the largest one showing the hero",
    ],
    zones: [top("in a wide panel or band across the top"), bottom("in a wide panel or band across the bottom")],
    back: "On the back: a few panels again, smaller, with one empty panel the story leaves for later.",
    letterings: ["label-plate", "stacked-mixed", "bold-graphic", "classic-serif"],
    minAge: 3,
  },
  {
    id: "map",
    label: "Story map",
    blurb: "An illustrated map of the story's world.",
    composition:
      "An illustrated map of the story's world, seen from above at a slight angle: the places of the story drawn as small charming vignettes, a dotted path winding between them, and the characters small at the start of the path.",
    scenes: [
      "the path winds from the bottom up to the story's goal at the top",
      "the map is drawn as if on paper, its corners curling, with small creatures on it",
      "the map is a whole little island or valley, surrounded by water or hills",
    ],
    zones: [top("on a banner or open area at the top of the map"), bottom("in a calm area at the bottom of the map")],
    back: "On the back: the far side of the map — a small compass rose and an empty corner.",
    letterings: ["label-plate", "classic-serif", "arched", "in-world"],
    minAge: 4,
  },
  {
    id: "topsy-turvy",
    label: "Topsy-turvy",
    blurb: "A playful upside-down or tilted world.",
    composition:
      "A playful, surprising orientation: the character hangs upside down, the world is tilted, or everything tumbles at an angle, so the cover feels funny and full of life. The character's face stays clear and joyful.",
    scenes: [
      "the character hangs upside down from a branch, bar or bed, grinning at the reader",
      "the whole scene tilts as if the book were turning, things sliding",
      "the character does a handstand or cartwheel, the world upside down around them",
    ],
    zones: [
      top("across the top, set straight and steady against the tilt"),
      bottom("across the bottom, set straight against the tilt"),
    ],
    back: "On the back: things right way up again, one leftover item still upside down.",
    letterings: ["bold-graphic", "hand-chunky", "stacked-mixed", "cut-paper"],
  },
  {
    id: "tower",
    label: "Tall tower",
    blurb: "Things stacked high, wobbling up the cover.",
    composition:
      "Things from the story stacked impossibly high up the cover — characters, animals, boxes, blocks, cushions, pancakes, books — a tall wobbly tower, with the hero on the very top or at the bottom holding everything up.",
    scenes: [
      "the hero balances happily on the very top",
      "the hero at the bottom holds up the whole wobbling stack",
      "the tower leans dramatically, something about to topple",
    ],
    zones: [top("beside the top of the tower"), bottom("beside the base of the tower")],
    back: "On the back: the tower has fallen over into a happy heap.",
    letterings: ["stacked-mixed", "bold-graphic", "hand-chunky", "cut-paper"],
  },
  {
    id: "circle",
    label: "In a circle",
    blurb: "The scene held in one big round shape.",
    composition:
      "The whole scene sits inside one big round shape from the story — the moon, the sun, a bubble, a round window, a wreath, a plate, a lily pad, a magnifying glass — on a plain color field around it. The circle is the picture; everything outside it is quiet.",
    scenes: [
      "the circle is large and centered, the characters inside it",
      "the circle sits low, the characters stepping out of it",
      "the circle is a lens or window that shows the story world while the outside stays plain",
    ],
    zones: [top("above the circle"), bottom("below the circle"), top("curved around the top of the circle")],
    back: "On the back: a much smaller circle with one detail inside.",
    letterings: ["arched", "classic-serif", "bold-graphic", "cut-paper"],
  },
  {
    id: "parade",
    label: "Parade",
    blurb: "Everyone marching across the cover in a line.",
    composition:
      "A procession: the characters and the story's creatures and things march across the cover in one line, left to right, each doing something funny or characteristic, like a parade.",
    scenes: [
      "they march along the bottom of the cover, the hero leading",
      "the line winds in an S-curve up through the cover",
      "they cross a bridge, a wall or a log in single file",
    ],
    zones: [top("above the parade"), bottom("below the parade")],
    back: "On the back: the end of the parade — the smallest member hurrying to catch up.",
    letterings: ["hand-chunky", "bold-graphic", "label-plate", "stacked-mixed"],
  },
  {
    id: "busy-world",
    label: "Busy world",
    blurb: "A lively scene full of things to find.",
    composition:
      "A lively, detailed scene crowded with the story's characters, creatures and objects, all doing small things, like a picture to search — with the hero clearly visible in the center of the action.",
    scenes: [
      "a bustling market, street, garden or kitchen with the hero in the middle",
      "a party or celebration, everyone busy",
      "a playground or park, every corner telling a tiny story",
    ],
    zones: [top("on a calm band at the top"), bottom("on a calm band at the bottom")],
    back: "On the back: the same scene a little later, quieter, a few small things to find again.",
    letterings: ["label-plate", "bold-graphic", "stacked-mixed", "cut-paper"],
    minAge: 3,
  },
  {
    id: "minimal",
    label: "Less is more",
    blurb: "Almost empty: one small hero, lots of space.",
    composition:
      "A quiet, elegant, nearly empty cover: one small character and perhaps one object on a vast plain field of color, snow, sky or sea. Very little detail, lots of space, the tiny figure telling the whole story.",
    scenes: [
      "the character sits alone with the key object, looking at it",
      "the character walks across the vast space, leaving a faint trail",
      "the character and one companion are tiny together in the space",
    ],
    zones: [top("large in the open space above"), bottom("in the open space below")],
    back: "On the back: the same plain field, with only a tiny trace (a footprint, a feather) left behind.",
    letterings: ["classic-serif", "hand-chunky", "painted-brush", "bold-graphic"],
  },
  {
    id: "cuddle",
    label: "Close together",
    blurb: "A warm, cozy moment of closeness.",
    composition:
      "A warm, intimate moment of closeness: the characters hug, snuggle or lean on each other, seen close, with a soft cozy setting just suggested around them. Gentle and full of love.",
    scenes: [
      "a big hug, one character lifted off the ground",
      "snuggled together under a blanket, or in a big chair",
      "leaning against each other, looking at the same thing",
    ],
    zones: [top("in the soft open area above them"), bottom("across the bottom, over the soft setting")],
    back: "On the back: the place where they were, empty and cozy — a blanket, a chair, a warm light.",
    letterings: ["painted-brush", "classic-serif", "hand-chunky", "arched"],
  },
  {
    id: "daydream",
    label: "Daydream",
    blurb: "The hero small below, a huge dream above.",
    composition:
      "The hero is small near the bottom — sleeping, reading, thinking or gazing — and above them a huge dream, thought or wish fills the rest of the cover: what they imagine or long for in the story, flowing out of them in a soft cloud or swirl.",
    scenes: [
      "the hero sleeps in bed, the dream rising like a cloud above",
      "the hero lies in the grass or sits by a window, the daydream swirling up",
      "the hero holds the story's key object and the dream grows out of it",
    ],
    zones: [top("woven into the top of the dream"), bottom("in the calm area beside the hero, low on the cover")],
    back: "On the back: the dream fading into a few soft shapes, the hero's object resting.",
    letterings: ["arched", "painted-brush", "classic-serif", "hand-chunky"],
  },
  {
    id: "in-the-air",
    label: "Things in the air",
    blurb: "Leaves, snow, petals or bubbles swirling across.",
    composition:
      "Something fills the air and sweeps across the cover — the story's own weather or a seasonal element: falling leaves, snowflakes, petals, raindrops, bubbles, kites, paper planes, birds — and the characters play in it, reach for it or brace against it.",
    scenes: [
      "the characters reach up and try to catch what falls",
      "a gust sweeps everything diagonally, the characters leaning into the wind",
      "the characters spin around in it with arms wide open",
    ],
    zones: [top("among the swirling things at the top"), bottom("on calm ground at the bottom")],
    back: "On the back: the last few pieces drifting down onto a calm ground.",
    letterings: ["hand-chunky", "arched", "cut-paper", "painted-brush"],
  },
  {
    id: "big-shadow",
    label: "Big shadow",
    blurb: "The hero's shadow shows who they dream of being.",
    composition:
      "The hero stands in front of a wall, a curtain or the ground lit by a strong light, and their shadow is something else — bigger, braver, wilder: who they dream of being or what they fear in the story. The shadow and the small hero together tell the story.",
    scenes: [
      "a small hero with a shadow of a huge brave animal",
      "a child's shadow on the wall shows a hero, a knight, an astronaut or what the story is about",
      "the shadow of a toy or companion becomes the story's creature",
    ],
    zones: [top("above the shadow on the wall"), bottom("on the floor area at the bottom")],
    back: "On the back: the wall with just the light and the shadow's ordinary shape again.",
    letterings: ["bold-graphic", "painted-brush", "stacked-mixed", "classic-serif"],
    minAge: 3,
  },
];

const CONCEPT_BY_ID = new Map(COVER_CONCEPTS.map((c) => [c.id, c]));
const LETTERING_BY_ID = new Map(COVER_LETTERINGS.map((l) => [l.id, l]));
const COLOR_BY_ID = new Map(COVER_COLORS.map((c) => [c.id, c]));

export function coverConceptById(id?: string | null): CoverConcept | undefined {
  return id ? CONCEPT_BY_ID.get(id) : undefined;
}

export function coverLetteringById(id?: string | null): CoverLettering | undefined {
  return id ? LETTERING_BY_ID.get(id) : undefined;
}

export function coverColorById(id?: string | null): CoverColor | undefined {
  return id ? COLOR_BY_ID.get(id) : undefined;
}

/** The design a book's covers were given. */
export interface CoverDesign {
  conceptId: string;
  letteringId: string;
  /** Index into the concept's `scenes`. */
  scene?: number;
  /** Index into the concept's `zones`. */
  zone?: number;
  /**
   * A {@link COVER_COLORS} id: this cover is led by one color. Unset (most
   * covers) means the colors come from the story.
   */
  colorId?: string;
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

/** One of `options` for `seed:salt`, preferring those `avoid` does not reject. */
function choose<T>(options: readonly T[], seed: string, salt: string, avoid: (option: T) => boolean = () => false): T {
  const fresh = options.filter((o) => !avoid(o));
  const pool = fresh.length ? fresh : options;
  return pool[hash(`${seed}:${salt}`) % pool.length]!;
}

export interface PickCoverDesignInput {
  /** Stable per book (its id), plus anything that should give another pick (a reroll). */
  seed: string;
  ageRangeId?: string | null;
  /**
   * Designs the reader's recent books used, most recent first. Their ideas are
   * skipped while others remain; the last books' letterings and colors are
   * avoided; an idea that comes back gets another take and title place.
   */
  recent?: readonly Partial<CoverDesign>[];
  /** An idea that must not come back (the one being replaced). */
  exclude?: string | null;
  /** Keep this idea and vary only within it (another take on the same idea). */
  conceptId?: string | null;
  /** Keep this lettering. */
  letteringId?: string | null;
}

/**
 * Choose a design for a book. Deterministic for a seed, so the planner and a
 * retry agree; varied across seeds and across the reader's own shelf.
 */
export function pickCoverDesign(input: PickCoverDesignInput): CoverDesign {
  const age = youngestAgeOf(input.ageRangeId);
  const recent = input.recent ?? [];
  const seed = input.seed;

  let concept = coverConceptById(input.conceptId);
  if (!concept) {
    const used = new Set(recent.map((d) => d.conceptId).filter(Boolean));
    const fits = COVER_CONCEPTS.filter((c) => age === null || (c.minAge ?? 0) <= age);
    const allowed = fits.filter((c) => c.id !== input.exclude);
    const fresh = allowed.filter((c) => !used.has(c.id));
    // Once every idea has been used, avoid at least the last five books' ideas.
    const pool = fresh.length ? fresh : allowed.filter((c) => !recent.slice(0, 5).some((d) => d.conceptId === c.id));
    concept = choose(pool.length ? pool : allowed.length ? allowed : COVER_CONCEPTS, seed, "concept");
  }
  const same = recent.filter((d) => d.conceptId === concept.id);
  const indexes = (n: number) => Array.from({ length: n }, (_, i) => i);
  const scene = choose(indexes(concept.scenes.length), seed, "scene", (i) => same.some((d) => d.scene === i));
  const zone = choose(indexes(concept.zones.length), seed, "zone", (i) => same[0]?.zone === i);
  const letteringId =
    coverLetteringById(input.letteringId)?.id ??
    choose(concept.letterings, seed, "lettering", (id) =>
      [...same.slice(0, 1), ...recent.slice(0, 2)].some((d) => d.letteringId === id),
    );
  // A lead color is one of the variations, not a rule: most covers take their
  // colors from the story, and the one that gets a lead color is led by it.
  // Never two books in a row.
  const leads = hash(`${seed}:leads`) % LEAD_COLOR_ONE_IN === 0 && !recent[0]?.colorId;
  const colorId = leads
    ? choose(
        COVER_COLORS.map((c) => c.id),
        seed,
        "color",
        (id) => [...same.slice(0, 1), ...recent.slice(0, 6)].some((d) => d.colorId === id),
      )
    : undefined;
  return { conceptId: concept.id, letteringId, scene, zone, ...(colorId ? { colorId } : {}) };
}

/** Whether two designs are the same choice. */
export function sameCoverDesign(a?: Partial<CoverDesign> | null, b?: Partial<CoverDesign> | null): boolean {
  return (
    (a?.conceptId ?? "") === (b?.conceptId ?? "") &&
    (a?.letteringId ?? "") === (b?.letteringId ?? "") &&
    (a?.scene ?? 0) === (b?.scene ?? 0) &&
    (a?.zone ?? 0) === (b?.zone ?? 0) &&
    (a?.colorId ?? "") === (b?.colorId ?? "")
  );
}

function sceneOf(concept: CoverConcept, design: Partial<CoverDesign>): string {
  return concept.scenes[(design.scene ?? 0) % concept.scenes.length] ?? "";
}

function zoneOf(concept: CoverConcept, design: Partial<CoverDesign>): CoverZone {
  return concept.zones[(design.zone ?? 0) % concept.zones.length]!;
}

function colorLine(design: Partial<CoverDesign>): string {
  const color = coverColorById(design.colorId);
  return color
    ? `Let one color lead the whole cover: ${color.words}, in a large area (the sky, a wall, the ground, the color field, a garment or the lettering) wherever the scene allows, within the book's own palette treatment.`
    : "";
}

/**
 * The guidance the screenplay gets for the covers it designs. Empty when the
 * book has no known design (an old book keeps its own covers).
 */
export function coverConceptPlanText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  if (!concept || !design) return "";
  return [
    `${concept.label.toUpperCase()}: ${concept.composition}`,
    `This book's take on it: ${sceneOf(concept, design)}.`,
    `The title goes ${zoneOf(concept, design).text}.`,
    colorLine(design),
    concept.back,
  ]
    .filter(Boolean)
    .join(" ");
}

/** What the front illustration is told about its composition. */
export function coverCompositionText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  if (!concept || !design) return "";
  return [`${concept.composition} This cover's take on it: ${sceneOf(concept, design)}.`, colorLine(design)]
    .filter(Boolean)
    .join(" ");
}

/** Where an editable title sits on this design's front; the top for a book without one. */
export function coverOverlayTitleAt(design?: Partial<CoverDesign> | null): "top" | "bottom" {
  const concept = coverConceptById(design?.conceptId);
  return concept && design ? zoneOf(concept, design).overlay : "top";
}

/** What the back illustration (fresh or continued from the front) is told. */
export function coverBackText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  if (!concept || !design) return "";
  return [concept.back, colorLine(design)].filter(Boolean).join(" ");
}

/**
 * How the painted words are set: the lettering's style and where the design
 * puts them. Empty when the book has no known design.
 */
export function coverLetteringText(design?: Partial<CoverDesign> | null): string {
  const concept = coverConceptById(design?.conceptId);
  const lettering = coverLetteringById(design?.letteringId) ?? coverLetteringById(concept?.letterings[0]);
  if (!concept && !lettering) return "";
  return [lettering?.instruction, concept && design ? `Place the title ${zoneOf(concept, design).text}.` : ""]
    .filter(Boolean)
    .join(" ");
}

/** A design kept on a stored cover or user record, when it is one this catalogue knows. */
export function validCoverDesign(raw: unknown): CoverDesign | null {
  const d = raw as Partial<CoverDesign> | null;
  if (!d || !coverConceptById(d.conceptId) || !coverLetteringById(d.letteringId)) return null;
  const int = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : undefined);
  const scene = int(d.scene);
  const zone = int(d.zone);
  return {
    conceptId: d.conceptId!,
    letteringId: d.letteringId!,
    ...(scene !== undefined ? { scene } : {}),
    ...(zone !== undefined ? { zone } : {}),
    ...(coverColorById(d.colorId) ? { colorId: d.colorId } : {}),
  };
}
