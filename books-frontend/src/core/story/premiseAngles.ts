/**
 * Story angles: the different shapes a premise can take.
 *
 * Asked for "a story about friendship for Mia", a model returns the most likely
 * friendship story, and the next time the same one. Asking it for several
 * premises at once is not enough either: they drift back to the same shape
 * with different props. So code deals each premise a different angle (a plan
 * that goes wrong three times, an ordinary place hiding a small world, a
 * misunderstanding the reader sees through…) and the model has to find the
 * story that this child, this theme and this angle make together.
 *
 * Each angle is offered only on the bands whose plots can carry it: a baby
 * book has a pattern, not a twist; dramatic irony needs a reader who can hold
 * two views at once.
 */

export interface PremiseAngle {
  id: string;
  /** What the writer of the premise is asked to do with this angle. */
  brief: string;
  /** Age bands it suits (shipped and retired ids). */
  bands: readonly string[];
}

const BABY = ["0-11m", "12-23m", "0-2"];
const TODDLER = ["2y", "0-2"];
const PRESCHOOL = ["3y", "4-5", "3-5"];
const EARLY = ["6-7", "6-8"];
const OLDER = ["8-9", "10-12", "9-12"];
const FROM_PRESCHOOL = [...PRESCHOOL, ...EARLY, ...OLDER];
const FROM_FOUR = ["4-5", ...EARLY, ...OLDER];

export const PREMISE_ANGLES: readonly PremiseAngle[] = [
  { id: "where-is", bands: [...BABY, ...TODDLER], brief: "A gentle search: something or someone is looked for in a few places, with a surprise in the last one." },
  { id: "body-and-play", bands: [...BABY, ...TODDLER], brief: "A game with the body or a routine (toes, splashing, hiding, waving) that builds and ends in a cuddle or a laugh." },
  { id: "one-more", bands: [...BABY, ...TODDLER, "3y"], brief: "A cumulative pattern: one more thing (or friend, or sound) joins on every page until it is too many, and then one small thing changes everything." },
  { id: "everyday-big", bands: [...TODDLER, ...FROM_PRESCHOOL], brief: "Something small and everyday (a lost sock, a puddle, the last biscuit) becomes, for the hero, the most important thing in the world." },
  { id: "plan-goes-wrong", bands: [...TODDLER, ...FROM_PRESCHOOL], brief: "The hero has a plan; it goes wrong three times, each time in a funnier or bigger way, and the fourth try works because of what the failures taught." },
  { id: "secret-world", bands: FROM_PRESCHOOL, brief: "An ordinary place the child knows (under the bed, the back of a cupboard, a crack in the pavement) hides a small world with its own rules." },
  { id: "unlikely-friend", bands: FROM_PRESCHOOL, brief: "The hero befriends someone or something nobody expects (a grumpy neighbor, a snail, the wind, a lost robot), and each changes the other a little." },
  { id: "helper-helped", bands: FROM_PRESCHOOL, brief: "A reversal: the one who always needs help ends up helping the helper (the child rescues the grown-up, the smallest saves the biggest)." },
  { id: "what-if", bands: FROM_PRESCHOOL, brief: "One impossible thing happens (the house is a boat, the dog can talk, it rains jelly) and is taken completely seriously, with real consequences." },
  { id: "invention", bands: FROM_PRESCHOOL, brief: "The hero builds or invents something to solve a problem; it works, but not the way they meant." },
  { id: "countdown", bands: FROM_PRESCHOOL, brief: "Something has to happen before a deadline (before bedtime, before the bus, before the snow melts), and the clock is felt on every page." },
  { id: "lost-and-found", bands: FROM_PRESCHOOL, brief: "Something is lost; the search leads somewhere unexpected, and what is found is more than what was lost." },
  { id: "role-swap", bands: FROM_FOUR, brief: "For one day the hero is in someone else's shoes (the teacher, the cat, the baby, the giant) and finds out what that is really like." },
  { id: "misunderstanding", bands: FROM_FOUR, brief: "The hero misreads something, and the reader can see the truth before the hero does; the fun is in the gap, the warmth is in the moment it closes." },
  { id: "rule-breaker", bands: FROM_FOUR, brief: "There is a rule everyone follows (never go past the gate, the old tree is off limits, nobody talks to the night bus driver); the hero finds out why it exists." },
  { id: "quest-of-three", bands: FROM_FOUR, brief: "A journey with three encounters, each asking something different of the hero, the third the hardest, in the pattern of an old tale." },
  { id: "small-mystery", bands: [...EARLY, ...OLDER], brief: "A small mystery with fair clues the reader can follow (who keeps moving the garden gnome?), solved by the hero's own noticing." },
  { id: "two-voices", bands: [...EARLY, ...OLDER], brief: "Two characters who see the same events very differently, and the story is made of the space between them." },
];

/** The angles a band offers. Unknown bands get the ones for ages 4 to 5. */
export function premiseAnglesFor(ageRangeId: string): PremiseAngle[] {
  const own = PREMISE_ANGLES.filter((a) => a.bands.includes(ageRangeId));
  return own.length > 0 ? own : PREMISE_ANGLES.filter((a) => a.bands.includes("4-5"));
}

/**
 * `count` different angles for a band, dealt at random. Angles the family met
 * recently (`recent`, newest first) come only after the fresh ones, the most
 * recent last, so a family sees every shape before one returns.
 */
export function dealPremiseAngles(
  ageRangeId: string,
  count: number,
  random: () => number = Math.random,
  recent: readonly string[] = [],
): PremiseAngle[] {
  const pool = [...premiseAnglesFor(ageRangeId)];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const age = (angle: PremiseAngle) => {
    const index = recent.indexOf(angle.id);
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  // Stable: fresh angles keep their random order; used ones go oldest first.
  const ordered = pool.map((angle, index) => ({ angle, index })).sort((a, b) => age(b.angle) - age(a.angle) || a.index - b.index);
  return ordered.slice(0, Math.max(0, count)).map((entry) => entry.angle);
}
