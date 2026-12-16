/**
 * The AUDIENCE catalog: who a book is written for, and every editorial rule
 * that follows from that.
 *
 * This replaces four separate places that were each keyed by a hardcoded age
 * band id (`AGE_RANGES`, `ageWriting.bands`, the rule half of `storyCraft`, and
 * the wizard's caption map). One profile per band now owns the whole editorial
 * contract, and every LLM call reads its overlay from the same resolved object.
 *
 * Split of ownership, deliberately the same as `prompts/registry.ts`:
 *   - CODE owns the STRUCTURE: which dimensions exist, which guardrail sections
 *     exist, and — crucially — which pipeline CHANNEL each one is compiled
 *     into. A section can never leak into a prompt it wasn't written for.
 *   - ADMINS own the CONTENT: the bands themselves, their month bounds, the
 *     prose of every section, the level of every dimension, and the numbers.
 *
 * Adding a band is a dashboard action, not a code change. Adding a *kind* of
 * guidance is a one-line addition here, and it appears in the dashboard, the
 * compiler and the affected prompts at once.
 */
import type { ReadingModeId } from "./readingModes";

// ---------------------------------------------------------------------------
// Channels — where a piece of guidance is allowed to end up
// ---------------------------------------------------------------------------

/**
 * The consumers of audience guidance. Each maps to one compiled string on
 * {@link import("../prompts/audience").AudienceOverlays}.
 *
 * `story` covers drafting, translation, revision and the age-fit read — every
 * call that produces or judges the manuscript. `screenplay` is pagination and
 * illustration briefs. `illustration` and `characterArt` are image models,
 * which need the visual consequences and nothing about prose.
 */
export const OVERLAY_CHANNELS = [
  "human",
  "story",
  "screenplay",
  "illustration",
  "characterArt",
  "evaluation",
] as const;

export type OverlayChannel = (typeof OVERLAY_CHANNELS)[number];

export const CHANNEL_LABELS: Record<OverlayChannel, string> = {
  human: "Shown to the customer",
  story: "Story writing",
  screenplay: "Page plan",
  illustration: "Page pictures",
  characterArt: "Character sheets",
  evaluation: "Reading-level check",
};

// ---------------------------------------------------------------------------
// Editorial dimensions — the rubric
// ---------------------------------------------------------------------------

/**
 * One measurable axis of "how a book for this age reads".
 *
 * `levels` is dimension-specific vocabulary rather than a shared 1–5 scale,
 * because "Very high repetition" and "Very high plot complexity" describe
 * different things and an admin comparing two bands should read words, not
 * numbers. The index into `levels` is what's stored.
 */
export interface EditorialDimensionDef {
  id: string;
  label: string;
  /** One line under the label in the dashboard. */
  hint: string;
  /** Ascending: index 0 is the least of this quality. */
  levels: string[];
  /** Which compiled overlays this dimension's guidance may appear in. */
  channels: OverlayChannel[];
}

const dim = (
  id: string,
  label: string,
  hint: string,
  levels: string[],
  channels: OverlayChannel[],
): EditorialDimensionDef => ({ id, label, hint, levels, channels });

/**
 * The rubric every band is described with. Order is the order they appear in
 * the dashboard and in every compiled overlay.
 */
export const EDITORIAL_DIMENSIONS: EditorialDimensionDef[] = [
  dim(
    "textDensity",
    "Text density",
    "How much text a page carries. The page-level numbers live in Page pacing.",
    ["Minimal", "Very low", "Low", "Low–medium", "Medium", "Medium–high", "High"],
    ["story", "screenplay", "evaluation"],
  ),
  dim(
    "sentenceComplexity",
    "Sentence complexity",
    "Sentence length and grammar, not vocabulary difficulty.",
    ["Tiny", "Simple", "Moderate", "Varied", "Varied and complex"],
    ["story", "evaluation"],
  ),
  dim(
    "illustrationDependency",
    "Illustration dependency",
    "How much of the story the picture carries instead of the words.",
    ["Low", "Low–medium", "Medium", "High", "Very high"],
    ["screenplay", "illustration", "evaluation"],
  ),
  dim(
    "repetition",
    "Repetition",
    "Repeated phrases and structures the child can learn and join in with.",
    ["Optional", "Low", "Medium", "High", "Very high"],
    ["story", "screenplay", "evaluation"],
  ),
  dim(
    "plotComplexity",
    "Plot complexity",
    "Whether the book needs a plot at all, and how much of one.",
    ["None", "Tiny", "Simple", "Full but simple", "Moderate", "Complex"],
    ["story", "evaluation"],
  ),
  dim(
    "castSize",
    "Characters",
    "How many characters the reader can hold in mind at once.",
    ["1–2", "1–3", "1–4", "A small cast", "Several", "Flexible"],
    ["story", "screenplay", "illustration", "evaluation"],
  ),
  dim(
    "dialogue",
    "Dialogue",
    "How much of the story is carried by people talking.",
    ["Rare", "Minimal", "Simple", "Common", "Rich"],
    ["story", "evaluation"],
  ),
  dim(
    "conflict",
    "Conflict",
    "How much can go wrong, and for how long.",
    ["Almost none", "Tiny", "Mild", "Moderate", "Significant"],
    ["story", "screenplay", "illustration", "evaluation"],
  ),
  dim(
    "emotionalComplexity",
    "Emotional complexity",
    "How layered the feelings are allowed to be.",
    ["Basic", "Simple", "Moderate", "Nuanced"],
    ["story", "illustration", "evaluation"],
  ),
  dim(
    "readerInference",
    "Reader inference",
    "How much the reader has to work out that the text never says.",
    ["None", "Very low", "Low", "Medium", "Medium–high", "High"],
    ["story", "evaluation"],
  ),
  dim(
    "figurativeLanguage",
    "Figurative language",
    "Metaphor, simile and idiom that need interpreting.",
    ["None", "Rare", "Light", "Some", "Freely"],
    ["story", "evaluation"],
  ),
  dim(
    "subplots",
    "Subplots",
    "Whether a second thread can run alongside the main one.",
    ["None", "Usually none", "Light", "Yes"],
    ["story", "evaluation"],
  ),
  dim(
    "interaction",
    "Interaction",
    "Pointing, naming, counting, answering — inviting the child in.",
    ["Rare", "Low", "Medium", "Medium–high", "High", "Very high"],
    ["story", "screenplay", "evaluation"],
  ),
  dim(
    "sensoryLanguage",
    "Sensory language",
    "Sound, touch, movement and other body-level description.",
    ["As appropriate", "Medium", "High"],
    // Prose only: "Sensory language: High" tells an image model nothing.
    ["story", "evaluation"],
  ),
];

export const DIMENSION_IDS = EDITORIAL_DIMENSIONS.map((d) => d.id);

export function dimensionDef(id: string): EditorialDimensionDef | undefined {
  return EDITORIAL_DIMENSIONS.find((d) => d.id === id);
}

/** The stored value for one dimension on one band. */
export interface AudienceDimension {
  /** Index into the definition's `levels`. Clamped on resolve. */
  level: number;
  /** What the model is told. Empty means "level only, no prose". */
  guidance: string;
}

// ---------------------------------------------------------------------------
// Guardrail sections — the editorial prose
// ---------------------------------------------------------------------------

/**
 * A named block of editorial direction. Sections are how a real picture-book
 * brief is organised, and keeping them separate (rather than as one long
 * textarea) is what lets the compiler send page-turn rules to the screenplay
 * and visual rules to the image model without sending either the whole essay.
 */
export interface GuardrailSectionDef {
  id: string;
  label: string;
  hint: string;
  channels: OverlayChannel[];
  /** Heading emitted above the text in the compiled overlay. */
  heading: string;
}

const sec = (
  id: string,
  label: string,
  hint: string,
  heading: string,
  channels: OverlayChannel[],
): GuardrailSectionDef => ({ id, label, hint, heading, channels });

export const GUARDRAIL_SECTIONS: GuardrailSectionDef[] = [
  sec(
    "language",
    "Language",
    "Vocabulary, sentence shape, and what to prefer over what.",
    "LANGUAGE",
    ["story", "evaluation"],
  ),
  sec(
    "readAloud",
    "Read-aloud quality",
    "Writing for the adult's voice, not just the child's comprehension.",
    "READ-ALOUD QUALITY",
    ["story", "evaluation"],
  ),
  sec(
    "wordCraft",
    "Word craft",
    "Where richness comes from at this age: sound, precision and specificity, never harder syntax.",
    "WORD CRAFT (RICH, NOT HARD)",
    ["story", "evaluation"],
  ),
  sec(
    "repetition",
    "Repetition and predictability",
    "How patterns are established and varied.",
    "REPETITION & PREDICTABILITY",
    ["story", "screenplay", "evaluation"],
  ),
  sec(
    "pageStructure",
    "Page structure",
    "One page's job, and the reason to turn it. Goes to the page plan only.",
    "PAGE STRUCTURE",
    ["screenplay", "evaluation"],
  ),
  sec(
    "storyStructure",
    "Story structure",
    "What shape the whole book takes — plot, cycle, journey or routine.",
    "STORY STRUCTURE",
    ["story", "evaluation"],
  ),
  sec(
    "interaction",
    "Interaction",
    "How the child is invited to take part.",
    "INTERACTION",
    ["story", "screenplay", "evaluation"],
  ),
  sec(
    "visualStorytelling",
    "Visual storytelling",
    "How text and picture divide the work. Reaches the page plan and the image model.",
    "VISUAL STORYTELLING",
    ["screenplay", "illustration", "evaluation"],
  ),
  sec(
    "recognition",
    "Recognition and learning",
    "The concepts this age enjoys spotting and naming.",
    "RECOGNITION & LEARNING",
    // Story only: an image model told "preschool, friendship, family routines"
    // learns nothing about how to draw the page.
    ["story"],
  ),
  sec(
    "sensory",
    "Sensory language",
    "Sounds, textures and physical experience.",
    "SENSORY LANGUAGE",
    ["story"],
  ),
  sec(
    "emotion",
    "Emotion and conflict",
    "The emotional range, and how fast trouble has to resolve.",
    "EMOTION & CONFLICT",
    ["story", "screenplay", "illustration", "evaluation"],
  ),
  sec(
    "humor",
    "Humour",
    "What is actually funny at this age.",
    "HUMOUR",
    ["story", "screenplay", "illustration"],
  ),
  sec(
    "pictureCraft",
    "Picture craft",
    "How the pictures for this age are made: subject size, detail, camera, variety and acting. Reaches the page plan and the image model.",
    "PICTURES FOR THIS AGE",
    ["screenplay", "illustration"],
  ),
  sec(
    "characterArt",
    "Character design",
    "How the cast should be drawn for this age. Character sheets only.",
    "CHARACTER DESIGN FOR THIS AGE",
    ["characterArt"],
  ),
  sec(
    "calibration",
    "Age calibration",
    "What separates this band from its neighbours. The main thing to override on an inherited band.",
    "AGE CALIBRATION",
    ["story", "screenplay", "evaluation"],
  ),
  sec(
    "qualityTest",
    "Quality test",
    "The questions to ask of every page before finalising it.",
    "QUALITY TEST",
    ["story", "screenplay", "evaluation"],
  ),
];

export const SECTION_IDS = GUARDRAIL_SECTIONS.map((s) => s.id);

export function sectionDef(id: string): GuardrailSectionDef | undefined {
  return GUARDRAIL_SECTIONS.find((s) => s.id === id);
}

// ---------------------------------------------------------------------------
// The profile
// ---------------------------------------------------------------------------

/** Hard structural bounds for the whole manuscript. */
export interface AudienceStructure {
  minWords: number;
  maxWords: number;
  /** Words a draft aims for. Absent or 0: 60% of the way from min to max. */
  targetWords?: number;
  /** Rough number of story beats (or repetition cycles) to move through. */
  beats: number;
  /** Longest sentence in words; 0 disables both the instruction and the check. */
  maxSentenceWords: number;
  /**
   * Whether a conventional beginning/middle/end is required. False lets a band
   * be a naming book, a counting book or a routine — the shipped story-draft
   * prompt demands a plot, and for a twelve-month-old that is the wrong book.
   */
  plotRequired: boolean;
}

/**
 * Page-level pacing. Applied when the manuscript is split into pages, which is
 * the only point where "one short sentence per page" can be enforced at all.
 */
export interface AudienceDensity {
  /** What a typical page should carry. */
  targetWordsPerPage: number;
  /** The ceiling a page may not exceed. 0 disables the check. */
  maxWordsPerPage: number;
  targetSentencesPerPage: number;
  /** How many characters may share one illustration and stay readable. */
  maxFocalCharactersPerScene: number;
  /** Rough page budget for the book, so pacing has somewhere to land. */
  minPages: number;
  maxPages: number;
}

export interface AudienceProtagonist {
  minAge: number;
  maxAge: number;
  /** `{{min}}` / `{{max}}` are substituted. */
  guidance: string;
}

export interface AudienceSafety {
  avoid: string[];
  note: string;
}

/** Guidance that varies by how the book is read. */
export interface ModeGuidance {
  /** Shown in the setup wizard. */
  humanGuidance: string;
  /** Appended to the story overlay for this mode. */
  storyGuidance: string;
}

/** The default key in `modes` for bands with no reading-mode split. */
export const DEFAULT_MODE_KEY = "default";
export type ModeKey = typeof DEFAULT_MODE_KEY | ReadingModeId;

export interface AudienceProfile {
  id: string;
  /** Shown everywhere a band is named. */
  label: string;
  /** Two words of publishing context under the label in the age picker. */
  caption: string;
  /** One line in the age picker. */
  description: string;
  /** Inclusive lower bound in months. Months, so 0–12 and 13–24 are expressible. */
  minMonths: number;
  /** Inclusive upper bound in months. */
  maxMonths: number;
  order: number;
  /** Off means: keeps working for books that already use it, hidden from the picker. */
  enabled: boolean;
  /** Other ids that resolve here — how a band is renamed without breaking books. */
  aliases: string[];
  /** Inherit every unset section and dimension from this profile. */
  extendsId?: string;
  /** Empty means this band has no reading-mode question. */
  readingModes: ReadingModeId[];
  modes: Partial<Record<ModeKey, ModeGuidance>>;
  sections: Record<string, string>;
  dimensions: Record<string, AudienceDimension>;
  structure: AudienceStructure;
  density: AudienceDensity;
  protagonist: AudienceProtagonist;
  /**
   * Age in YEARS for a character the story never dates. Explicit rather than
   * derived from the band's midpoint: a 0–12 month band's midpoint is six
   * months, and "six" as a character age would put an infant's height on every
   * unnamed grown-up.
   */
  defaultCharacterAgeYears: number;
  safety: AudienceSafety;
  /** Which dimensions the reading-level check actually scores. */
  evaluatedDimensionIds: string[];
}

// ---------------------------------------------------------------------------
// Shared building blocks for the shipped defaults
// ---------------------------------------------------------------------------

const UNIVERSAL_AVOID = [
  "graphic violence, gore, brutality, or severe injury",
  "sexual content of any kind",
  "slurs, bullying framed approvingly, or cruelty played for laughs",
  "unresolved fear at the end of the story",
];

/**
 * The floor no admin can edit away. `safety.avoid` on a profile ADDS to this;
 * a dashboard field that can delete "sexual content of any kind" from a
 * children's-book prompt should not exist.
 */
export const MANDATORY_AVOID: readonly string[] = Object.freeze([...UNIVERSAL_AVOID]);

const d = (level: number, guidance: string): AudienceDimension => ({ level, guidance });

// ---------------------------------------------------------------------------
// Shipped profiles
// ---------------------------------------------------------------------------

/**
 * The bands the app ships with.
 *
 * The eight offered bands follow the research-backed calibration in
 * `docs/childbook_studio_age_band_calibration.md`. Its central correction is
 * that AGE constrains cognitive, narrative and emotional complexity, while
 * READING MODE constrains decoding demand — so a two-year-old read-aloud may
 * carry far more language than "toddler book" word limits suggest, and an
 * eight-year-old reading with help gets easier prose rather than a younger
 * story. That is why `2y` allows up to 750 words and why the bands from four
 * upwards all offer all three reading modes.
 *
 * The range is the freedom; `targetWords` is what a strong book of that age
 * usually runs to (board books under 100 words, picture books for two- to
 * five-year-olds about 250–550, as published picture books run today), and the
 * longest sentence follows the same norms. The reading mode and the parent's
 * "shorter" / "longer" move the target inside the range
 * (`core/story/storyLength.ts`).
 *
 * The four original ids (`0-2`, `3-5`, `6-8`, `9-12`) and the two month-level
 * bands remain here, hidden. Every book already stamped with one keeps
 * resolving exactly the contract it was written under; they are simply no
 * longer offered. Nothing is aliased onto a new band, because the old ranges
 * split — `0-2` alone covers what is now three separate editorial contracts.
 */
export const DEFAULT_AUDIENCE_PROFILES: AudienceProfile[] = [
  {
    id: "0-11m",
    label: "0–11 months",
    caption: "Baby books",
    description:
      "The book is an interaction object: voice, faces, rhythm and naming matter more than plot.",
    minMonths: 0,
    maxMonths: 11,
    order: 10,
    enabled: true,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance:
          "Sounds, faces and naming — rhythm, touch and shared attention rather than a story.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "Use names, sounds, single concrete words and very short phrases. Prioritise words that can be seen, touched, heard or acted out: mama, dog, moon, cup, toes, splash, up.\n" +
        "Do not require pronoun tracking, abstraction, tense changes or syntactic memory. Nothing on a page should depend on remembering a word from an earlier page.",
      readAloud:
        "Optimise for the adult's voice before prose sophistication: elongated sounds, rhythm, alliteration, rhyme fragments, pauses and musical repetition. The adult's performance is part of the book, so give them something pleasurable to say.",
      wordCraft:
        "Rich, not hard: delight lives in sound, not vocabulary. Choose words that feel good in an adult's mouth: soft and round for calm (hush, snug, moon), bouncy and percussive for play (pop, bump, splish). One exact naming word per thing (nose, toes, duck), never a synonym for variety. No figurative language and no stacked adjectives; repeat the best word rather than reach for a second one.",
      repetition:
        "Make predictable repetition the primary structural mechanism. Prefer an identical frame with one obvious changing element — the animal, the sound, the body part, the colour.",
      pageStructure:
        "Give each page one dominant perceptual target: a face, an object, a movement, a contrast or a sound. Never carry two events on one page.",
      storyStructure:
        "Plot is unnecessary. Naming sequences, greetings, body parts, sensory cycles, animals, routines, opposites and hello/goodbye structures are complete books at this age.\n" +
        "If something does happen, it must be a single physical cause and effect visible in the picture.",
      interaction:
        "Invite the adult to point, touch, bounce, mimic, vocalise or follow the baby's attention. Never require a correct verbal answer from the infant, and never ask a question the baby is expected to answer.",
      visualStorytelling:
        "Pictures carry almost all the meaning. Use one dominant subject, clear figure-ground separation, a readable face or body pose, and very little irrelevant clutter.",
      recognition:
        "Faces, bodies, caregivers, animals, food, bath, sleep, clothing, toys and ordinary household objects.",
      sensory:
        "Make sound, touch and movement central. Onomatopoeia and physical words do more work here than description.",
      emotion:
        "Warmth, security, curiosity, delight, calm and tiny surprise. Recovery from any uncertainty must be immediate — within the same page, not the same chapter.",
      humor:
        "Peekaboo, silly expressions, funny sounds and visually obvious incongruity. Nothing that depends on knowing what is normal.",
      pictureCraft:
        "One big, simple subject per picture, large and centred, on a plain or very simple background. Bold shapes, strong contrast and clean outlines; faces seen from the front with big, clear eyes. Nothing small to search for and no busy background. Variety comes from a new subject, a new colour or a new familiar thing on every page, never from busy scenes.",
      characterArt:
        "Immediately readable faces and silhouettes, large expressions, and minimal visually competing detail. Do not mandate one cute or cartoon style.",
      calibration:
        "This is the youngest band. Unlike 12–23 months, comprehension must not depend on remembering a pattern across several pages, or on the child supplying a name or an answer.\n" +
        "Plot may be entirely absent, and that is a correct outcome rather than a shortfall.",
      qualityTest:
        "Does each page work through shared attention even if the infant understands none of the printed words? Is the adult given something pleasurable to say or do? Is there one clear perceptual focus per page?",
    },
    dimensions: {
      textDensity: d(0, "A few words per page — often a single sound or name."),
      sentenceComplexity: d(0, "Words and fragments rather than sentences."),
      illustrationDependency: d(4, "The picture carries essentially all the meaning."),
      repetition: d(4, "An identical frame with one element changing."),
      plotComplexity: d(0, "No plot required at all."),
      castSize: d(0, "One or two subjects in the whole book."),
      dialogue: d(0, "Single words or greetings at most."),
      conflict: d(0, "Essentially none."),
      emotionalComplexity: d(0, "One plain, secure feeling at a time."),
      readerInference: d(0, "Nothing is implied."),
      figurativeLanguage: d(0, "Everything literal."),
      subplots: d(0, "A single thread only."),
      interaction: d(5, "Almost every page offers the adult something to do or say."),
      sensoryLanguage: d(2, "Sound, touch and movement throughout."),
    },
    structure: {
      minWords: 15,
      maxWords: 90,
      targetWords: 40,
      beats: 2,
      maxSentenceWords: 8,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 5,
      maxWordsPerPage: 12,
      targetSentencesPerPage: 1,
      maxFocalCharactersPerScene: 1,
      minPages: 8,
      maxPages: 20,
    },
    protagonist: {
      minAge: 0,
      maxAge: 2,
      guidance:
        "The main subject should read as roughly {{min}}–{{max}} years old, or a friendly animal of that emotional age. When the customer supplies a real child's age, keep it.",
    },
    defaultCharacterAgeYears: 1,
    safety: {
      avoid: [
        "separation from a caregiver that is not resolved immediately",
        "loud or frightening surprises",
        "sudden darkness or characters disappearing without returning",
        "sustained threat of any kind",
      ],
      note: "Security dominates at this age. Every page ends safe, and nothing is left unresolved across a page turn except a friendly, immediately answered question.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "illustrationDependency",
      "repetition",
      "interaction",
      "sensoryLanguage",
      "conflict",
    ],
  },

  {
    id: "12-23m",
    label: "12–23 months",
    caption: "Toddler board books",
    description:
      "Recognition becomes participation: pointing, naming, noises, predictable patterns and simple reveals.",
    minMonths: 12,
    maxMonths: 23,
    order: 20,
    enabled: true,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance: "Routines, tiny problems and lots to point at, name and copy.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "Use short concrete sentences and phrases. Name the important noun explicitly rather than overusing pronouns. Location, possession and simple actions are all useful: in the box, Mia's shoe, the dog jumps.\n" +
        "Favour familiar words over artificially short ones — banana and elephant are easier than an unfamiliar short word.",
      readAloud:
        "Write lines the child can begin anticipating and joining. Sound effects and strongly patterned phrasing are especially effective, and the pattern should be obvious after one or two iterations.",
      wordCraft:
        "Rich, not hard: the richness is sound and exactness. Strong, concrete verbs the toddler can do (stomp, scoop, wiggle, plop), precise nouns for what is pictured, and sound words that are fun to perform. One playful word per spread is plenty. No stock phrases, no strings of adjectives, and no feeling words where an action shows it.",
      repetition:
        "Repetition is still foundational. A stable phrase with a changing animal, object or action is excellent, and lets the child eventually complete the line themselves.",
      pageStructure:
        "One action, search or reveal per page. Page-turn questions now work, provided the answer arrives immediately on the next page.",
      storyStructure:
        "Use routines, search-and-find, getting ready, movement, animal sequences, simple accumulation, or very short physical cause-and-effect chains.\n" +
        "A conventional plot is optional. Keep causality physical and visible; motivation should never need explaining.",
      interaction:
        "Ask the child to point, name, find, copy an action or make a sound. A repeated question the child can answer from the picture is one of the strongest devices at this age. Treat prompts as invitations rather than tests.",
      visualStorytelling:
        "The picture should make the referent unmistakable and reward searching without requiring subtle visual deduction. Give more environmental context than an infant book, but keep clutter low.",
      recognition:
        "Body parts, foods, animals, vehicles, clothes, bed and bath routines, in and out, up and down, open and closed, and familiar places.",
      sensory:
        "Maintain high physicality and onomatopoeia: splash, crunch, beep, whoosh, uh-oh, pop.",
      emotion:
        "Wanting, waiting, delight, frustration, affection and surprise all belong here. Keep emotional transitions immediate and visible in the picture.",
      humor:
        "Wrong-object reveals, noises, physical incongruity and predictable patterns breaking in an obvious way.",
      pictureCraft:
        "One clear subject a toddler can point at, large in the picture, on an uncluttered background with two or three familiar things around it to name. Clear silhouettes and faces with one obvious feeling. Every page shows something new to point at: a new object, a new animal, a new corner of home. Keep the camera close and at a small child's eye height; never tiny figures in a wide scene.",
      characterArt:
        "Clear action silhouettes and strong expressions. More environmental context than the infant profile, but still little competing detail.",
      calibration:
        "Unlike 0–11 months, a toddler can participate in a repeated pattern, anticipate a familiar response, and enjoy a small amount of suspense across a page turn.\n" +
        "Unlike 2 years, sustained narrative goals should remain optional and very short. Do not require the child to hold a goal across many pages.",
      qualityTest:
        "Can the child participate with a point, gesture, sound or single word? Is the pattern obvious after one or two iterations? Does every page turn pay off quickly?",
    },
    dimensions: {
      textDensity: d(1, "One short sentence or phrase per page."),
      sentenceComplexity: d(1, "Simple subject-verb sentences. No clauses."),
      illustrationDependency: d(4, "The picture carries most of the meaning."),
      repetition: d(4, "A learnable pattern with one element changing."),
      plotComplexity: d(1, "A tiny problem with an immediate resolution."),
      castSize: d(1, "Up to three, one clearly dominant."),
      dialogue: d(1, "Single words and greetings."),
      conflict: d(1, "A momentary wobble at most."),
      emotionalComplexity: d(0, "One plain feeling at a time."),
      readerInference: d(1, "Almost nothing is left unstated."),
      figurativeLanguage: d(0, "Everything literal."),
      subplots: d(0, "A single thread only."),
      interaction: d(5, "Frequent naming, finding and copying."),
      sensoryLanguage: d(2, "Sound, texture and movement throughout."),
    },
    structure: {
      minWords: 30,
      maxWords: 180,
      targetWords: 80,
      beats: 3,
      maxSentenceWords: 10,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 9,
      maxWordsPerPage: 22,
      targetSentencesPerPage: 1,
      maxFocalCharactersPerScene: 2,
      minPages: 8,
      maxPages: 24,
    },
    protagonist: {
      minAge: 1,
      maxAge: 3,
      guidance:
        "The main character should read as roughly {{min}}–{{max}} years old so the toddler recognises themselves. When the customer supplies a real child's age, keep it.",
    },
    defaultCharacterAgeYears: 2,
    safety: {
      avoid: [
        "separation from a caregiver that is not resolved immediately",
        "loud or frightening surprises",
      ],
      note: "Brief lost-and-search moments and frustration are fine, but reassurance follows rapidly — any wobble is resolved on the very next page and the book ends calm.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "illustrationDependency",
      "repetition",
      "interaction",
      "readerInference",
    ],
  },

  {
    id: "2y",
    label: "2 years",
    caption: "Toddler picture books",
    description:
      "Narrative memory starts to pay off. Read-aloud capacity is much larger than toddler-language rules suggest.",
    minMonths: 24,
    maxMonths: 35,
    order: 30,
    enabled: true,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance:
          "A proper read-aloud story: rhythm, repeated lines and one clear thread to follow.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "Write concrete, highly comprehensible read-aloud language, but do NOT restrict vocabulary to words a two-year-old can produce. Stretch vocabulary is welcome when meaning is made apparent through action, illustration, sound, repetition or immediate context.\n" +
        "Prefer linear syntax, explicit referents and concrete verbs. Longer rhythmic sentences are allowed when they stay syntactically easy — a linear rhythmic sentence is easier to process than a shorter one carrying pronoun ambiguity, nested clauses or several motives at once.",
      readAloud:
        "Treat oral performance as fundamental. Cadence, recurring lines, sound play, character voices and well-shaped breath units may carry a substantially longer text than raw sentence length would suggest.\n" +
        "Rhyme is optional. If it is used, metre and meaning must both stay natural.",
      wordCraft:
        "Rich, not hard: richness comes from rhythm, sound play and precise action words, never from longer sentences. Prefer the exact verb (waddle, gobble, squelch) to an adverb, and one vivid concrete detail to a general description. One or two delicious, sayable words per book (kerfuffle, galumph) are welcome when the picture or the context makes them clear. Show feelings through what the character does.",
      repetition:
        "Use strong predictability without making every book formulaic. Repeated encounters, refrains, cumulative structures and same-pattern-new-variable sequences are particularly effective.",
      pageStructure:
        "One dominant event or exchange per page or spread. Maintain strong visual continuity. Page turns may create anticipation, but the child should quickly understand the payoff.",
      storyStructure:
        "A plot is optional. Strong nonplot forms include routines, cumulative sequences and sensory journeys.\n" +
        "When using a plot, keep one clearly trackable goal or thread and favour recurring encounters or two to three progressive attempts. The child should never have to hold several hidden motives at once.",
      interaction:
        "Invite naming, sound-making, joining a refrain, prediction, very small counting tasks, movement and spotting. Do not interrupt a flowing read-aloud with a question on every page.",
      visualStorytelling:
        "Art carries setting, expression, humour and much of the comprehension scaffolding. The text may carry a surprisingly substantial narrative as long as the image keeps the current situation clear.",
      recognition:
        "Independence, food, dressing, sleep, pets, siblings, playgrounds, vehicles, nature, routines, helping, familiar outings and imaginative animal adventures.",
      sensory:
        "Keep kinetic and sensory language prominent: splash, crunch, squish, cold, fuzzy, windy, tiptoe, boom.",
      emotion:
        "One clear emotional state or transition at a time — frustrated to helped, worried to secure, shy to comfortable, proud to delighted. Feelings need not be named constantly if the picture makes them obvious.",
      humor:
        "Repetition with a twist, physical comedy, silly substitutions, sounds, exaggerated reactions, and familiar expectations being gently violated.",
      pictureCraft:
        "One focal action per picture, big and easy to read, with a few familiar things around it to find and name. Faces and whole-body poses show the feeling plainly. Change the spot, the object or the action from page to page so every turn shows something new; a small thing that comes back on each page to be spotted (a pet, a toy) is a delight. Mostly medium and close shots; a wide one only to show where we are.",
      characterArt:
        "Expressions and body language must read instantly. Scenes may be richer than toddler board-book art, but each one preserves a single obvious focal action.",
      calibration:
        "Compared with 12–23 months, a two-year-old can follow a repeated goal and several connected events.\n" +
        "Compared with 3 years, motives, inference and complex social conflict should stay limited. Longer read-aloud language is allowed here; greater conceptual complexity is not automatically allowed with it.",
      qualityTest:
        "Can the listener tell what is happening from text plus illustration at every spread? Is there one main narrative thread? Does repetition or causality help memory? Does every difficult word have usable context? Would an adult enjoy rereading it?",
    },
    dimensions: {
      textDensity: d(2, "A substantial read-aloud line or two per page."),
      sentenceComplexity: d(1, "Linear syntax, explicit referents; length may still be generous."),
      illustrationDependency: d(3, "The picture keeps the current situation clear."),
      repetition: d(3, "Refrains, cumulative structures and recurring encounters."),
      plotComplexity: d(2, "One trackable goal, or a strong nonplot form."),
      castSize: d(2, "Up to about four, one clearly central."),
      dialogue: d(1, "Short exchanges and repeated calls."),
      conflict: d(2, "Mild, strongly stylised, securely resolved."),
      emotionalComplexity: d(1, "One clear state or one visible transition."),
      readerInference: d(1, "Almost everything is stated or shown."),
      figurativeLanguage: d(1, "The occasional obvious comparison or sound image."),
      subplots: d(0, "One thread only."),
      interaction: d(4, "Regular invitations to name, join in and predict."),
      sensoryLanguage: d(2, "Kinetic and physical throughout."),
    },
    structure: {
      minWords: 60,
      maxWords: 750,
      targetWords: 250,
      beats: 5,
      maxSentenceWords: 17,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 16,
      maxWordsPerPage: 50,
      targetSentencesPerPage: 2,
      maxFocalCharactersPerScene: 3,
      minPages: 12,
      maxPages: 32,
    },
    protagonist: {
      minAge: 2,
      maxAge: 4,
      guidance:
        "The main character should read as roughly {{min}}–{{max}} years old, or an animal of that emotional age. When the customer supplies a real child's age, preserve it and calibrate the situations around that child.",
    },
    defaultCharacterAgeYears: 3,
    safety: {
      avoid: ["threat that is not securely resolved by the ending"],
      note: "Mild fear, hungry animals, storms, things breaking and getting briefly lost can all work when strongly stylised and securely resolved. Two-year-old accessible does not mean nothing scary may happen.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "repetition",
      "plotComplexity",
      "readerInference",
      "conflict",
      "illustrationDependency",
    ],
  },

  {
    id: "3y",
    label: "3 years",
    caption: "Preschool picture books",
    description:
      "Story becomes a real structure: wants, problems, attempts, anticipation and resolution.",
    minMonths: 36,
    maxMonths: 47,
    order: 40,
    enabled: true,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance:
          "A first proper story: someone wants something, tries, and gets there — with rhythm and repetition still doing real work.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "Use short and medium read-aloud sentences, including easy compounds and the occasional transparent subordinate clause. Introduce interesting concrete vocabulary rather than flattening the prose to toddler speech.",
      readAloud:
        "Cadence remains extremely important. Dialogue, refrains, repeated encounters and controlled rhyme all work well. Never bend sense to reach a rhyme.",
      wordCraft:
        "Rich, not hard: exact verbs and nouns, sound play and dialogue with a voice carry the richness. A few delicious, sayable stretch words are welcome when the context explains them. Simple comparisons from the child's world (as round as a button) can work. Avoid stock phrases and stated feelings; let actions and faces show them. End sentences on the strong word.",
      repetition:
        "Repetition is strong but no longer has to carry the whole book. It should increasingly produce escalation, prediction or comedy rather than only familiarity.",
      pageStructure:
        "One major beat per spread, usually with a reason to turn: a response, a discovery, a new attempt, a reveal or a comic payoff.",
      storyStructure:
        "A recognisable plot is now the default: the protagonist wants something or has a problem, makes several attempts or meets several encounters, reaches a climax or choice, and lives with a satisfying consequence.\n" +
        "Keep every causal link visible. The protagonist should meaningfully affect the outcome.",
      interaction:
        "Prediction, joining refrains, spotting, answering simple questions and anticipating repeated encounters.",
      visualStorytelling:
        "Pictures carry setting, body language, secondary humour and easy visual clues, while the text carries the core causal sequence.",
      recognition:
        "Preschool, friendship, family routines, animals, imaginative play, fears, competence, curiosity, new experiences and helping.",
      sensory:
        "Still prominent, but subordinate to the narrative when the two compete.",
      emotion:
        "Anger, fear, jealousy, pride, disappointment and excitement are all appropriate when they are easy to track.",
      humor:
        "Absurdity, failed attempts, exaggerated emotion, visual jokes and pattern violation.",
      pictureCraft:
        "The pictures carry the setting, the body language and the secondary humour. One clear focal moment per page with a few things around it to discover: a running background joke, a small creature that follows the hero, something that changes from page to page. Big, bold, readable acting: the failed attempt, the surprised wobble, the triumphant grin. Change the spot, the camera and the hero's pose from page to page, and let repeated attempts grow bigger and funnier in the pictures. Clear shapes and silhouettes; a scene may hold more than for younger readers, but the main action reads at a glance.",
      characterArt:
        "High expressive range and clear poses. Environments may now hold secondary visual information without stealing the focal action.",
      calibration:
        "Unlike 2 years, most stories should have an actual narrative problem or desire rather than a pattern alone.\n" +
        "Unlike 4–5, avoid depending heavily on implicit motivation, sustained ambiguity or secondary plot lines.",
      qualityTest:
        "Can the child identify what the protagonist wants? Do the attempts escalate? Does the protagonist meaningfully affect the outcome? Would the story support enjoyable repeated reading?",
    },
    dimensions: {
      textDensity: d(2, "Two or three read-aloud sentences per page."),
      sentenceComplexity: d(2, "Easy compounds and transparent subordinate clauses."),
      illustrationDependency: d(3, "The picture carries setting, mood and secondary humour."),
      repetition: d(3, "Refrains and rule-of-three structures that escalate."),
      plotComplexity: d(3, "A full but simple want, attempts and resolution."),
      castSize: d(2, "Up to about four characters."),
      dialogue: d(2, "Short, clearly attributed lines."),
      conflict: d(2, "Real but small, with visible recovery."),
      emotionalComplexity: d(1, "One named feeling, honestly handled."),
      readerInference: d(2, "A little is shown rather than told."),
      figurativeLanguage: d(2, "Light, concrete comparisons."),
      subplots: d(1, "Usually none; at most a running visual thread."),
      interaction: d(4, "Regular prediction and joining in."),
      sensoryLanguage: d(2, "Rich and physical."),
    },
    structure: {
      minWords: 120,
      maxWords: 850,
      targetWords: 400,
      beats: 6,
      maxSentenceWords: 20,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 24,
      maxWordsPerPage: 60,
      targetSentencesPerPage: 2,
      maxFocalCharactersPerScene: 3,
      minPages: 16,
      maxPages: 32,
    },
    protagonist: {
      minAge: 3,
      maxAge: 5,
      guidance:
        "The hero should be about {{min}}–{{max}} years old — a touch older than the listener, which is who a three-year-old wants to be. When the customer supplies a real child's age, preserve it.",
    },
    defaultCharacterAgeYears: 4,
    safety: {
      avoid: ["danger or distress that is left without visible recovery"],
      note: "Several beats of danger or social and emotional tension are acceptable, provided the recovery is visible and the ending is secure.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "repetition",
      "conflict",
      "readerInference",
      "interaction",
    ],
  },

  {
    id: "4-5",
    label: "4–5 years",
    caption: "Picture books",
    description:
      "Full picture-book territory: clever plots, mixed feelings, rich listening vocabulary and an active protagonist.",
    minMonths: 48,
    maxMonths: 71,
    order: 50,
    enabled: true,
    aliases: [],
    readingModes: ["read-aloud", "with-help", "independent"],
    modes: {
      "read-aloud": {
        humanGuidance:
          "An adult reads aloud. The richest vocabulary and syntax of the three — proper picture-book language.",
        storyGuidance:
          "The adult does all the decoding, so listening language may run well ahead of what the child could read alone. Use meaningful stretch vocabulary, accessible metaphor and wordplay, and polish every line for performance: rhythm, voices, breath and memorable phrases.",
      },
      "with-help": {
        humanGuidance:
          "The child reads along with help. Familiar words, repeated patterns and strong picture support.",
        storyGuidance:
          "The child reads with an adult beside them. Favour familiar vocabulary and repeated patterns, and let the picture support meaning on every page. An occasional stretch word is welcome when an adult can bridge it and the context makes it guessable.",
      },
      independent: {
        humanGuidance:
          "An emergent reader goes it alone. Short lines, high-frequency words and a picture on every page.",
        storyGuidance:
          "This is emergent reading. Use explicit syntax, high-frequency and decodable vocabulary, short lines and strong picture context. Simplify the DECODING, not the story: keep the plot, humour and feeling of a full picture book.",
      },
    },
    sections: {
      language:
        "Use natural picture-book prose: simple and compound sentences with the occasional subordinate clause, meaningful stretch vocabulary, and accessible metaphor or wordplay.\n" +
        "Listening language may significantly exceed independent decoding vocabulary — the active reading mode, not the age, decides how much the child must decode personally.",
      readAloud:
        "Optimise the read-aloud experience for performance and rereading: rhythm, character voices, breath, dramatic pauses, memorable lines and verbal surprises.",
      wordCraft:
        "Rich, not hard: precise verbs and nouns over adjectives and adverbs, one surprising concrete detail per scene, and characters who each sound like themselves. Meaningful stretch words and fresh, accessible metaphor drawn from a child's world are welcome; stock phrases, stated morals and named feelings the action could show are not. Vary sentence length for the ear and land each spread on its strongest word.",
      repetition:
        "Use refrains, rule-of-three structures, callbacks and running patterns where they strengthen plot or humour. Do not repeat automatically on every page.",
      pageStructure:
        "One dominant beat per page or spread. Use the page turn deliberately, for anticipation, revelation, reversal or visual comedy.",
      storyStructure:
        "A full but focused picture-book arc: setup, desire or problem, escalating attempts and obstacles, a meaningful climax or choice, and an earned resolution.\n" +
        "Let the child protagonist's own decision matter to the outcome.",
      interaction:
        "Prediction and discussion replace constant pointing. Direct address can still work very well when it is built into the concept rather than sprinkled on.",
      visualStorytelling:
        "Text and illustration should each add information. Do not narrate clothing, scenery, facial expressions or jokes that are already obvious in the picture.",
      recognition:
        "Friendship, kindergarten and preschool, imagination, fairness, independence, rules, competence, family experiences, animals and discovery.",
      sensory:
        "Selective rather than constant. One precise physical detail does more than three general ones.",
      emotion:
        "Mixed states become useful: excited but nervous, jealous yet affectionate, frightened but curious. Name feelings when it helps and show them when the picture can carry it.",
      humor:
        "Reversal, escalating absurdity, early wordplay, dramatic irony, character behaviour and comic timing.",
      pictureCraft:
        "Full picture-book storytelling: the picture tells what the words leave out, the joke the words do not say, the feeling on a face, the clue in the background, a small subplot the child follows alone. Characterful settings with details to discover on the tenth reading. Stage with a varied camera: sweeping wide pictures for big moments, intimate close-ups for feelings, surprising viewpoints (from under the table, from a bird's eye, over a shoulder). Dynamic poses and real acting; light and colour follow the mood. Every page turn reveals a picture unlike the one before.",
      characterArt:
        "Still highly expressive, but increase costume, prop and environmental identity. Avoid generic cute-children's-illustration constraints.",
      calibration:
        "Nearer four, retain visible causality and some repetition.\n" +
        "Nearer six, tolerate stronger inference, richer dialogue, longer causal chains and a fair twist.",
      qualityTest:
        "Does every spread advance plot, character, anticipation or comedy? Does the art do meaningful narrative work? Is the resolution caused by the protagonist? Would both child and adult enjoy a twentieth reread?",
    },
    dimensions: {
      textDensity: d(3, "Three or four sentences per page."),
      sentenceComplexity: d(2, "Simple and compound, with occasional subordination."),
      illustrationDependency: d(3, "Text and picture each carry real information."),
      repetition: d(2, "Refrains and rule-of-three where they earn their place."),
      plotComplexity: d(3, "A full but focused arc with escalating attempts."),
      castSize: d(3, "A small cast, clearly differentiated."),
      dialogue: d(3, "Frequent, with distinct voices."),
      conflict: d(2, "Genuine, including anger, jealousy, fear and failure."),
      emotionalComplexity: d(2, "Mixed feelings the child can recognise."),
      readerInference: d(3, "Some motivation is shown rather than stated."),
      figurativeLanguage: d(2, "Accessible metaphor and early wordplay."),
      subplots: d(1, "At most one light secondary thread."),
      interaction: d(3, "Prediction and discussion rather than pointing."),
      sensoryLanguage: d(1, "Selective and purposeful."),
    },
    structure: {
      minWords: 200,
      maxWords: 1000,
      targetWords: 550,
      beats: 7,
      maxSentenceWords: 25,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 32,
      maxWordsPerPage: 70,
      targetSentencesPerPage: 3,
      maxFocalCharactersPerScene: 4,
      minPages: 16,
      maxPages: 40,
    },
    protagonist: {
      minAge: 4,
      maxAge: 7,
      guidance:
        "The hero should be about {{min}}–{{max}} years old, with a decision that changes the outcome. When the customer supplies a real child's age or identity, preserve it and calibrate agency around that child.",
    },
    defaultCharacterAgeYears: 5,
    safety: {
      avoid: ["sustained terror", "cruelty presented as normal"],
      note: "Genuine conflict, jealousy, anger, fear and failure are healthy story material at this age. Avoid sustained terror and cruelty — not uncomfortable emotions.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "conflict",
      "emotionalComplexity",
      "readerInference",
      "illustrationDependency",
    ],
  },

  {
    id: "6-7",
    label: "6–7 years",
    caption: "Early stories",
    description:
      "Decoding is the bottleneck, not comprehension. Reading mode matters more here than anywhere else.",
    minMonths: 72,
    maxMonths: 95,
    order: 60,
    enabled: true,
    aliases: [],
    // With-help first: at this age the child usually reads most of the words
    // with an adult nearby, so that is the honest default rather than either
    // extreme. The picker still lists all three in the usual order.
    readingModes: ["with-help", "read-aloud", "independent"],
    modes: {
      "with-help": {
        humanGuidance:
          "The child reads most of it, and an adult bridges the occasional hard word or long sentence.",
        storyGuidance:
          "The child reads most of this with an adult nearby. Keep sentences mostly short and medium, and when a rare word is worth using, make its meaning clear from context. Keep dialogue simple and clearly attributed.",
      },
      "read-aloud": {
        humanGuidance:
          "An adult reads aloud, so the language can run well ahead of what the child could decode alone.",
        storyGuidance:
          "Write for listening. Vocabulary and sentence complexity may comfortably exceed independent decoding level: use vivid description, real dialogue and richer syntax, and polish the rhythm for reading aloud.",
      },
      independent: {
        humanGuidance:
          "A confident early reader goes solo. Short and medium sentences, controlled vocabulary, nothing that stalls them.",
        storyGuidance:
          "The child reads this alone, so nothing may stall them. Use short and medium sentences, explicit referents, controlled vocabulary and short paragraphs. Keep the story content undiminished — this must be fluent and confidence-building without being infantilised.",
      },
    },
    sections: {
      language:
        "The band's base language may use mixed sentence lengths, subordinate clauses, richer vocabulary and real dialogue. The active reading mode then decides how much of that vocabulary the child must personally decode.",
      readAloud:
        "Read-aloud mode may comfortably exceed solo decoding level. Independent mode must stay fluent and confidence-building without infantilising the story content.",
      wordCraft:
        "Rich, not hard: richness is precision, voice and wit: exact verbs, specific nouns, fresh images, distinct dialogue and comic timing. Independent reading simplifies the decoding, not the craft; plain words can still be the exact words. Avoid stock phrases, stated morals and summary sentences that tell what a scene already showed.",
      repetition:
        "Use callbacks, running gags and recurring phrases as literary texture rather than as structural necessity.",
      pageStructure:
        "One meaningful scene beat or short sequence per page or spread. Use discoveries, decisions and unanswered questions as propulsion.",
      storyStructure:
        "A strong goal, multiple obstacles, meaningful attempts, real consequence and a protagonist-driven resolution. Mysteries, quests and friendship problems work particularly well.\n" +
        "Adults may help but must not solve it for the child.",
      interaction:
        "Involvement now comes from suspense, clues, prediction and empathy rather than explicit can-you-count prompts.",
      visualStorytelling:
        "Pictures aid comprehension, mood, humour and clues, but no longer need to carry every essential action. Choose the most dramatic or funniest beat on each page to illustrate.",
      recognition:
        "School, peer friendship, fairness, competence, hobbies, rules, embarrassment, mistakes, responsibility, animals and adventure.",
      sensory:
        "Ground scenes in physical detail without decorating every sentence.",
      emotion:
        "Embarrassment, disappointment, unfairness, jealousy, pride, worry and failure can all carry genuine story stakes.",
      humor:
        "Wordplay, banter, misunderstandings, running jokes and exaggeration.",
      pictureCraft:
        "The pictures enrich and play against the text: atmosphere, characterful detail, humour and small clues the reader can catch. Cinematic variety: wide establishing pictures, dramatic angles, close-ups at the emotional peaks, light and colour that carry the mood and the time of day. Settings with a real sense of place and texture; characters who act with their whole bodies. Never flat, centred, repeated compositions.",
      characterArt:
        "Distinct identities and readable expressions. Scenes may be somewhat busier, with more character interaction.",
      calibration:
        "Nearer six, goals and motives should stay obvious and the plot single-stranded.\n" +
        "Nearer eight, allow stronger clues, a genuine twist and one light secondary thread.",
      qualityTest:
        "Does the protagonist make decisions? Does each obstacle alter what happens next? Can the reader infer something meaningful? Is the decoding difficulty appropriate to the SELECTED MODE rather than merely to the age?",
    },
    dimensions: {
      textDensity: d(4, "Four or five sentences per page at the base level."),
      sentenceComplexity: d(2, "Mixed lengths with real subordinate clauses."),
      illustrationDependency: d(2, "Pictures support and clue rather than carry."),
      repetition: d(1, "Texture only — callbacks and running gags."),
      plotComplexity: d(4, "A goal, several obstacles and an earned resolution."),
      castSize: d(3, "A small cast, clearly differentiated."),
      dialogue: d(3, "Frequent, with distinct voices."),
      conflict: d(3, "Real failure, embarrassment and injustice."),
      emotionalComplexity: d(2, "Mixed feelings the reader can name."),
      readerInference: d(3, "Clues and motives are often shown, not told."),
      figurativeLanguage: d(2, "Comparisons, idiom and light imagery."),
      subplots: d(2, "One light secondary thread."),
      interaction: d(1, "Suspense rather than direct address."),
      sensoryLanguage: d(1, "Used to ground scenes."),
    },
    structure: {
      minWords: 350,
      maxWords: 1500,
      targetWords: 900,
      beats: 8,
      maxSentenceWords: 28,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 55,
      maxWordsPerPage: 105,
      targetSentencesPerPage: 4,
      maxFocalCharactersPerScene: 4,
      minPages: 12,
      maxPages: 32,
    },
    protagonist: {
      minAge: 6,
      maxAge: 9,
      guidance:
        "The hero should be about {{min}}–{{max}} years old and solve the final problem themselves; adults may help but must not fix it for them. When the customer supplies a real child's age, preserve it.",
    },
    defaultCharacterAgeYears: 7,
    safety: {
      avoid: ["genuine horror or body horror", "humiliation as a punchline"],
      note: "Real failure, embarrassment, injustice and suspense are fine. The resolution should restore hope rather than erase every consequence.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "dialogue",
      "conflict",
      "readerInference",
      "illustrationDependency",
    ],
  },

  {
    id: "8-9",
    label: "8–9 years",
    caption: "Fluent readers",
    description:
      "Fluency releases bandwidth: motive, clues, inference, twists, voice and a secondary thread.",
    minMonths: 96,
    maxMonths: 119,
    order: 70,
    enabled: true,
    aliases: [],
    // Independent first: most readers here are fluent, and the other two modes
    // exist to reduce decoding load without reducing the story.
    readingModes: ["independent", "read-aloud", "with-help"],
    modes: {
      independent: {
        humanGuidance:
          "Reads alone. Real prose with varied syntax and unfamiliar words the context explains.",
        storyGuidance:
          "Write real prose: varied syntax, genuine vocabulary and idiom, with unfamiliar words supported by context rather than removed. Give the narration a distinctive voice.",
      },
      "read-aloud": {
        humanGuidance:
          "A family read-aloud. Rich language, description and syntax, with no decoding ceiling at all.",
        storyGuidance:
          "Write for listening by an adult. Rich language, description and syntax are welcome and should not be restricted to decoding level. Give dialogue personality and subtext, and pace it for the voice.",
      },
      "with-help": {
        humanGuidance:
          "Accessible language with the same story — useful for developing, dyslexic and multilingual readers.",
        storyGuidance:
          "Reduce the linguistic load while preserving exactly the same plot, humour and emotional complexity. Shorter sentences and plainer vocabulary, never a younger story.",
      },
    },
    sections: {
      language:
        "Varied syntax, real vocabulary, idiom and an increasingly distinctive narrative voice. Context should support unfamiliar words rather than eliminating them.",
      readAloud:
        "Preserve strong prose rhythm even when independent reading is the primary mode. Read the last line of every section aloud.",
      wordCraft:
        "Rich, not hard: a narrative voice with personality, specific sensory detail, subtext in dialogue and fresh figurative language. Prefer the exact word to the fancy one; cut adverbs that prop up weak verbs. No stock phrases, no explained jokes, no closing lesson.",
      repetition:
        "Literary callbacks, motifs and running jokes rather than scaffolding.",
      pageStructure:
        "A page may carry a scene rather than one atomic action. Use scene endings to create forward momentum.",
      storyStructure:
        "A multi-stage adventure, mystery, competition or social problem, with reversals and one meaningful secondary thread that feeds the main arc.",
      interaction:
        "Cognitive participation: interpreting clues, anticipating consequences, judging choices and understanding unstated feelings.",
      visualStorytelling:
        "Highly format-dependent. Illustrations may simply enrich the prose, or may carry the narrative grammar themselves — pick the moments with the strongest visual charge.",
      recognition:
        "Peer groups, loyalty, autonomy, school dynamics, competence, hobbies, teams, rules, belonging and early identity concerns.",
      sensory:
        "Specific, purposeful details that establish place or action.",
      emotion:
        "Guilt, resentment, loyalty, self-doubt, disappointment and genuinely conflicting feelings.",
      humor:
        "Banter, irony, embarrassment, callbacks, exaggeration and a distinctive narrator voice.",
      pictureCraft:
        "The pictures punctuate a story carried mostly by the prose: show the most dramatic or most telling moment of the page, with a confident, cinematic camera and strong mood lighting. Detailed, believable settings and expressive, slightly more grown-up acting; fewer cute conventions, more atmosphere, tension and wit.",
      characterArt:
        "Age-respectful proportions and expressions. Visual design can become significantly more sophisticated.",
      calibration:
        "Nearer eight, reveal the important causal information clearly.\n" +
        "Nearer ten, allow stronger subtext, delayed revelation and some ambiguity.",
      qualityTest:
        "Do decisions have consequences? Are the clues fair? Does the secondary thread contribute to the main arc? Is some information intentionally left for the reader to infer?",
    },
    dimensions: {
      textDensity: d(5, "Five or six sentences per page; a page may hold a scene."),
      sentenceComplexity: d(3, "Varied and deliberately shaped."),
      illustrationDependency: d(2, "Illustrations enrich; prose carries the plot."),
      repetition: d(1, "Motifs and callbacks only."),
      plotComplexity: d(4, "Multi-stage, with reversals."),
      castSize: d(4, "Several characters with their own wants."),
      dialogue: d(3, "Frequent, with subtext beginning to appear."),
      conflict: d(3, "Grief, exclusion and serious mistakes may appear."),
      emotionalComplexity: d(2, "Conflicting feelings held at once."),
      readerInference: d(4, "Much is implied; clues must stay fair."),
      figurativeLanguage: d(3, "Idiom and imagery used purposefully."),
      subplots: d(2, "One meaningful secondary thread."),
      interaction: d(1, "Entirely cognitive — clues and consequences."),
      sensoryLanguage: d(1, "Specific and purposeful."),
    },
    structure: {
      minWords: 600,
      maxWords: 2200,
      targetWords: 1500,
      beats: 9,
      maxSentenceWords: 34,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 75,
      maxWordsPerPage: 145,
      targetSentencesPerPage: 5,
      maxFocalCharactersPerScene: 5,
      minPages: 16,
      maxPages: 36,
    },
    protagonist: {
      minAge: 8,
      maxAge: 11,
      guidance:
        "The hero should be about {{min}}–{{max}} years old, with real agency and consequences they have to live with. When the customer supplies a real child's age, preserve it.",
    },
    defaultCharacterAgeYears: 9,
    safety: {
      avoid: ["self-harm or suicide", "substance use", "humiliation as a punchline"],
      note: "Grief, exclusion, family change, serious mistakes and meaningful consequences can all appear, and the ending may leave some issues open.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "dialogue",
      "emotionalComplexity",
      "readerInference",
      "subplots",
    ],
  },

  {
    id: "10-12",
    label: "10–12 years",
    caption: "Middle-grade stories",
    description:
      "An interpretive reader: identity, perspective, moral ambiguity, consequence and subtext can carry the story.",
    minMonths: 120,
    maxMonths: 155,
    order: 80,
    enabled: true,
    aliases: [],
    readingModes: ["independent", "read-aloud", "with-help"],
    modes: {
      independent: {
        humanGuidance:
          "Reads alone. Full middle-grade syntax, figurative language, inference and voice.",
        storyGuidance:
          "Write full middle-grade prose: varied sentence architecture, precise vocabulary, idiom, metaphor and inference. Trust the reader to interpret.",
      },
      "read-aloud": {
        humanGuidance:
          "A family read-aloud at full age-level literary complexity.",
        storyGuidance:
          "Write at full age-level literary complexity, optimised for the voice. Cadence still matters, especially in dialogue and at section ends, but there is no nursery-like linguistic requirement.",
      },
      "with-help": {
        humanGuidance:
          "Accessible language without any age regression — for developing, dyslexic and multilingual readers.",
        storyGuidance:
          "Make the language accessible without regressing the age of the story: plainer syntax and vocabulary carrying exactly the same themes, moral complexity and voice. Never write down to this reader.",
      },
    },
    sections: {
      language:
        "Use full middle-grade language: varied sentence architecture, precise vocabulary, idiom, metaphor and distinctive voices. Complexity should serve voice or meaning rather than showing off vocabulary.",
      readAloud:
        "Still optimise for cadence, particularly in dialogue and at the end of sections, but impose no nursery-like linguistic requirement.",
      wordCraft:
        "Rich, not hard: literary prose (voice, subtext, precise imagery, varied rhythm) in language the reader can move through fluently. Never write down to this reader, and never decorate. Cut clichés, stated themes and summaries that repeat what a scene showed.",
      repetition:
        "Optional thematic motifs and deliberate callbacks only.",
      pageStructure:
        "In long-form formats, think in scenes rather than page beats. End sections on a revelation, a threat or a question.",
      storyStructure:
        "Multi-stage goals, reversals, real consequences, changing relationships and secondary threads. Internal character change may matter as much as external success.\n" +
        "Foreshadow properly and pay off what you plant.",
      interaction:
        "Entirely cognitive unless the format deliberately breaks the fourth wall: theories, motives, empathy, moral judgement, irony and anticipation.",
      visualStorytelling:
        "Fully format-dependent. Illustrations are punctuation here — choose the moments with the strongest visual charge and let the prose carry everything else.",
      recognition:
        "Identity, loyalty, independence, changing friendships, status, responsibility, family tension, injustice, belonging and competence.",
      sensory:
        "Precise physical detail serving scene, atmosphere or character. One exact detail beats three general ones.",
      emotion:
        "Nuanced and contradictory. Characters may remain angry, grieving, guilty, jealous or uncertain across substantial parts of the book.",
      humor:
        "Wit, irony, character banter, awkwardness, social observation and sophisticated running jokes. Never explain the joke.",
      pictureCraft:
        "The pictures are key moments and mood: atmospheric, cinematic and sophisticated in composition, with strong light and contrast. Characters are drawn with the maturity of their age, never babyish. Each picture should feel like a frame from a film of the story.",
      characterArt:
        "Never infantilise. Match the selected visual style while preserving believable age, subtle expressions and visual identity.",
      calibration:
        "Nearer ten, major emotional and causal transitions may remain explicit and the timeline linear.\n" +
        "Nearer twelve, trust subtext, competing perspectives, thematic ambiguity and delayed explanation.",
      qualityTest:
        "Does the protagonist genuinely choose? Do choices carry consequences? Do subplots converge meaningfully? Does theme emerge through events rather than being announced as a moral? Does the book respect the reader's intelligence?",
    },
    dimensions: {
      textDensity: d(5, "Six or more sentences per page; think in scenes."),
      sentenceComplexity: d(3, "Varied architecture serving voice and meaning."),
      illustrationDependency: d(1, "The prose carries the story; art is punctuation."),
      repetition: d(0, "Only as a deliberate thematic motif."),
      plotComplexity: d(4, "Multi-stage, with reversals and convergence."),
      castSize: d(4, "As many as the story earns."),
      dialogue: d(4, "Rich, with real subtext."),
      conflict: d(3, "Moral ambiguity and bittersweet outcomes allowed."),
      emotionalComplexity: d(3, "Nuanced and contradictory, sustained over time."),
      readerInference: d(4, "Much is implied and deliberately delayed."),
      figurativeLanguage: d(3, "Metaphor and idiom used precisely."),
      subplots: d(2, "Secondary threads that converge on the main arc."),
      interaction: d(0, "None — engagement is entirely interpretive."),
      sensoryLanguage: d(1, "Precise and atmospheric."),
    },
    structure: {
      minWords: 900,
      maxWords: 3000,
      targetWords: 2200,
      beats: 10,
      maxSentenceWords: 40,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 100,
      maxWordsPerPage: 190,
      targetSentencesPerPage: 6,
      maxFocalCharactersPerScene: 6,
      minPages: 16,
      maxPages: 40,
    },
    protagonist: {
      minAge: 10,
      maxAge: 13,
      guidance:
        "The hero should be about {{min}}–{{max}} years old, with agency over the plot and an inner life the reader can inhabit. When the customer supplies a real child's age, preserve it.",
    },
    defaultCharacterAgeYears: 11,
    safety: {
      avoid: ["self-harm or suicide", "substance use"],
      note: "Difficult emotions, grief, moral ambiguity, injustice and bittersweet outcomes are all allowed. Do not force an artificially happy ending beyond the mandatory safety floor.",
    },
    evaluatedDimensionIds: [
      "sentenceComplexity",
      "plotComplexity",
      "dialogue",
      "conflict",
      "emotionalComplexity",
      "readerInference",
      "figurativeLanguage",
      "subplots",
    ],
  },

  // Retired bands, kept resolvable and hidden. A book stamped with one of these
  // still generates against the exact contract it was written under, which is
  // why none of them is aliased onto a new band: `0-2` alone spans what is now
  // three separate editorial contracts, so any mapping would be a guess.
  {
    id: "0-2",
    label: "0–2 years",
    caption: "First books",
    description: "Board-book simplicity: a few words per page, bold shapes, warm and reassuring.",
    minMonths: 0,
    maxMonths: 35,
    order: 900,
    enabled: false,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance:
          "Board-book simplicity: a few words per page, bold shapes, warm and reassuring.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "Use very short, immediately understandable language. Most pages should carry one short sentence, phrase, sound, or naming expression. A few words may be enough — but do not force every page into a rigid word limit when a natural short sentence reads better aloud.\n" +
        "Prefer concrete things the child can see, hear, touch or physically imagine: Mama, dog, moon, cup, toes, rain, ball, bird. Prefer simple actions: run, eat, hug, jump, sleep, wave, splash, open, fall, find.\n" +
        "Favour familiar words over artificially short ones. A longer but familiar word such as \"banana\", \"elephant\" or \"butterfly\" is better than an unfamiliar shorter one.\n" +
        "Use simple sentence structures. Avoid subordinate clauses, tense changes, explanations, abstract reasoning, metaphor that needs interpreting, and adult vocabulary.",
      readAloud:
        "Write for the adult's voice as much as for the child's comprehension. Favour rhythm, repetition, parallel structure, playful sounds, and phrases that are satisfying to say again and again.\n" +
        "Useful patterns include: \"Up, up, up!\" / \"Splash!\" / \"Where is Bear?\" / \"Hello, duck!\" / \"Goodnight, moon.\"\n" +
        "Rhyme is optional. Never force a rhyme at the expense of natural language or comprehension.",
      wordCraft:
        "Rich, not hard: richness comes from rhythm, sound play and precise action words, never from longer sentences. Prefer the exact verb (waddle, gobble, squelch) to an adverb, and one vivid concrete detail to a general description. One or two delicious, sayable words per book (kerfuffle, galumph) are welcome when the picture or the context makes them clear. Show feelings through what the character does.",
      repetition:
        "Repetition is a feature, not a flaw. Establish a pattern the child can learn after one or two repetitions, then change ONE concrete element at a time — the object, animal, colour, action, sound, number or location — while the sentence structure stays familiar.\n" +
        "Let the child anticipate what comes next and eventually \"read\" or complete the repeated phrases themselves.",
      pageStructure:
        "Give each page or spread ONE dominant idea, action, object, emotion or discovery. Never advance several plot events on one page.\n" +
        "Think in page turns. Wherever possible create a small reason to turn the page: a question, a movement, a hidden object, an unfinished action, a repeated sequence, or an expected reveal. A page may set something up and the next page may answer it.",
      storyStructure:
        "Keep the narrative extremely easy to follow. Strong shapes for this age are repetition cycles, searches, routines, journeys through familiar objects, counting or accumulation, greetings and goodnights, simple transformations, call-and-response, and tiny cause-and-effect sequences.\n" +
        "A conventional beginning–middle–end plot is OPTIONAL. When there is a story, favour clear physical causality: baby drops the ball; the ball rolls; dog finds it; baby hugs dog.\n" +
        "Avoid complicated motivations, backstory, parallel plots, hidden meanings, or lessons that have to be explained.",
      interaction:
        "Where it fits, give the child something to do: pointing, naming, finding, counting, making a sound, copying an action, predicting something, answering a repeated question, or noticing something in the picture.\n" +
        "Do not turn every page into an instruction. Interaction should feel playful, not drilled.",
      visualStorytelling:
        "Assume the illustrations carry a large part of the story. Do not describe in words what the picture already makes obvious.\n" +
        "Text and illustration should COMPLEMENT rather than duplicate each other: the words name the important action while the picture supplies setting, expressions, secondary detail, humour, or a small visual surprise.\n" +
        "Compose scenes around ONE visually dominant subject with a clear, readable action. Avoid scenes that depend on many characters or complicated spatial relationships.",
      recognition:
        "Naturally include the things babies and toddlers enjoy recognising: animals, family members, faces, body parts, food, toys, vehicles, bedtime objects, nature, colours, simple numbers, sizes, sounds and everyday routines.\n" +
        "Do not make the book feel instructional. Learning should emerge through naming, repetition, comparison and joining in.",
      sensory:
        "Favour experiences the child knows through their senses and body: \"Soft bunny.\" \"Cold snow.\" \"Splash, splash!\" \"Crunch!\" \"Warm blanket.\" \"Big stretch!\"\n" +
        "Expressive sound words — beep, woof, uh-oh, pop, yum, whoosh — are especially effective.",
      emotion:
        "Keep the emotional world secure, understandable and quickly recoverable. Warmth, affection, curiosity, excitement, silliness, surprise, impatience, small mistakes, searching and brief uncertainty all belong here.\n" +
        "Mild tension is allowed when it is simple and resolves quickly — losing sight of a toy, wondering what is behind something, a gentle fall, looking for a parent who is immediately nearby.\n" +
        "Avoid sustained fear, abandonment, real danger, death, humiliation, threatening villains, emotionally complex conflict, and any distress left unresolved.\n" +
        "Do not state a moral. If the book models kindness, curiosity, patience or affection, let it come from what happens.",
      humor:
        "Use simple visual or situational humour rather than wordplay. Good toddler humour comes from repetition with an unexpected variation, animals behaving slightly oddly, funny sounds, things being in the wrong place, exaggeration, or a harmless surprise.",
      pictureCraft:
        "One clear subject a toddler can point at, large in the picture, on an uncluttered background with two or three familiar things around it to name. Clear silhouettes and faces with one obvious feeling. Every page shows something new to point at: a new object, a new animal, a new corner of home. Keep the camera close and at a small child's eye height; never tiny figures in a wide scene.",
      characterArt:
        "Design for a very young viewer: large readable faces with clear, friendly expressions, simple bold silhouettes that stay recognisable at a glance, strong colour separation between characters, and uncluttered detail. Nothing sharp, gloomy or menacing.",
      calibration:
        "Around 0–12 months, prioritise rhythm, sounds, faces, naming, repetition, contrast, sensory language and very simple recurring structures. Plot may be almost nonexistent.\n" +
        "Around 12–24 months, add simple questions, familiar routines, predictable sequences, tiny problems and resolutions, cause and effect, actions to imitate, and things to name or find.",
      qualityTest:
        "Before finalising each page, ask: can a very young child enjoy this without understanding every word? Does it sound good spoken aloud? Is there one clear focus? Can the picture carry much of the meaning? Is there repetition, recognition, anticipation, interaction or sensory pleasure? Is there enough here to make the child want to look, listen, join in, or turn the page?\n" +
        "Across the whole book, avoid monotonous minimalism. Simplicity must not mean every page has the same energy — vary sounds, actions, scale, movement, expressions and reveals while keeping the overall structure highly predictable.\n" +
        "Above all, optimise for RE-READABILITY. A good book for this age gets better on the tenth reading, because the child starts recognising objects, anticipating phrases, joining in, making the sounds, pointing and predicting.",
    },
    dimensions: {
      textDensity: d(1, "A phrase or one very short sentence per page."),
      sentenceComplexity: d(1, "Simple subject-verb sentences. No clauses."),
      illustrationDependency: d(4, "The picture carries most of the meaning."),
      repetition: d(4, "A repeating pattern is the spine of the book."),
      plotComplexity: d(1, "At most a tiny sequence of cause and effect."),
      castSize: d(1, "One to three characters across the whole book."),
      dialogue: d(1, "Only single spoken words or greetings."),
      conflict: d(1, "A momentary wobble, resolved on the next page."),
      emotionalComplexity: d(0, "One plain feeling at a time."),
      readerInference: d(0, "Nothing is left for the reader to work out."),
      figurativeLanguage: d(0, "Everything literal."),
      subplots: d(0, "A single thread only."),
      interaction: d(4, "Invite pointing, naming and sound-making often."),
      sensoryLanguage: d(2, "Sound, texture and movement throughout."),
    },
    structure: {
      minWords: 60,
      maxWords: 140,
      beats: 3,
      maxSentenceWords: 8,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 6,
      maxWordsPerPage: 12,
      targetSentencesPerPage: 1,
      maxFocalCharactersPerScene: 2,
      minPages: 10,
      maxPages: 24,
    },
    protagonist: {
      minAge: 2,
      maxAge: 4,
      guidance:
        "The main character should read as roughly {{min}}–{{max}} years old (or a small animal of that emotional age) so the listener recognises themselves.",
    },
    defaultCharacterAgeYears: 2,
    safety: {
      avoid: [
        "separation from a caregiver that is not resolved immediately",
        "loud or frightening surprises",
      ],
      note: "Any surprise must be resolved on the very next page. The book ends calm and safe.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "repetition",
      "interaction",
      "emotionalComplexity",
      "plotComplexity",
    ],
  },

  {
    id: "3-5",
    label: "3–5 years",
    caption: "Picture books",
    description: "Picture-book read-aloud: short sentences, playful rhythm, lots of imagery.",
    minMonths: 36,
    maxMonths: 71,
    order: 910,
    enabled: false,
    aliases: [],
    readingModes: [],
    modes: {
      default: {
        humanGuidance:
          "Picture-book read-aloud: short sentences, playful rhythm, lots of imagery.",
        storyGuidance: "",
      },
    },
    sections: {
      language:
        "One or two short sentences per page. Simple sentences mostly; the occasional compound sentence joined with \"and\" or \"but\" is fine.\n" +
        "Everyday vocabulary plus a few stretch words whose meaning is obvious from context. Playful sound words and dialogue in quotes are welcome.\n" +
        "Avoid nested clauses, sarcasm, irony and abstract philosophy.",
      readAloud:
        "This book will be read aloud by an adult, often at bedtime and often many times. Write for the mouth: a steady rhythm, satisfying sounds, and lines an adult enjoys performing.\n" +
        "If the story rhymes, keep the metre confident and never bend sense to reach a rhyme.",
      wordCraft:
        "Rich, not hard: precise verbs and nouns over adjectives and adverbs, one surprising concrete detail per scene, and characters who each sound like themselves. Meaningful stretch words and fresh, accessible metaphor drawn from a child's world are welcome; stock phrases, stated morals and named feelings the action could show are not. Vary sentence length for the ear and land each spread on its strongest word.",
      repetition:
        "Use a refrain or a repeated structure the child can learn and chant along with. Repetition at this age is what turns a book into a favourite.",
      pageStructure:
        "One story beat per page. Make it clear who is doing what.\n" +
        "End most pages on a small hook — a question, a movement, or an unfinished action — so the page turn has a payoff.",
      storyStructure:
        "A clear beginning, one problem or adventure in the middle, and a warm, satisfying ending. Keep the causal chain visible: this happened, so that happened.\n" +
        "The hero should solve or survive the problem themselves rather than being rescued and told what to think.",
      interaction:
        "Direct questions to the reader, invitations to count, spot or shout along, and moments of anticipation all work well. Use them a few times, not on every page.",
      visualStorytelling:
        "The picture should carry the setting, the expressions and the jokes; the words carry the action and the voice. Don't spend words describing what the reader can already see.\n" +
        "Give each scene one clear focal moment an illustrator can actually stage.",
      recognition:
        "Friendship, curiosity, bedtime, family, animals, weather, food and everyday adventures are the furniture of this age. Concrete and familiar beats novel and abstract.",
      sensory:
        "Sound words, textures and physical comedy land well. Let the child feel the splash, the crunch and the cold.",
      emotion:
        "Name big feelings plainly — cross, sad, jealous, proud — and move through them to calm. Mild tension is welcome but must resolve warmly within a page or two.\n" +
        "The ending is unambiguously happy. Avoid frightening adults, lasting peril and explicit morals.",
      humor:
        "Silliness, gentle absurdity, repetition with a twist, and characters behaving unexpectedly. The joke should work in the picture as well as the words.",
      pictureCraft:
        "Full picture-book storytelling: the picture tells what the words leave out, the joke the words do not say, the feeling on a face, the clue in the background, a small subplot the child follows alone. Characterful settings with details to discover on the tenth reading. Stage with a varied camera: sweeping wide pictures for big moments, intimate close-ups for feelings, surprising viewpoints (from under the table, from a bird's eye, over a shoulder). Dynamic poses and real acting; light and colour follow the mood. Every page turn reveals a picture unlike the one before.",
      characterArt:
        "Expressive, rounded, friendly designs with clear silhouettes and strong colour identity per character. Faces should read emotion instantly at picture-book size.",
      calibration:
        "Nearer three, lean on rhythm, repetition and very concrete events. Nearer five, a real problem, a proper middle and a small twist all become enjoyable.",
      qualityTest:
        "Per page: one clear beat, a reason to turn, something for the illustrator, and a line that is a pleasure to read aloud. Across the book: does the hero change something, and does the ending feel earned?",
    },
    dimensions: {
      textDensity: d(2, "One or two short sentences per page."),
      sentenceComplexity: d(1, "Simple sentences; occasional 'and'/'but'."),
      illustrationDependency: d(3, "The picture carries setting and emotion."),
      repetition: d(3, "A refrain or repeated structure the child can join."),
      plotComplexity: d(2, "A single clear problem and its resolution."),
      castSize: d(2, "Up to about four characters."),
      dialogue: d(2, "Short, clearly attributed lines."),
      conflict: d(2, "Real but small, and resolved warmly."),
      emotionalComplexity: d(1, "One named feeling, honestly handled."),
      readerInference: d(1, "Almost everything is stated."),
      figurativeLanguage: d(1, "The occasional obvious comparison."),
      subplots: d(0, "One thread."),
      interaction: d(3, "Regular invitations to join in."),
      sensoryLanguage: d(2, "Rich and physical."),
    },
    structure: {
      minWords: 150,
      maxWords: 320,
      beats: 5,
      maxSentenceWords: 16,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 22,
      maxWordsPerPage: 45,
      targetSentencesPerPage: 2,
      maxFocalCharactersPerScene: 3,
      minPages: 8,
      maxPages: 16,
    },
    protagonist: {
      minAge: 4,
      maxAge: 6,
      guidance:
        "The hero should be about {{min}}–{{max}} years old — a touch older than the reader, which is who a preschooler wants to be.",
    },
    defaultCharacterAgeYears: 4,
    safety: {
      avoid: ["peril that lasts more than a page", "adults who are frightening rather than kind"],
      note: "Tension is welcome but must resolve warmly within a page or two, and the ending is unambiguously happy.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "conflict",
      "emotionalComplexity",
      "figurativeLanguage",
    ],
  },

  {
    id: "6-8",
    label: "6–8 years",
    caption: "Early readers",
    description: "Early readers: richer plot, longer paragraphs, real feelings.",
    minMonths: 72,
    maxMonths: 107,
    order: 920,
    enabled: false,
    aliases: [],
    readingModes: ["read-aloud", "with-help", "independent"],
    modes: {
      "read-aloud": {
        humanGuidance:
          "Richer story for listening: an adult reads while the child follows the pictures. Longer sentences and more descriptive language are fine.",
        storyGuidance:
          "Write for listening rather than solo reading. The adult carries the difficult words, so vocabulary can be richer and sentences a little longer. Include vivid description and natural dialogue, and polish the rhythm for reading aloud.",
      },
      "with-help": {
        humanGuidance:
          "Early reader with support: the child reads most words while an adult helps with harder vocabulary and longer sentences.",
        storyGuidance:
          "The child reads most of this with an adult nearby. Keep sentences mostly short and medium; when a rare word is worth using, make its meaning clear from context. Keep dialogue simple and clearly attributed.",
      },
      independent: {
        humanGuidance:
          "Confident early reader: the child reads on their own. Shorter sentences, familiar vocabulary, clear action on every page.",
        storyGuidance:
          "The child reads this alone, so nothing may stall them. Favour high-frequency vocabulary, introduce at most one new word per page with a strong context clue, and keep syntax straightforward with strong verbs and clear subjects.",
      },
    },
    sections: {
      language:
        "Two to four sentences per page. Mix sentence lengths so the prose has rhythm. Vocabulary can stretch, but a hard word should either be clear from context or worth the pause.",
      readAloud:
        "Even when the child reads alone, the prose should sound good. Read every line in your head — if it stumbles, rewrite it.",
      wordCraft:
        "Rich, not hard: richness is precision, voice and wit: exact verbs, specific nouns, fresh images, distinct dialogue and comic timing. Independent reading simplifies the decoding, not the craft; plain words can still be the exact words. Avoid stock phrases, stated morals and summary sentences that tell what a scene already showed.",
      repetition:
        "Running gags, repeated phrases and recurring structures still work, but as texture rather than as the spine of the book.",
      pageStructure:
        "One clear story beat per page, ending on a small hook or unanswered question wherever the plot allows.",
      storyStructure:
        "A real plot with a goal, obstacles and a resolution the hero brings about themselves. Adults may help but must not solve it for them.\n" +
        "Small mysteries, quests, friendship trouble and honest mistakes all suit this age.",
      interaction:
        "Direct address is largely gone. Involvement now comes from suspense, from clues the reader can piece together, and from wanting to know what happens.",
      visualStorytelling:
        "Pictures illuminate the moment rather than carrying the plot. Choose the single most dramatic or funniest beat on the page to illustrate.",
      recognition:
        "School, friendship, family change, animals, invention, fairness and owning up are the recognisable territory here.",
      sensory:
        "Concrete sensory detail makes a scene believable. Use it to ground the action, not to decorate it.",
      emotion:
        "Real stakes and real feelings are welcome. Embarrassment, unfairness, worry and pride all belong. The ending must leave the reader hopeful.\n" +
        "Avoid genuine horror and humiliation played for laughs.",
      humor:
        "Comic timing, running gags and a narrator who is in on the joke. Wordplay starts to land at this age.",
      pictureCraft:
        "The pictures enrich and play against the text: atmosphere, characterful detail, humour and small clues the reader can catch. Cinematic variety: wide establishing pictures, dramatic angles, close-ups at the emotional peaks, light and colour that carry the mood and the time of day. Settings with a real sense of place and texture; characters who act with their whole bodies. Never flat, centred, repeated compositions.",
      characterArt:
        "Distinct, readable character designs with clear costume identity and expressive faces. Scenes can hold more detail and more figures than at younger ages.",
      calibration:
        "Nearer six, keep sentences short and the plot single-stranded. Nearer eight, longer paragraphs, a light subplot and a genuine twist all become enjoyable.",
      qualityTest:
        "Per page: is it clear who wants what? Is there a reason to keep reading? Across the book: does the hero solve it, and did the reader have a fair chance to see it coming?",
    },
    dimensions: {
      textDensity: d(4, "Two to four sentences per page."),
      sentenceComplexity: d(2, "Mixed lengths, some subordinate clauses."),
      illustrationDependency: d(2, "Pictures support rather than carry."),
      repetition: d(1, "Texture only — running gags and refrains."),
      plotComplexity: d(4, "A goal, obstacles and an earned resolution."),
      castSize: d(4, "Several characters, clearly differentiated."),
      dialogue: d(3, "Frequent, with distinct voices."),
      conflict: d(3, "Real stakes, honestly felt."),
      emotionalComplexity: d(2, "Mixed feelings the reader can name."),
      readerInference: d(3, "Some things are shown, not told."),
      figurativeLanguage: d(3, "Comparisons and light imagery."),
      subplots: d(2, "One light secondary thread at most."),
      interaction: d(1, "Suspense rather than direct address."),
      sensoryLanguage: d(1, "Used to ground scenes."),
    },
    structure: {
      minWords: 300,
      maxWords: 600,
      beats: 7,
      maxSentenceWords: 22,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 48,
      maxWordsPerPage: 90,
      targetSentencesPerPage: 3,
      maxFocalCharactersPerScene: 4,
      minPages: 8,
      maxPages: 16,
    },
    protagonist: {
      minAge: 7,
      maxAge: 9,
      guidance:
        "The hero should be about {{min}}–{{max}} years old and solve the final problem themselves; adults may help but must not fix it for them.",
    },
    defaultCharacterAgeYears: 7,
    safety: {
      avoid: ["genuine horror or body horror", "humiliation as a punchline"],
      note: "Real stakes and real feelings are welcome; the ending must leave the reader hopeful.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "dialogue",
      "conflict",
      "readerInference",
    ],
  },

  {
    id: "9-12",
    label: "9–12 years",
    caption: "Chapter books",
    description: "Chapter-style storytelling with detailed scenes and real stakes.",
    minMonths: 108,
    maxMonths: 155,
    order: 930,
    enabled: false,
    aliases: [],
    readingModes: ["read-aloud", "with-help", "independent"],
    modes: {
      "read-aloud": {
        humanGuidance:
          "Family read-aloud or bedtime: richer language and longer passages — the adult reads while the child enjoys the art.",
        storyGuidance:
          "Write for listening by an adult. Sophisticated vocabulary and varied syntax are welcome, as are foreshadowing and interiority. Give dialogue personality and subtext, and pace it for reading aloud.",
      },
      "with-help": {
        humanGuidance:
          "Upper elementary reader with occasional help: engaging plot with mostly accessible language and some stretch vocabulary.",
        storyGuidance:
          "The reader manages most of this alone with occasional help on hard words. Mix sentence lengths, contextualise challenging vocabulary, and keep scene goals and emotional beats clear.",
      },
      independent: {
        humanGuidance:
          "Tween reads solo: chapter-book density with clear prose, strong hooks, and age-appropriate complexity.",
        storyGuidance:
          "Accessible but never dumbed down. Clear syntax, strong verbs, concrete description. Subplots and foreshadowing are fine when they are easy to follow page to page, and every character should sound like themselves.",
      },
    },
    sections: {
      language:
        "Three to six sentences per page. Vary syntax deliberately. Sophisticated vocabulary is fine when the sentence around it does the explaining.",
      readAloud:
        "Prose rhythm still matters, especially in dialogue and at chapter ends. Read the last line of every section aloud.",
      wordCraft:
        "Rich, not hard: literary prose (voice, subtext, precise imagery, varied rhythm) in language the reader can move through fluently. Never write down to this reader, and never decorate. Cut clichés, stated themes and summaries that repeat what a scene showed.",
      repetition:
        "Repetition is now a deliberate rhetorical device — a motif, a callback, a refrain that gains meaning — not a scaffold.",
      pageStructure:
        "Pages carry scenes rather than single beats. End sections on a revelation, a threat or a question.",
      storyStructure:
        "A real plot with genuine stakes and consequences the hero must live with. Foreshadow properly and pay off what you plant.\n" +
        "Subplots are welcome when they illuminate the main thread rather than competing with it.",
      interaction:
        "The reader is engaged through curiosity and inference, not invitation. Trust them to notice things.",
      visualStorytelling:
        "Illustrations are punctuation: choose the moments with the strongest visual charge and let the prose carry everything else.",
      recognition:
        "Identity, belonging, fairness, loyalty, rivalry and inherited history are what this age is actually thinking about.",
      sensory:
        "Specific, unexpected sensory detail is what makes a scene feel real. One precise detail beats three general ones.",
      emotion:
        "Difficulty, loss and moral complexity are all fine here. Let characters be wrong, and let being wrong cost something.\n" +
        "The ending must still offer hope or agency. No nihilism.",
      humor:
        "Dry, character-driven and never explained. Do not talk down.",
      pictureCraft:
        "The pictures punctuate a story carried mostly by the prose: show the most dramatic or most telling moment of the page, with a confident, cinematic camera and strong mood lighting. Detailed, believable settings and expressive, slightly more grown-up acting; fewer cute conventions, more atmosphere, tension and wit.",
      characterArt:
        "Naturalistic proportions and grounded costume detail. Faces should carry subtle emotion rather than broad expression.",
      calibration:
        "Nearer nine, keep the through-line single and the timeline linear. Nearer twelve, braided timelines, unreliable narration and genuine moral ambiguity all become available.",
      qualityTest:
        "Per scene: does someone want something, and is something in the way? Across the book: is every planted detail paid off, and does the ending change how the beginning reads?",
    },
    dimensions: {
      textDensity: d(6, "Three to six sentences per page."),
      sentenceComplexity: d(4, "Varied and deliberately complex."),
      illustrationDependency: d(0, "The prose carries the story."),
      repetition: d(0, "Only as a deliberate motif."),
      plotComplexity: d(5, "Layered, with real consequences."),
      castSize: d(5, "As many as the story earns."),
      dialogue: d(4, "Rich, with subtext."),
      conflict: d(4, "Significant, with lasting cost."),
      emotionalComplexity: d(3, "Nuanced and sometimes contradictory."),
      readerInference: d(5, "Much is implied rather than stated."),
      figurativeLanguage: d(4, "Used freely and precisely."),
      subplots: d(3, "Welcome when they serve the main thread."),
      interaction: d(0, "None — engagement comes from curiosity."),
      sensoryLanguage: d(0, "Whatever the scene needs."),
    },
    structure: {
      minWords: 450,
      maxWords: 900,
      beats: 9,
      maxSentenceWords: 30,
      plotRequired: true,
    },
    density: {
      targetWordsPerPage: 80,
      maxWordsPerPage: 140,
      targetSentencesPerPage: 5,
      maxFocalCharactersPerScene: 5,
      minPages: 8,
      maxPages: 16,
    },
    protagonist: {
      minAge: 10,
      maxAge: 13,
      guidance:
        "The hero should be about {{min}}–{{max}} years old, with agency over the plot and an inner life the reader can inhabit.",
    },
    defaultCharacterAgeYears: 11,
    safety: {
      avoid: ["self-harm or suicide", "substance use", "despairing or nihilistic endings"],
      note: "Difficulty, loss and moral complexity are fine at this age; the ending must still offer hope or agency.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "sentenceComplexity",
      "plotComplexity",
      "readerInference",
      "figurativeLanguage",
      "emotionalComplexity",
    ],
  },

  // The two month-level bands. They inherit the whole 0–2 brief and override
  // only what actually differs between a newborn and a walking toddler, which
  // is the point of `extendsId` — a second copy of the essay would drift.
  {
    id: "0-12m",
    label: "0–12 months",
    caption: "Baby's first book",
    description: "Sounds, faces and naming. Rhythm matters far more than plot.",
    minMonths: 0,
    maxMonths: 12,
    order: 940,
    enabled: false,
    aliases: [],
    extendsId: "0-2",
    readingModes: [],
    modes: {
      default: {
        humanGuidance: "Sounds, faces and naming — rhythm and recognition rather than story.",
        storyGuidance: "",
      },
    },
    sections: {
      storyStructure:
        "There does not need to be a plot. The strongest shapes at this age are naming sequences, sound patterns, greetings and goodnights, simple contrasts (big/small, loud/quiet, awake/asleep), and short repeating cycles.\n" +
        "If something does happen, it must be a single physical cause and effect the baby can see in the picture.",
      calibration:
        "This is the youngest band. Prioritise rhythm, sound, faces, naming, repetition, contrast and sensory language. Plot may be entirely absent, and that is a correct outcome rather than a shortfall.\n" +
        "Do not include questions the baby is expected to answer, sequences that depend on memory across several pages, or any humour that relies on knowing what is normal.",
      interaction:
        "Interaction at this age is the adult's: sounds to make, faces to pull, textures to mime, body parts to touch. Write lines the grown-up can perform, not instructions for the baby.",
    },
    dimensions: {
      textDensity: d(0, "A few words per page. Often a single sound or name."),
      plotComplexity: d(0, "No plot required at all."),
      interaction: d(5, "Almost every page offers something to do or say."),
      repetition: d(4, "Very high — the same shape, one element changing."),
      castSize: d(0, "One or two subjects in the whole book."),
      readerInference: d(0, "Nothing implied."),
      dialogue: d(0, "Single words at most."),
      conflict: d(0, "Essentially none."),
    },
    structure: {
      minWords: 20,
      maxWords: 70,
      beats: 2,
      maxSentenceWords: 6,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 3,
      maxWordsPerPage: 7,
      targetSentencesPerPage: 1,
      maxFocalCharactersPerScene: 1,
      minPages: 8,
      maxPages: 22,
    },
    protagonist: {
      minAge: 1,
      maxAge: 3,
      guidance:
        "The main subject should read as roughly {{min}}–{{max}} years old, or a friendly animal of that emotional age.",
    },
    defaultCharacterAgeYears: 2,
    safety: {
      avoid: [
        "separation from a caregiver that is not resolved immediately",
        "loud or frightening surprises",
        "sudden darkness or characters disappearing without returning",
      ],
      note: "Every page ends safe. Nothing is left unresolved across a page turn except a friendly, immediately answered question.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "repetition",
      "interaction",
      "sensoryLanguage",
      "illustrationDependency",
      "emotionalComplexity",
    ],
  },

  {
    id: "13-24m",
    label: "13–24 months",
    caption: "First words",
    description: "Routines, tiny problems and things to find, name and copy.",
    minMonths: 13,
    maxMonths: 24,
    order: 950,
    enabled: false,
    aliases: [],
    extendsId: "0-2",
    readingModes: [],
    modes: {
      default: {
        humanGuidance: "Routines, tiny problems and lots to point at, name and copy.",
        storyGuidance: "",
      },
    },
    sections: {
      storyStructure:
        "A very simple shape is now enjoyable: a familiar routine, a short journey, a search, a tiny problem with an immediate resolution, or an accumulation that grows one item per page.\n" +
        "Keep causality physical and visible. Motivation should never need explaining.",
      calibration:
        "This band is walking, pointing and starting to talk. Add simple questions, familiar routines, predictable sequences, tiny problems and resolutions, clear cause and effect, actions to imitate, and plenty to name or find.\n" +
        "Compared with the youngest band, a small amount of anticipation across a page turn is now a pleasure rather than a confusion.",
      interaction:
        "Ask the child to point, name, find, copy an action or make a sound. A repeated question the child can answer from the picture is one of the strongest devices at this age.\n" +
        "Keep it playful. Two or three invitations across the book beat one on every page.",
    },
    dimensions: {
      textDensity: d(1, "One short sentence or phrase per page."),
      plotComplexity: d(1, "A tiny problem with an immediate resolution."),
      interaction: d(5, "Frequent naming, finding and copying."),
      repetition: d(4, "A learnable pattern with one element changing."),
      castSize: d(1, "Up to three, one clearly dominant."),
      dialogue: d(1, "Single words and greetings."),
      conflict: d(1, "A momentary wobble at most."),
    },
    structure: {
      minWords: 45,
      maxWords: 110,
      beats: 3,
      maxSentenceWords: 8,
      plotRequired: false,
    },
    density: {
      targetWordsPerPage: 6,
      maxWordsPerPage: 11,
      targetSentencesPerPage: 1,
      maxFocalCharactersPerScene: 2,
      minPages: 8,
      maxPages: 20,
    },
    protagonist: {
      minAge: 2,
      maxAge: 3,
      guidance:
        "The main character should read as roughly {{min}}–{{max}} years old so the toddler recognises themselves.",
    },
    defaultCharacterAgeYears: 2,
    safety: {
      avoid: [
        "separation from a caregiver that is not resolved immediately",
        "loud or frightening surprises",
      ],
      note: "Any wobble is resolved on the very next page. The book ends calm and safe.",
    },
    evaluatedDimensionIds: [
      "textDensity",
      "repetition",
      "interaction",
      "plotComplexity",
      "sensoryLanguage",
      "emotionalComplexity",
    ],
  },
];

/**
 * The band used when an id resolves to nothing at all. The picture-book centre
 * of the range: the safest wrong answer for an unknown id, because it is the
 * one band whose contract is neither a board book nor a chapter book.
 */
export const FALLBACK_PROFILE_ID = "4-5";

export function defaultAudienceProfile(id: string): AudienceProfile | undefined {
  return DEFAULT_AUDIENCE_PROFILES.find((p) => p.id === id);
}
