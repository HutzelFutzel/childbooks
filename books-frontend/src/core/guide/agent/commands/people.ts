/** Skills for the people in the book and the places and things that get drawn. */
import { briefOf, namedCast, newCastMember } from "../../../story/brief";
import { CAST_GENDERS, type CastGender, type CastKind, type CastRelation, type CastRelationType, type Project, type StoryCastMember } from "../../../types";
import { CAST_KINDS, CAST_KIND_SPECS, castKindPhrase, isCastKind, isPerson, missingDetails } from "../../../story/castKinds";
import {
  CAST_RELATION_TYPES,
  relationChip,
  relationSentence,
  relationsOf,
  twinGroups,
  withRelation,
} from "../../../story/relations";
import { linkSameAge } from "../../sameAge";
import { changePersonAge } from "../../ageSync";
import { properName } from "../../nameText";
import { settleStatedAge, turningOf } from "../../turning";
import { cleanName, renameMentions, renamePersonEverywhere } from "../../rename";
import { normalizeAnchorName } from "../../../book/anchorRefs";
import { isMultiLanguage, languageName, nameIn, otherLanguagesOf } from "../../../book/bookLanguages";
import { withNameIn } from "../../../book/languageEdits";
import { namedBookLanguage } from "./languageArg";
import { manuscriptHash, withCastResolved } from "../../ownWords";
import {
  currentPortrait,
  lookDecided,
  lookSourceOf,
  looksToDecide,
  portraitStatus,
  withLooksDecided,
} from "../../portrait";
import { hasEarlier, pictureSubject } from "../../history";
import { asksForNewPicture, visualChange } from "../../redrawMode";
import { attachLook, joinLook } from "../../lookNotes";
import { withPendingLook, withoutPendingLook } from "../../pending";
import { authoringOf, withAuthoring } from "../../projectState";
import type { GuideTarget } from "../../target";
import { peopleWithoutPortrait } from "../requirements";
import { castOf, countMentions, foldName, resolveAnchor, resolveGroup, resolvePerson } from "../resolve";
import { storyOf } from "../../../book/pagePlan";
import type { CommandDef, CommandResult, Impact } from "../types";
import {
  whenAgeToSet,
  whenCast,
  whenEarlierPage,
  whenEarlierPortrait,
  whenNamedPerson,
  whenPlace,
  whenPortraitDrawn,
  whenPortraitsToDraw,
  whenSeveralPeople,
  whenUndescribed,
} from "./relevance";
import {
  arg,
  askFor,
  beat,
  formatAge,
  parseAge,
  personFrom,
  withCast,
  withMemberChanges,
  withPersonAsk,
  withRemovedName,
} from "./shared";
import { personChangeKey, withChanges } from "../../changeLog";

const MAX_CAST = 12;

function hasCurrentPortrait(project: Project, id: string): boolean {
  return portraitStatus(project, id) === "current";
}

/** Changing who someone is (age, role, look) leaves a drawn portrait out of date. */
function outdates(project: Project, member: StoryCastMember): Impact {
  return hasCurrentPortrait(project, member.id)
    ? { level: "reversible", effects: [{ kind: "outdatesPortraits", names: [member.name.trim()] }] }
    : { level: "none", effects: [] };
}

function withExtractionNames(project: Project): Project {
  const extraction = authoringOf(project).extraction;
  if (!extraction) return project;
  return withAuthoring(project, {
    extraction: {
      ...extraction,
      storyHash: manuscriptHash(project.config.storyText),
      names: namedCast(briefOf(project.config)).map((member) => member.name.trim()),
    },
  });
}

/** A look change before any portrait exists: it shapes the first drawing. */
function withLookNote(project: Project, member: StoryCastMember, look: string): Project {
  return withChanges(attachLook(project, member, look), [personChangeKey(member.id)], { kind: "look", text: look });
}

function lookChange(project: Project, member: StoryCastMember, change: string, restart = false): CommandResult {
  const name = member.name.trim();
  // Only how they should look is kept on the person: "Redraw Arthur" and "she
  // is 3" describe nothing to draw, and a request with no look left in it is
  // a request for a new picture.
  const noted = visualChange(change);
  const fresh = restart || asksForNewPicture(change) || !noted;
  if (!currentPortrait(project, member.id)) {
    if (!noted) return { kind: "noop", beat: beat("alreadyThat") };
    return {
      kind: "write",
      project: withLookNote(project, member, noted),
      beat: beat("lookNoted", { names: name }, { mustSay: [name] }),
      view: "cast",
    };
  }
  const next = withPersonAsk(
    noted
      ? withMemberChanges(project, member.id, { portraitNote: joinLook(member.portraitNote, noted, 400, [member.name, ...(member.aliases ?? [])]) })
      : project,
    member.id,
    "look",
  );
  return {
    kind: "write",
    project: next,
    beat: beat("redrawReady", undefined, { priority: "result" }),
    // The picture that is there is changed; a new one only when the reader asked for it.
    then: { kind: "redraw", castId: member.id, name, instruction: noted, ...(fresh ? { mode: "new" as const } : {}) },
    view: "cast",
  };
}

/**
 * One look said about a group ("we all have pale skin", "the twins are blond"):
 * written onto every person in it, each on their own plate. Pets, toys and creatures are not
 * people, so a skin tone or a haircut is not theirs. A portrait already drawn
 * keeps the look as its note and goes out of date, so the next drawing has it.
 */
function groupLookChange(project: Project, group: readonly StoryCastMember[], change: string): CommandResult {
  const noted = visualChange(change);
  const people = group.filter(isPerson);
  if (!noted || people.length === 0) return { kind: "noop", beat: beat("alreadyThat") };
  let next = project;
  for (const member of people) {
    const current = castOf(next).find((candidate) => candidate.id === member.id) ?? member;
    next = currentPortrait(next, current.id)
      ? withPersonAsk(
          withMemberChanges(next, current.id, {
            portraitNote: joinLook(current.portraitNote, noted, 400, [current.name, ...(current.aliases ?? [])]),
          }),
          current.id,
          "look",
        )
      : withLookNote(next, current, noted);
  }
  const names = people.map((member) => member.name.trim());
  return {
    kind: "write",
    project: withoutPendingLook(next, noted),
    beat: beat("lookNoted", { names: names.join(", ") }, { mustSay: names }),
    view: "cast",
  };
}

function isCastGender(value: string): value is CastGender {
  return (CAST_GENDERS as readonly string[]).includes(value);
}

function kindArg(args: Record<string, string>): { kind?: CastKind; species?: string } {
  const kind = arg(args, "kind").toLowerCase();
  const species = arg(args, "species").slice(0, 80);
  return { ...(isCastKind(kind) ? { kind } : {}), ...(species ? { species } : {}) };
}

/** The member fields a stated kind changes; empty when it's what they already are. */
function kindChanges(member: StoryCastMember, stated: { kind?: CastKind; species?: string }): Partial<StoryCastMember> {
  const changes: Partial<StoryCastMember> = {};
  if (stated.kind && stated.kind !== member.kind) changes.kind = stated.kind;
  const kind = stated.kind ?? member.kind;
  if (kind === "person") {
    if (member.species) changes.species = undefined;
  } else if (stated.species && stated.species !== member.species) {
    changes.species = stated.species;
  }
  return changes;
}

export const PEOPLE_COMMANDS: CommandDef[] = [
  {
    id: "addPerson",
    area: "people",
    motion: { kind: "structure", part: "cast" },
    suggest: [{ id: "addPerson", lead: true, relevant: whenCast }],
    summary:
      "Add a new character to the book: a person, a pet, a toy or a creature. Pass their kind, age, role and look only when the reader said them.",
    args: [
      { name: "name", kind: "text", required: true, hint: "the name, as written" },
      { name: "kind", kind: "choice", required: false, hint: "what they are; leave empty for a person", options: [...CAST_KINDS] },
      { name: "species", kind: "text", required: false, hint: "for an animal, toy or creature: which one, like 'dog' or 'teddy bear'" },
      { name: "age", kind: "age", required: false, hint: "age as a number of years COMPLETED, never rounded up, or 'N months'" },
      {
        name: "turning",
        kind: "age",
        required: false,
        hint: "only when the reader says the person is nearly that age, in any language: the age they are about to reach, with age set to the one before it",
      },
      { name: "role", kind: "text", required: false, hint: "who they are to the child, like 'big sister' or 'our dog'" },
      { name: "gender", kind: "choice", required: false, hint: "only when said (he/she, son/daughter, boy/girl); never from the name", options: [...CAST_GENDERS] },
      { name: "look", kind: "text", required: false, hint: "how they look, only if described" },
    ],
    examples: ["Add another character named Brian", "Put Grandma Rose in the book, she's 70", "Add our dog Max", "Her teddy Fluffy should be in it"],
    help: "Adds a character to the book: a person, a pet, a toy or a creature. I'll ask a person's age, or what kind of animal or toy it is, since the pictures need it.",
    requires: ["notLocked"],
    prepare: (args) => (args.id ? args : { ...args, id: newCastMember().id }),
    run: (project, args) => {
      const name = properName(arg(args, "name").slice(0, 60));
      if (!name) return askFor("name", "askName");
      const statedAge = arg(args, "age") ? parseAge(arg(args, "age")) : null;
      const turningStated = arg(args, "turning") ? parseAge(arg(args, "turning")) : null;
      // "Almost 3" is two years completed, kept with the 3 it was said with (`core/guide/turning.ts`).
      const settled = statedAge
        ? settleStatedAge({ ...statedAge, ...(turningStated?.age !== undefined ? { turning: turningStated.age } : {}) })
        : null;
      const age: Pick<StoryCastMember, "age" | "ageMonths" | "turning"> | null = settled ? { ...settled } : null;
      const role = arg(args, "role").slice(0, 80);
      const look = arg(args, "look").slice(0, 400);
      const kind = kindArg(args);
      const saidGender = arg(args, "gender").toLowerCase();
      const gender = isCastGender(saidGender) && kind.kind !== "animal" && kind.kind !== "toy" && kind.kind !== "creature" ? saidGender : undefined;
      const existing = castOf(project).find((member) => foldName(member.name) === foldName(name));
      if (existing) {
        const changes: Partial<StoryCastMember> = {
          ...(age ? age : {}),
          ...(role && role !== existing.role ? { role } : {}),
          ...(gender && gender !== existing.gender ? { gender } : {}),
          ...kindChanges(existing, kind),
        };
        if (Object.keys(changes).length === 0 && !look) return { kind: "noop", beat: beat("alreadyThat") };
        let next = Object.keys(changes).length > 0 ? withMemberChanges(project, existing.id, changes) : project;
        if (look) next = withLookNote(next, existing, look);
        return { kind: "write", project: next, beat: beat("done"), view: "cast" };
      }
      if (castOf(project).length >= MAX_CAST) {
        return { kind: "invalid", reason: `A book can have at most ${MAX_CAST} characters.`, say: true };
      }
      const member: StoryCastMember = {
        id: args.id || newCastMember().id,
        name,
        ...(kind.kind ? { kind: kind.kind } : {}),
        ...(kind.species && kind.kind !== "person" ? { species: kind.species } : {}),
        ...(age ?? {}),
        ...(role ? { role } : {}),
        ...(gender ? { gender } : {}),
        ...(look ? { appearance: look, lookSource: "describe" as const, appearanceFromStory: false as const } : {}),
      };
      let next = withCast(project, (cast) => [...cast.filter((m) => m.name.trim()), member]);
      next = withExtractionNames(withRemovedName(next, name, false));
      if (role) next = withPersonAsk(next, member.id, "role");
      if (look) next = withPersonAsk(next, member.id, "look");
      return {
        kind: "write",
        project: next,
        beat: beat("personAdded", { names: name }, { mustSay: [name], receipt: `Added: ${name}` }),
        view: "cast",
      };
    },
  },
  {
    id: "removePerson",
    area: "people",
    motion: { kind: "structure", part: "cast" },
    suggest: false, // removing someone is never a thing to nudge toward
    summary: "Take a person out of the book for good (the cast, the story and every page they are in). Not for taking someone out of one drawn picture: 'remove the boy on page 3' or 'remove that boy' with a spot marked is editPicture. Runs at once and Undo brings them back; if the story mentions them, the reader first chooses whether the story is rewritten.",
    args: [
      { name: "person", kind: "person", required: true, hint: "who to remove" },
      { name: "story", kind: "choice", required: false, hint: "never set this; the confirmation card sets it", options: ["rewrite", "keep"] },
    ],
    examples: ["Remove Brian", "Take Grandpa out of the book", "Leo shouldn't be in it"],
    help: "Takes someone out of the book. Their portrait is kept in the history, so undo brings them back. If the story mentions them, you choose whether I rewrite it.",
    requires: ["notLocked"],
    undoable: true,
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      if (found.kind !== "one") return { level: "reversible", effects: [] };
      const name = found.value.name.trim();
      const mentions = countMentions(storyOf(project), name);
      return {
        // Only a story that names them is a decision; otherwise Undo is the safety.
        level: mentions > 0 ? "destructive" : "reversible",
        effects: [
          { kind: "removesPerson", name, hasPortrait: Boolean(currentPortrait(project, found.value.id)) },
          ...(mentions > 0 ? [{ kind: "storyMentions" as const, name, count: mentions }] : []),
        ],
      };
    },
    choices: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      if (found.kind !== "one" || countMentions(storyOf(project), found.value.name.trim()) === 0) return null;
      return [
        { label: "rewriteWithout", args: { story: "rewrite" } },
        { label: "keepStoryAsIs", args: { story: "keep" } },
      ];
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const name = member.name.trim();
      const key = foldName(name);
      let next = withCastResolved(withCast(project, (cast) => cast.filter((m) => m.id !== member.id)));
      next = withRemovedName(next, name, true);
      if (next.anchors) {
        next = {
          ...next,
          anchors: next.anchors.map((anchor) =>
            anchor.type === "character" && [anchor.name, ...(anchor.aliasNames ?? [])].some((n) => foldName(n) === key)
              ? { ...anchor, include: false }
              : anchor,
          ),
        };
      }
      const rewrite = arg(args, "story") === "rewrite" && countMentions(storyOf(project), name) > 0;
      return {
        kind: "write",
        project: next,
        beat: beat("personRemoved", { names: name }, { mustSay: [name], receipt: `Removed: ${name}` }),
        ...(rewrite
          ? {
              then: {
                kind: "reviseStory" as const,
                instruction: `Remove ${name} from the story completely. Keep everything else as close to the original as possible.`,
              },
            }
          : {}),
        view: rewrite ? "story" : "cast",
      };
    },
  },
  {
    id: "renamePerson",
    area: "people",
    motion: { kind: "words", part: "person" },
    suggest: [{ id: "renamePerson", relevant: whenNamedPerson }],
    summary:
      "Give a person a new name everywhere: the cast, the story text, the page plan, the title and their portrait.",
    args: [
      { name: "person", kind: "person", required: true, hint: "the current name" },
      { name: "newName", kind: "text", required: true, hint: "the new name" },
      {
        name: "language",
        kind: "language",
        required: false,
        hint: "only when the reader names which of the book's languages the new name is for ('in the English, call her Grandma'); leave empty otherwise",
      },
    ],
    examples: ["Rename Arthur to Artie", "Call Brian 'Bri' instead", "Change Maya's name to Mia in the story too", "In the English, call Oma Grandma"],
    help: "Renames someone everywhere: in the cast, the story, the page plan and the title. Their portrait stays the same.",
    requires: ["notLocked", "storyIdle", "storyReviewed"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      const to = cleanName(arg(args, "newName"));
      if (found.kind !== "one" || !to) return { level: "reversible", effects: [] };
      const from = found.value.name.trim();
      const count = renameMentions(project, from);
      return { level: "reversible", effects: count > 0 ? [{ kind: "renamesInStory", from, to, count }] : [] };
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const to = cleanName(arg(args, "newName"));
      if (!to) return askFor("newName", "askNewName");
      // In one of the book's other languages only: that language's name, and its lines, change (a hand fix).
      const named = namedBookLanguage(project, arg(args, "language"));
      if (named.kind === "notInBook") return { kind: "invalid", reason: `This book isn't in ${named.said}.`, say: true };
      const anchor = project.anchors?.find(
        (candidate) => candidate.type === "character" && normalizeAnchorName(candidate.name) === normalizeAnchorName(member.name),
      );
      if (named.kind === "other") {
        if (!anchor) return { kind: "invalid", reason: `I can't find ${member.name} in the story's words yet.`, say: true };
        const was = nameIn(project.config, anchor, named.lang);
        const edit = withNameIn(project, anchor.id, named.lang, to);
        if (!edit.ok) return edit.reason === "already" ? { kind: "noop", beat: beat("alreadyThat") } : { kind: "invalid", reason: "That name could not be changed.", say: true };
        return {
          kind: "write",
          project: edit.project,
          beat: beat("personRenamed", { names: to }, { mustSay: [to], receipt: `${was} → ${to} (${named.name})` }),
          view: "cast",
          languageOnly: true,
        };
      }
      const renamed = renamePersonEverywhere(project, member.id, to);
      if ("refused" in renamed) {
        if (renamed.refused === "same") return { kind: "noop", beat: beat("alreadyThat") };
        if (renamed.refused === "taken") return { kind: "invalid", reason: `Someone called ${to} is already in the book.`, say: true };
        return { kind: "invalid", reason: "That person could not be renamed.", say: true };
      }
      const { from, title, subtitle } = renamed;
      // A language with its own name for them keeps it: a nickname may be meant for one language. Say so.
      const ownNames =
        anchor && isMultiLanguage(project.config)
          ? otherLanguagesOf(project.config).flatMap((lang) => {
              const own = project.config.languages?.names?.[lang]?.[anchor.id]?.trim();
              return own && own !== from ? [{ lang, own }] : [];
            })
          : [];
      const kept = ownNames.map(({ lang, own }) => `In ${languageName(lang)} it's still ${own}; say "in ${languageName(lang)}, call them …" to change it there.`).join(" ");
      return {
        kind: "write",
        project: renamed.project,
        beat: beat("personRenamed", { names: to }, { mustSay: [to], receipt: `${from} → ${to}`, ...(kept ? { text: `Done—it's ${to} now. ${kept}` } : {}) }),
        ...(title !== null || subtitle !== null
          ? { then: { kind: "coverText" as const, ...(title !== null ? { title } : {}), ...(subtitle !== null ? { subtitle } : {}) } }
          : {}),
        view: "cast",
      };
    },
  },
  {
    id: "setPersonAge",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: [{ id: "setAge", lead: true, relevant: whenAgeToSet }],
    summary:
      "Set or change how old a person is. When the story states a different age for them, the story is revised to match.",
    args: [
      { name: "person", kind: "person", required: true, hint: "whose age" },
      { name: "age", kind: "age", required: true, hint: "years COMPLETED as a number, never rounded up, or 'N months' for babies" },
      {
        name: "turning",
        kind: "age",
        required: false,
        hint: "only when the reader says the child is nearly that age, in any language: the age they are about to reach, with age set to the one before it (nearly 3 is age 2, turning 3)",
      },
    ],
    examples: ["Amanda is 2 years old", "Make Leo 5", "The baby is 9 months", "Aren is almost 3"],
    help: "Sets someone's age. The pictures follow it, and if the story says another age for them, I'll update the story too and you'll see each change before it lands.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return found.kind === "one" ? outdates(project, found.value) : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const name = member.name.trim();
      const stated = parseAge(arg(args, "age"));
      if (!stated) return askFor("age", "missingAges", [], { names: name });
      // "Almost 3" is two years completed, kept with the 3 it was said with (`core/guide/turning.ts`).
      const turningStated = arg(args, "turning") ? parseAge(arg(args, "turning")) : null;
      const settled = settleStatedAge({
        ...stated,
        ...(turningStated?.age !== undefined ? { turning: turningStated.age } : {}),
      });
      const age = { age: settled.age, ageMonths: settled.ageMonths };
      if (member.age === age.age && member.ageMonths === age.ageMonths && turningOf(member) === settled.turning) {
        return { kind: "noop", beat: beat("alreadyThat") };
      }
      const changed = changePersonAge(project, member.id, age);
      if (!changed) return { kind: "invalid", reason: "That person is not in the book.", say: true };
      let written = changed.project;
      if (settled.turning !== undefined) {
        for (const who of [name, ...changed.alongside]) {
          const person = resolvePerson(written, who);
          if (person.kind === "one") written = withMemberChanges(written, person.value.id, { turning: settled.turning });
        }
      }
      const shown = settled.turning !== undefined ? `almost ${settled.turning}` : formatAge(age);
      const receipt = [name, ...changed.alongside].map((who) => `${who}: ${shown}`).join(" · ");
      return {
        kind: "write",
        project: written,
        beat: beat(changed.revise ? "ageSetStory" : "ageSet", { names: name, n: shown }, { mustSay: [name], receipt }),
        ...(changed.revise ? { then: { kind: "reviseStory" as const, instruction: changed.revise } } : {}),
        view: "cast",
      };
    },
  },
  {
    id: "setPersonKind",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: false, // the character card asks when it needs to know
    summary:
      "Say what a character is: a person, an animal, a toy or a creature, and which one (a golden retriever, a teddy bear, a dragon).",
    args: [
      { name: "person", kind: "person", required: true, hint: "which character" },
      { name: "kind", kind: "choice", required: false, hint: "what they are", options: [...CAST_KINDS] },
      { name: "species", kind: "text", required: false, hint: "which animal, toy or creature, in the reader's words" },
    ],
    examples: ["Bello is a golden retriever", "Fluffy is her teddy bear", "Spark is a little dragon", "Grandpa Joe is a person"],
    help: "Tells me what a character is, so they're written and drawn as a dog, a teddy or a dragon rather than as a child.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return found.kind === "one" ? outdates(project, found.value) : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const name = member.name.trim();
      const stated = kindArg(args);
      const kind = stated.kind ?? (stated.species ? (member.kind && member.kind !== "person" ? member.kind : "animal") : undefined);
      if (!kind) {
        return askFor("kind", "missingKind", CAST_KINDS.map((id) => ({ id, label: CAST_KIND_SPECS[id].noun })), {
          names: name,
          what: "character",
        });
      }
      const changes = kindChanges(member, { kind, species: stated.species });
      if (Object.keys(changes).length === 0) return { kind: "noop", beat: beat("alreadyThat") };
      const next = { ...member, ...changes };
      if (missingDetails(next).includes("species")) {
        return {
          kind: "write",
          project: withMemberChanges(project, member.id, changes),
          beat: beat("missingKind", { names: name, what: CAST_KIND_SPECS[kind].noun }, { priority: "question", mustSay: [name] }),
          view: "cast",
        };
      }
      const what = kind === "person" ? "a person" : castKindPhrase(next);
      return {
        kind: "write",
        project: withMemberChanges(project, member.id, changes),
        beat: beat("kindSet", { names: name, what }, { mustSay: [name], receipt: `${name}: ${next.species ?? CAST_KIND_SPECS[kind].noun}` }),
        view: "cast",
      };
    },
  },
  {
    id: "setRelation",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: [{ id: "relatePeople", relevant: whenSeveralPeople }],
    summary:
      "Say how characters belong together: twins, siblings, friends, family, or a pet or toy and who it belongs to. For twins, whether they look alike.",
    args: [
      { name: "people", kind: "text", required: true, hint: "comma-separated names, two or more; for 'owner' the owner first" },
      { name: "type", kind: "choice", required: true, hint: "how they belong together", options: [...CAST_RELATION_TYPES] },
      { name: "lookAlike", kind: "choice", required: false, hint: "twins only, only when said", options: ["identical", "different"] },
      { name: "note", kind: "text", required: false, hint: "their own words, when the type alone doesn't say it" },
    ],
    examples: ["Myla and Shilo are twins", "They're identical twins", "Bello is Maya's dog", "Tom is her best friend"],
    help: "Remembers how characters belong together, so the story and the pictures keep it: twins stay twins, a dog stays with its owner.",
    requires: ["notLocked"],
    run: (project, args) => {
      const names = arg(args, "people")
        .split(/,| and | und | & /i)
        .map((name) => name.trim())
        .filter(Boolean);
      const ids: string[] = [];
      for (const name of names) {
        const found = resolvePerson(project, name);
        if (found.kind === "one" && !ids.includes(found.value.id)) ids.push(found.value.id);
      }
      const type = arg(args, "type") as CastRelationType;
      if (!(CAST_RELATION_TYPES as readonly string[]).includes(type)) {
        return { kind: "invalid", reason: `Unknown relation "${arg(args, "type")}".` };
      }
      if (ids.length < 2) {
        const known = castOf(project).map((member) => ({ id: member.name.trim(), label: member.name.trim() }));
        return askFor("people", "whichName", known);
      }
      const lookAlike = arg(args, "lookAlike");
      const note = arg(args, "note").slice(0, 120);
      const brief = briefOf(project.config);
      const relation: CastRelation = {
        ids,
        type,
        ...(note ? { label: note } : {}),
        ...(type === "twins" && (lookAlike === "identical" || lookAlike === "different") ? { lookAlike } : {}),
      };
      const nextBrief = withRelation(brief, relation);
      if (JSON.stringify(nextBrief.relations) === JSON.stringify(brief.relations)) {
        return { kind: "noop", beat: beat("alreadyThat") };
      }
      let next: Project = { ...project, config: { ...project.config, storyBrief: nextBrief } };
      if (type === "twins") next = linkSameAge(next, twinGroups(nextBrief)).project;
      const stored = relationsOf(nextBrief).find((item) => item.ids.join() === ids.join()) ?? relation;
      const sentence = relationSentence(nextBrief, stored);
      return {
        kind: "write",
        project: next,
        beat: beat("relationSet", { what: sentence }, { receipt: relationChip(nextBrief, stored) }),
        view: "cast",
      };
    },
  },
  {
    id: "setPersonGender",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: false,
    summary:
      "Say whether a person is a boy or a girl (a man or a woman), only as the reader said it: he/she, son/daughter, 'Aren is a boy'. Never from a name. Changing it redraws their portrait from scratch.",
    args: [
      { name: "person", kind: "person", required: true, hint: "who" },
      { name: "gender", kind: "choice", required: true, hint: "male for a boy or man, female for a girl or woman", options: [...CAST_GENDERS] },
    ],
    examples: ["Aren is a boy", "Amira is the girl", "Leo is my son"],
    help: "Tells me whether someone is a boy or a girl, so their portrait gets it right.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return found.kind === "one" ? outdates(project, found.value) : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const gender = arg(args, "gender").toLowerCase();
      if (!isCastGender(gender)) return { kind: "invalid", reason: `Unknown gender "${gender}".` };
      if (!isPerson(member)) return { kind: "noop", beat: beat("alreadyThat") };
      if (member.gender === gender) return { kind: "noop", beat: beat("alreadyThat") };
      const name = member.name.trim();
      return {
        kind: "write",
        project: withMemberChanges(project, member.id, { gender }),
        beat: beat("done", undefined, { receipt: `${name}: ${gender === "male" ? "boy" : "girl"}` }),
        view: "cast",
      };
    },
  },
  {
    id: "setPersonRole",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: false, // the character card asks once per person
    summary: "Say who a person is: their relationship or role (big sister, grandpa, our cat, best friend).",
    args: [
      { name: "person", kind: "person", required: true, hint: "who" },
      { name: "role", kind: "text", required: true, hint: "the role, in the reader's words" },
    ],
    examples: ["Brian is Amanda's big brother", "Rose is our neighbor", "Max is our dog"],
    help: "Tells me who someone is, so the story and pictures get them right.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return found.kind === "one" ? outdates(project, found.value) : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const { member } = picked;
      const role = arg(args, "role").slice(0, 80);
      if (!role) return askFor("role", "askPersonDetail", [], { names: member.name.trim() });
      if ((member.role ?? "").trim() === role) return { kind: "noop", beat: beat("alreadyThat") };
      return {
        kind: "write",
        project: withPersonAsk(withMemberChanges(project, member.id, { role }), member.id, "role"),
        beat: beat("done", undefined, { receipt: `${member.name.trim()}: ${role}` }),
        view: "cast",
      };
    },
  },
  {
    id: "describePerson",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: [{ id: "describePerson", relevant: whenUndescribed }],
    summary:
      "Describe how a person looks (hair, skin tone, glasses, clothes) before or instead of a photo. If a portrait is already drawn, use editPersonLook. When the reader says a look for everybody ('we all have pale skin', 'the whole family is blond'), call this once with person 'everyone'; for the twins, person 'the twins'; for other named people, once per person, each with their own look.",
    args: [
      { name: "person", kind: "person", required: true, hint: "who; 'everyone' when the look is said for all the people in the book" },
      { name: "look", kind: "text", required: true, hint: "the description, in the reader's words" },
    ],
    examples: ["Amanda has curly red hair and freckles", "Brian wears glasses", "Max is a small black poodle", "We all have pale skin"],
    help: "Tells me how someone looks, so their portrait matches.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return found.kind === "one" ? outdates(project, found.value) : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const wanted = arg(args, "person");
      // "We all have pale skin", "the twins are blond": the group's look, never held for a person called "we".
      const group = wanted && resolvePerson(project, wanted).kind === "none" ? resolveGroup(project, wanted) : null;
      if (group) return groupLookChange(project, group, arg(args, "look").slice(0, 400));
      const heldLook = wanted ? visualChange(arg(args, "look").slice(0, 400)) : "";
      // Said about somebody who is not in the book: held for them, never refused and never given to
      // someone else. It is attached as soon as exactly one person answers to the words used.
      if (heldLook && resolvePerson(project, wanted).kind === "none") {
        return {
          kind: "write",
          project: withPendingLook(project, wanted, heldLook),
          beat: beat("lookPending", { what: heldLook }),
        };
      }
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const look = arg(args, "look").slice(0, 400);
      if (!look) {
        const name = picked.member.name.trim();
        return {
          kind: "write",
          project: withAuthoring(project, { lookFocus: `${picked.member.id}:describe` }),
          beat: beat("lookChoose", { names: name }, { mustSay: [name] }),
        };
      }
      const changed = lookChange(project, picked.member, look);
      return changed.kind === "write" ? { ...changed, project: withoutPendingLook(changed.project, look) } : changed;
    },
  },
  {
    id: "choosePersonLook",
    area: "people",
    motion: { kind: "choice", part: "person" },
    suggest: false, // the looks card offers the choices
    summary:
      "Say where someone's look comes from before their portrait: a photo, a drawing, a description, or let the story decide. " +
      "Leave person empty with 'story' to let the story decide for everyone. For an actual description, use describePerson.",
    args: [
      { name: "person", kind: "person", required: false, hint: "who; empty with source 'story' means everyone" },
      { name: "source", kind: "choice", required: true, hint: "where the look comes from", options: ["photo", "drawing", "describe", "story"] },
    ],
    examples: ["I have a photo of Amanda", "I'd like to use my son's drawing of Leo", "Just make them all up from the story"],
    help: "Chooses where someone's look comes from: a photo, a drawing, your own description, or the story. Photos and drawings are added with the button I show.",
    requires: ["notLocked", "hasCast", "storyAccepted"],
    run: (project, args) => {
      const source = arg(args, "source");
      if (source === "story" && !arg(args, "person")) {
        const open = looksToDecide(project);
        if (open.length === 0) return { kind: "noop", beat: beat("alreadyThat") };
        return { kind: "write", project: withLooksDecided(project, open.map((m) => m.id)), beat: beat("looksFromStory") };
      }
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const member = picked.member;
      const name = member.name.trim();
      if (lookDecided(project, member)) {
        return { kind: "noop", beat: beat("lookOnPlate", { names: name }, { mustSay: [name] }) };
      }
      if (source === "story") {
        return { kind: "write", project: withLooksDecided(project, [member.id]), beat: beat("lookFromStory", { names: name }, { mustSay: [name] }) };
      }
      if (source !== "photo" && source !== "drawing" && source !== "describe") {
        return { kind: "invalid", reason: `Unknown look source "${source}".` };
      }
      return {
        kind: "write",
        project: withAuthoring(project, { lookFocus: `${member.id}:${source}` }),
        beat: beat("lookChoose", { names: name }, { mustSay: [name] }),
      };
    },
  },
  {
    id: "editPersonLook",
    area: "people",
    motion: { kind: "picture", part: "portrait" },
    suggest: [{ id: "editPortrait", relevant: whenPortraitDrawn }],
    summary:
      "Change someone's drawn portrait ('make Amanda's hair darker', 'give Leo glasses'). Changes the portrait that is drawn (only the change; the person stays the same) and keeps the old one in the history. Set mode 'new' to start over, when the reader only says to redraw or retry, and after their age or what they are changed. 'change' holds only how they should look: an age goes to setPersonAge first, never in here. When the same change is asked for several people ('make Aren and Amira blonde'), call this once per person; they are drawn together.",
    args: [
      { name: "person", kind: "person", required: true, hint: "whose portrait" },
      { name: "change", kind: "text", required: true, hint: "the change, in the reader's words" },
      {
        name: "mode",
        kind: "choice",
        required: false,
        hint: "'new' when the reader asks to start over, redraw or retry with no other change, or wants a completely different picture; otherwise leave empty so the drawn portrait is changed",
        options: ["edit", "new"],
      },
    ],
    examples: ["Make Amanda's hair darker", "Give Leo glasses", "Brian should look a bit older"],
    help: "Changes someone's portrait. I change the portrait that is there, so the person stays the same and only your change is made. You see the price first unless it's small, and the old version stays in the history.",
    requires: ["notLocked"],
    paid: true,
    // "Make Aren and Amira blonde" is two calls and one batch of portraits.
    batchable: true,
    run: (project, args) => {
      const picked = personFrom(project, args);
      if ("result" in picked) return picked.result;
      const change = arg(args, "change").slice(0, 400);
      if (!change) return askFor("change", "askWhatChange");
      return lookChange(project, picked.member, change, arg(args, "mode") === "new");
    },
  },
  {
    id: "drawPortraits",
    area: "generation",
    motion: { kind: "picture", part: "portrait" },
    suggest: [{ id: "drawPortraits", views: ["cast"], lead: true, relevant: whenPortraitsToDraw }],
    summary: "Draw the portraits of the people in the book (everyone missing one, or the people named). Shows the paid button.",
    args: [
      { name: "people", kind: "text", required: false, hint: "comma-separated names, or empty for everyone missing a portrait" },
    ],
    examples: ["Draw everyone", "Make the portraits", "Draw Amanda"],
    help: "Draws the people in the book in the chosen look. You see the price on the button before anything starts.",
    requires: ["notLocked", "hasCast", "storyAccepted", "castAges", "styleChosen"],
    paid: true,
    run: (project, args) => {
      const unresolved = authoringOf(project).extraction?.unresolved ?? [];
      if (unresolved.length > 0) {
        return { kind: "blocked", remedy: { requirement: "hasCast", what: "a quick look at a few names first.", view: "cast" } };
      }
      const wanted = arg(args, "people")
        .split(/,| and | und /i)
        .map((name) => name.trim())
        .filter(Boolean);
      const missing = peopleWithoutPortrait(project);
      let targets = missing;
      if (wanted.length > 0) {
        const picked: { id: string; name: string }[] = [];
        for (const name of wanted) {
          const found = resolvePerson(project, name);
          if (found.kind === "one") picked.push({ id: found.value.id, name: found.value.name.trim() });
        }
        targets = picked.filter((m) => missing.some((x) => x.id === m.id));
        if (picked.length > 0 && targets.length === 0) return { kind: "noop", beat: beat("alreadyThat") };
      }
      if (targets.length === 0) return { kind: "noop", beat: beat("alreadyThat") };
      return {
        kind: "effect",
        effect: { kind: "portraits", castIds: targets.map((m) => m.id) },
        beat: beat("quoteReady"),
      };
    },
  },
  {
    id: "restorePicture",
    area: "people",
    motion: { kind: "picture", part: "art" },
    suggest: [
      { id: "earlierPortrait", views: ["cast"], relevant: whenEarlierPortrait },
      { id: "earlierPage", views: ["pages"], relevant: whenEarlierPage },
    ],
    summary:
      "Go back to an earlier picture of a person, a page or the cover ('I liked the old one better', 'go back to the earlier portrait'). " +
      "Every redraw is kept, so this is free and draws nothing. Leave person empty for the selected picture.",
    args: [
      { name: "person", kind: "person", required: false, hint: "whose portrait; empty for the selected page, cover or person" },
    ],
    examples: ["Go back to the earlier picture", "I liked Amanda's old portrait better", "Bring back the previous version"],
    help: "Takes a picture back to an earlier version. Every redraw is kept, so nothing is lost, and going back is free. You can also step through them with the arrows on the picture.",
    requires: [],
    run: (project, args, ctx) => {
      const wanted = arg(args, "person");
      let target: GuideTarget | null = null;
      if (wanted) {
        const found = resolvePerson(project, wanted);
        if (found.kind === "one") target = { kind: "person", castId: found.value.id, name: found.value.name.trim() };
      }
      if (!target && ctx.chip) target = ctx.chip;
      if (!target) {
        const options = castOf(project)
          .filter((m) => hasEarlier(project, { kind: "person", castId: m.id, name: m.name.trim() }))
          .map((m) => ({ id: m.name.trim(), label: m.name.trim() }));
        if (options.length === 1) {
          const only = castOf(project).find((m) => m.name.trim() === options[0]!.id)!;
          target = { kind: "person", castId: only.id, name: only.name.trim() };
        } else if (options.length > 1) {
          return askFor("person", "whichName", options);
        } else {
          return { kind: "noop", beat: beat("noEarlierPicture") };
        }
      }
      if (!hasEarlier(project, target)) return { kind: "noop", beat: beat("noEarlierPicture") };
      const subject = pictureSubject(target);
      return {
        kind: "effect",
        effect: { kind: "picture", target, delta: -1 },
        beat: beat("pictureBack", { names: subject }, target.kind === "person" ? { mustSay: [subject] } : {}),
        };
    },
  },
  {
    id: "confirmCast",
    area: "people",
    motion: { kind: "choice", part: "cast" },
    suggest: false, // the characters card has the button
    summary: "The reader says the list of people is right (after the guide found names in their story).",
    args: [],
    examples: ["Yes, that's everyone", "The names are right"],
    help: "Confirms the people I found in your story.",
    requires: ["notLocked", "hasCast"],
    run: (project) => {
      if ((authoringOf(project).extraction?.unresolved ?? []).length === 0) {
        return { kind: "noop", beat: beat("castConfirmed") };
      }
      return { kind: "write", project: withCastResolved(project), beat: beat("castConfirmed") };
    },
  },
  {
    id: "deletePhoto",
    area: "people",
    motion: { kind: "fact", part: "person" },
    suggest: false, // deleting a photo is never a thing to nudge toward
    summary: "Delete the photo uploaded for a person. Permanent; always confirmed.",
    args: [{ name: "person", kind: "person", required: true, hint: "whose photo" }],
    examples: ["Delete Amanda's photo", "Remove the photo I uploaded"],
    help: "Deletes a photo you uploaded. This can't be undone, but finished portraits stay.",
    requires: [],
    alwaysConfirm: true,
    impact: (project, args) => {
      const found = resolvePerson(project, arg(args, "person"));
      return {
        level: "irreversible",
        effects: found.kind === "one" ? [{ kind: "deletesPhoto", name: found.value.name.trim() }] : [],
      };
    },
    run: (project, args) => {
      const withPhoto = castOf(project).filter((member) => member.likenessPhoto);
      const picked = arg(args, "person")
        ? personFrom(project, args)
        : withPhoto.length === 1
          ? { member: withPhoto[0]! }
          : personFrom(project, args);
      if ("result" in picked) return picked.result;
      if (!picked.member.likenessPhoto) {
        return { kind: "invalid", reason: `${picked.member.name.trim()} has no photo.`, say: true };
      }
      return { kind: "effect", effect: { kind: "deletePhoto", castId: picked.member.id }, beat: beat("photoDeleted") };
    },
  },
  {
    id: "describeAnchor",
    area: "places",
    motion: { kind: "fact", part: "place" },
    suggest: [{ id: "describePlace", relevant: whenPlace }],
    summary: "Describe how a place or object in the story should look ('the house is blue with a red door').",
    args: [
      { name: "anchor", kind: "anchor", required: true, hint: "the place or object's name" },
      { name: "description", kind: "text", required: true, hint: "how it looks, in the reader's words" },
    ],
    examples: ["The house should be blue with a red door", "Make the treehouse bigger"],
    help: "Tells me how a place or thing in the story looks, so every page draws it the same way.",
    requires: ["notLocked"],
    run: (project, args) => {
      const found = resolveAnchor(project, arg(args, "anchor"));
      if (found.kind === "none") return { kind: "invalid", reason: `No place or thing called ${arg(args, "anchor")}.`, say: true };
      if (found.kind === "many") {
        return askFor("anchor", "askWhich", found.values.map((a) => ({ id: a.name, label: a.name })));
      }
      const description = arg(args, "description").slice(0, 600);
      if (!description) return askFor("description", "askWhatChange");
      const anchor = found.value;
      return {
        kind: "write",
        project: {
          ...project,
          anchors: (project.anchors ?? []).map((a) =>
            a.id === anchor.id
              ? { ...a, description, descriptionUserEdited: true, mode: "describe" as const, userGuidance: description }
              : a,
          ),
        },
        beat: beat("done", undefined, { receipt: `${anchor.name}: ${description.slice(0, 60)}` }),
      };
    },
  },
  {
    id: "excludeAnchor",
    area: "places",
    motion: { kind: "fact", part: "place" },
    suggest: false, // too rare to suggest
    summary: "Stop (or start again) drawing a separate reference for a place or object.",
    args: [
      { name: "anchor", kind: "anchor", required: true, hint: "the place or object's name" },
      { name: "include", kind: "choice", required: false, hint: "'no' to stop drawing it (default), 'yes' to draw it again", options: ["no", "yes"] },
    ],
    examples: ["Don't draw the kitchen separately", "Leave out the car"],
    help: "Leaves a place or thing out of the reference drawings. You can bring it back.",
    requires: ["notLocked"],
    impact: (project, args) => {
      const found = resolveAnchor(project, arg(args, "anchor"));
      return found.kind === "one" && arg(args, "include") !== "yes"
        ? { level: "reversible", effects: [{ kind: "removesPlace", name: found.value.name }] }
        : { level: "none", effects: [] };
    },
    run: (project, args) => {
      const found = resolveAnchor(project, arg(args, "anchor"));
      if (found.kind === "none") return { kind: "invalid", reason: `No place or thing called ${arg(args, "anchor")}.`, say: true };
      if (found.kind === "many") {
        return askFor("anchor", "askWhich", found.values.map((a) => ({ id: a.name, label: a.name })));
      }
      const include = arg(args, "include") === "yes";
      if (found.value.include === include) return { kind: "noop", beat: beat("alreadyThat") };
      return {
        kind: "write",
        project: {
          ...project,
          anchors: (project.anchors ?? []).map((a) => (a.id === found.value.id ? { ...a, include } : a)),
        },
        beat: include ? beat("done") : beat("placeExcluded", { names: found.value.name }, { mustSay: [found.value.name] }),
      };
    },
  },
];
