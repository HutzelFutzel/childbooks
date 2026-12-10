/**
 * What a character on a page is: a person, or the family dog.
 *
 * The cast says it plainly ("Max, a dog"), but the story reading that made the
 * page's subjects only guesses, and a guess that misses leaves the dog with a
 * child's age, a child's height and an upright body. A page drawn from that is
 * told "Leo and Max are exactly the same height … none looks bigger or older",
 * and handed a size chart of two equal figures, so the model draws a second
 * boy whatever Max's reference sheet shows.
 *
 * So a picture is drawn with the cast's word for what each character is: the
 * kind is named in the prompt, and somebody who is not a person is never sized
 * or aged like one. Pure: anchors and the book's settings in, anchors out.
 */
import { briefOf, namedCast } from "../story/brief";
import { castKindOf, castKindPhrase } from "../story/castKinds";
import type { Anchor, BodyPlan, BookConfig, StoryCastMember } from "../types";
import { normalizeAnchorName } from "./anchorRefs";

const BIRD =
  /\b(?:bird|birdie|parrot|budgie|budgerigar|canary|owl|duck|duckling|goose|chicken|chick|hen|rooster|penguin|robin|sparrow|eagle|crow|raven|pigeon|dove|swan|flamingo|vogel|ente|huhn|eule|papagei|pinguin)\b/iu;
const SWIMMER = /\b(?:fish|goldfish|shark|whale|dolphin|octopus|jellyfish|seal|fisch|wal|delfin|krake)\b/iu;

/** The cast member an anchor is, by the link the cast keeps, else by name. */
export function castMemberOf(anchor: Pick<Anchor, "castId" | "name" | "aliasNames">, config: BookConfig): StoryCastMember | null {
  const cast = namedCast(briefOf(config));
  if (anchor.castId) {
    const linked = cast.find((member) => member.id === anchor.castId);
    if (linked) return linked;
  }
  const keys = new Set([anchor.name, ...(anchor.aliasNames ?? [])].map(normalizeAnchorName).filter(Boolean));
  return cast.find((member) => keys.has(normalizeAnchorName(member.name))) ?? null;
}

/** How an animal's body is built, from the cast's own word or its species. Undefined when it can't be told. */
export function bodyPlanOf(member: StoryCastMember): BodyPlan | undefined {
  if (member.bodyPlan) return member.bodyPlan;
  if (castKindOf(member) !== "animal") return undefined;
  const species = member.species ?? "";
  if (BIRD.test(species)) return "avian";
  if (SWIMMER.test(species)) return "aquatic";
  return "quadruped";
}

/** Four-legged animals a story names most, English and German. */
const FOUR_LEGS =
  /\b(?:dog|doggy|puppy|pup|hound|cat|kitty|kitten|horse|pony|foal|donkey|rabbit|bunny|hare|mouse|mice|rat|hamster|guinea\s+pig|squirrel|hedgehog|fox|wolf|bear|cub|lion|tiger|leopard|cheetah|elephant|giraffe|zebra|cow|calf|bull|pig|piglet|sheep|lamb|goat|deer|fawn|reindeer|moose|camel|llama|alpaca|kangaroo|koala|panda|raccoon|badger|otter|beaver|mole|frog|toad|lizard|gecko|turtle|tortoise|crocodile|alligator|dinosaur|monkey|gorilla|chimpanzee|sloth|hippo|hippopotamus|rhino|rhinoceros|hund|welpe|katze|k(?:ä|ae)tzchen|pferd|hase|kaninchen|maus|igel|fuchs|b(?:ä|ae)r|l(?:ö|oe)we|kuh|schwein|schaf|ziege|frosch|schildkr(?:ö|oe)te)\b/iu;
const SLITHERS = /\b(?:snake|serpent|worm|caterpillar|snail|slug|schlange|wurm|raupe|schnecke)\b/iu;
const TOY = /\b(?:toy|teddy|plush|plushie|stuffed|doll|puppet|kuscheltier|teddyb(?:ä|ae)r|puppe|spielzeug)\b/iu;
/** Words that make the subject a person, whatever animal the rest of the sentence names ("a boy with a dog"). */
const PERSON =
  /\b(?:human|person|people|boy|girl|child|kid|toddler|baby|man|woman|lady|gentleman|mother|mom|mum|father|dad|grandma|grandpa|grandmother|grandfather|sister|brother|aunt|uncle|teacher|doctor|nurse|king|queen|prince|princess|knight|pirate|wizard|witch|junge|m(?:ä|ae)dchen|mann|frau|mutter|vater|oma|opa)\b/iu;

/** Only the opening names the subject: "a girl who loves her dog" is a girl. */
function openingOf(description: string | undefined): string {
  return (description ?? "").trim().split(/[.;:]|,|\s(?:with|who|that|which|wearing|holding|carrying|named|called|mit|der|die|das)\s/iu)[0] ?? "";
}

/**
 * What a character the cast does not know is, from the first words of its description, which the
 * story reading writes as the kind of being ("A small brown frog with…"). Null for a person, or when
 * the opening says nothing an animal or a toy is.
 */
export function beingFromDescription(description: string | undefined): { phrase: string; bodyPlan?: BodyPlan } | null {
  const opening = openingOf(description);
  if (!opening || PERSON.test(opening)) return null;
  const toy = opening.match(TOY);
  if (toy) return { phrase: `a toy (${opening.trim().replace(/^(?:an?|the|ein|eine)\s+/iu, "")})` };
  const bird = opening.match(BIRD);
  if (bird) return { phrase: `a ${bird[0].toLowerCase()} (animal)`, bodyPlan: "avian" };
  const swims = opening.match(SWIMMER);
  if (swims) return { phrase: `a ${swims[0].toLowerCase()} (animal)`, bodyPlan: "aquatic" };
  const slithers = opening.match(SLITHERS);
  if (slithers) return { phrase: `a ${slithers[0].toLowerCase()} (animal)`, bodyPlan: "amorphous" };
  const walks = opening.match(FOUR_LEGS);
  if (walks) return { phrase: `a ${walks[0].toLowerCase()} (animal)`, bodyPlan: "quadruped" };
  return null;
}

/**
 * Whether a description is of another kind of being than the cast says this
 * member is: a person's look on the family cat ("An elderly human woman…"),
 * or a cat's on someone the cast calls a person. Such words belong to someone
 * else, and drawing them turns the cat into a grandma.
 *
 * Only the opening counts, as in {@link beingFromDescription}. A non-person
 * opening that also names its own species or an animal ("a cat dressed as a
 * pirate", "a princess doll") is that being in costume, not a person.
 */
export function describesOtherKind(
  member: Pick<StoryCastMember, "kind" | "bodyPlan" | "species">,
  description: string | undefined,
): boolean {
  const text = (description ?? "").trim();
  if (!text) return false;
  const kind = castKindOf(member);
  if (kind === "person") {
    // Older books have no kind: a teddy kept as an upright "person" keeps its words.
    return member.kind === "person" && beingFromDescription(text) !== null;
  }
  if (!opensAsPerson(text)) return false;
  const species = member.species?.trim().toLowerCase();
  return !(species && openingOf(text).toLowerCase().includes(species));
}

/** Whether a description opens as a person ("An elderly woman with…"), not as an animal or a toy in costume. */
export function opensAsPerson(description: string | undefined): boolean {
  const opening = openingOf(description);
  return PERSON.test(opening) && ![TOY, BIRD, SWIMMER, SLITHERS, FOUR_LEGS].some((being) => being.test(opening));
}

/** What a story-only character is, when the reading left its body out. Null for a cast member or a person. */
function storyBeing(anchor: Anchor, member: StoryCastMember | null) {
  if (member || anchor.bodyPlan) return null;
  return beingFromDescription(anchor.lookFromArt?.trim() || anchor.description);
}

/** "a dog (animal)", "a teddy bear (toy)": what a non-person character is, for the prompt. Empty for a person. */
export function beingPhrase(anchor: Anchor, config: BookConfig): string {
  if (anchor.type !== "character") return "";
  const member = castMemberOf(anchor, config);
  if (member) return castKindPhrase(member);
  return storyBeing(anchor, null)?.phrase ?? "";
}

/**
 * The page's anchors as the cast says they are: a character who is not a person
 * keeps no human age and no height guessed for a person, and an animal gets the
 * body its kind has, so the sizes the prompt states are never a child's.
 *
 * A character only the story has (the neighbour's cat) is read from its own
 * description when the reading left its body out: an animal or a toy that opens
 * the description is not aged like a child either.
 */
export function asCastSays(anchors: readonly Anchor[], config: BookConfig): Anchor[] {
  return anchors.map((anchor) => {
    if (anchor.type !== "character") return anchor;
    const member = castMemberOf(anchor, config);
    if (!member) {
      const being = storyBeing(anchor, null);
      if (!being) return anchor;
      // The reading's height came from the same description, so it is kept; only the age, a person's
      // measure of size, goes.
      const { ageYears: _age, ...rest } = anchor;
      return { ...rest, ...(being.bodyPlan ? { bodyPlan: being.bodyPlan } : {}) };
    }
    if (castKindOf(member) === "person") return anchor;
    const knewItsBody = Boolean(anchor.bodyPlan && anchor.bodyPlan !== "bipedal");
    const bodyPlan = knewItsBody ? anchor.bodyPlan : (bodyPlanOf(member) ?? anchor.bodyPlan);
    // An age is a person's measure of size: a five-year-old dog is not the size of a five-year-old boy.
    // A height the reading estimated is kept only when it already knew this was no upright person.
    const { ageYears: _age, heightCm, ...rest } = anchor;
    // Words read from the story can describe a dog without ever saying "dog": the kind goes first.
    const phrase = castKindPhrase(member);
    const species = member.species?.trim().toLowerCase() ?? "";
    const named = (text: string) => (species ? text.toLowerCase().includes(species) : text.toLowerCase().includes(phrase.toLowerCase()));
    const lead = (text: string) => (phrase && text.trim() && !named(text) ? `${upper(phrase)}. ${text.trim()}` : text);
    const look = anchor.lookFromArt?.trim();
    // A person's look read onto the cat is someone else's: the cat is drawn from its kind alone.
    const words = describesOtherKind(member, anchor.description) ? "" : anchor.description;
    return {
      ...rest,
      description: phrase && !words.trim() ? upper(phrase) : lead(words),
      ...(look ? { lookFromArt: lead(look) } : {}),
      ...(bodyPlan ? { bodyPlan } : {}),
      ...(knewItsBody && heightCm !== undefined ? { heightCm } : {}),
    };
  });
}

function upper(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
