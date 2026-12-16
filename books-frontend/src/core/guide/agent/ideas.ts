/**
 * Suggestions: what the chat can do next, for this book, right now.
 *
 * Nothing is listed here by hand. Every skill declares its own suggestions
 * (`CommandDef.suggest`, or `false` on purpose), so adding, changing or turning
 * off a skill changes what is suggested with no second list to keep in step.
 * A suggestion shows only while its skill is on and its requirements are met,
 * so it never leads to "that needs something first". Its text is localized
 * (`guide.ideas.<id>`), and the invariants fail when a suggestion has none.
 *
 * The open tab decides what shows. A skill's `area` says which tab it belongs
 * to (people on Characters, style on Look, and so on), and a suggestion shows
 * on its own tab; the few that name no tab show everywhere. The menu beside
 * the composer lists the rest under "elsewhere". A tap on an `instant`
 * suggestion runs it, because its result is reviewed or advisory anyway; any
 * other tap fills the composer so the reader can finish the sentence.
 *
 * One suggestion leads when the book has a next step: the first thing
 * `drawBook` is still waiting on, followed through the remedy chain to a skill
 * that can run now, or an advisory offer a skill makes itself (such as reading
 * a story nobody has checked). It is shown once per state of the book and can
 * be set aside.
 */
import type { GuideAgentConfig } from "../../config/guideAgent";
import { isSkillEnabled } from "../../config/guideAgent";
import type { Project } from "../../types";
import { bookVisible, type BookViewId } from "../journey";
import { authoringOf } from "../projectState";
import { portraitStatus } from "../portrait";
import type { GuideMessage } from "../session";
import { GUIDE_COMMAND_IDS, type GuideCommandId } from "./ids";
import { GUIDE_COMMANDS } from "./registry";
import { firstUnmet } from "./requirements";
import { castOf } from "./resolve";
import { whenStory } from "./commands/relevance";
import { QUESTION_EXAMPLES, questionExampleId, type GuideQuestionId } from "../questions";
import { GUIDE_IDEA_GROUPS, type CommandArea, type CommandIdea, type GuideIdeaGroup, type IdeaVars } from "./types";

export { GUIDE_IDEA_GROUPS };
export type { GuideIdeaGroup };

/** The id of a suggestion, which is also the key of its text in `guide.ideas`. */
export type GuideIdeaId = string;

export interface GuideIdea {
  id: GuideIdeaId;
  /** The skill this demonstrates; null for questions. */
  command: GuideCommandId | null;
  group: GuideIdeaGroup;
  vars?: IdeaVars;
  /** A tap runs it, instead of filling the composer. */
  instant?: boolean;
  /** Acts on the marked passage, so it must never run without one. */
  marked?: boolean;
  /** The one thing the book suggests right now, led by the chips. */
  next?: boolean;
  /** Set with `next`: what to record so setting the offer aside lasts for this state only. */
  dismissKey?: string;
  /** Belongs to another tab: only the menu lists it. */
  elsewhere?: boolean;
}

/** Where each area of skills lives. An empty list is every tab. */
const AREA_VIEWS: Record<CommandArea, readonly BookViewId[]> = {
  path: [],
  book: ["pages"],
  design: ["pages"],
  pictures: ["pages"],
  pages: ["pages"],
  story: ["story"],
  people: ["cast"],
  places: ["cast"],
  style: ["style"],
  generation: [],
  account: [],
  conversation: [],
};

const AREA_GROUPS: Record<CommandArea, GuideIdeaGroup> = {
  path: "help",
  book: "book",
  design: "book",
  pictures: "book",
  pages: "book",
  story: "story",
  people: "people",
  places: "people",
  style: "book",
  generation: "book",
  account: "help",
  conversation: "help",
};

interface IdeaSource extends CommandIdea {
  command: GuideCommandId | null;
  group: GuideIdeaGroup;
  views: readonly BookViewId[];
  /** The tabs its skill's area belongs to: a suggestion on a tab it merely visits comes after these. */
  home: readonly BookViewId[];
}

/** Questions the guide answers, which no skill covers. */
const ANSWER_IDEAS: readonly CommandIdea[] = [
  { id: "storyHelp", group: "help", views: ["story"], instant: true, relevant: whenStory },
  { id: "whatHappensNext", group: "help", views: [], instant: true, duringDrawing: true },
  {
    id: "whatAreSparks",
    group: "help",
    views: ["cast"],
    relevant: (p) => (castOf(p).length > 0 && castOf(p).every((m) => portraitStatus(p, m.id) === "none") ? {} : null),
  },
];

function buildSources(): IdeaSource[] {
  const out: IdeaSource[] = [];
  for (const id of GUIDE_COMMAND_IDS) {
    const def = GUIDE_COMMANDS[id];
    if (!def || def.suggest === false) continue;
    for (const idea of def.suggest) {
      out.push({
        ...idea,
        command: id,
        group: idea.group ?? AREA_GROUPS[def.area],
        views: idea.views ?? AREA_VIEWS[def.area],
        home: AREA_VIEWS[def.area],
      });
    }
  }
  for (const idea of ANSWER_IDEAS) {
    const views = idea.views ?? [];
    out.push({ ...idea, command: null, group: idea.group ?? "help", views, home: views });
  }
  return out;
}

const SOURCES: readonly IdeaSource[] = buildSources();

/** Every suggestion the app can make, for the admin list and the invariants. */
export const GUIDE_IDEA_IDS: readonly GuideIdeaId[] = SOURCES.map((source) => source.id);

interface IdeaContext {
  guest: boolean;
  view?: BookViewId | null;
  marked?: boolean;
}

interface Eligible {
  idea: GuideIdea;
  source: IdeaSource;
  /** Belongs to the open tab by name, not only because it names none. */
  onTab: boolean;
}

/** Every suggestion that applies to this book right now, the open tab's first. */
function eligibleIdeas(
  project: Project,
  config: GuideAgentConfig,
  ctx: IdeaContext,
  options: { used?: Readonly<Record<string, number>>; elsewhere?: boolean } = {},
): Eligible[] {
  if (!config.enabled || !config.ideas.enabled) return [];
  // Once the pages have started almost nothing can change; only what is still worth saying shows.
  const locked = Boolean(authoringOf(project).lockedAt);
  const view = ctx.view ?? null;
  const marked = ctx.marked === true && view === "story";
  // A marked passage narrows the suggestions to what can be done to it; without
  // one, suggestions about a marked passage have nothing to act on and stay hidden.
  // Before there is a book (the reader has only just chosen how to begin) there is
  // nothing to change: the one open thing is the question the guide asked, and what
  // helps is how to answer it. Only ideas that make sense with no book are offered.
  const started = bookVisible(project);
  const pool = SOURCES.filter(
    (source) =>
      Boolean(source.marked) === marked &&
      (!locked || source.duringDrawing === true) &&
      (started || source.beforeBook === true),
  );
  const named = (source: IdeaSource) => view !== null && source.views.includes(view);
  const native = (source: IdeaSource) => view !== null && source.home.includes(view);
  const here = (source: IdeaSource) => view === null || source.views.length === 0 || source.views.includes(view);
  // The open tab's suggestions lead, then what the reader has tried least. The
  // sort is stable, so within a group the skills' own order holds.
  const ordered = pool
    .filter((source) => here(source) || options.elsewhere)
    .sort(
      (a, b) =>
        Number(named(b)) - Number(named(a)) ||
        Number(native(b)) - Number(native(a)) ||
        Number(here(b)) - Number(here(a)) ||
        (options.used?.[a.id] ?? 0) - (options.used?.[b.id] ?? 0) ||
        GUIDE_IDEA_GROUPS.indexOf(a.group) - GUIDE_IDEA_GROUPS.indexOf(b.group),
    );
  const out: Eligible[] = [];
  for (const source of ordered) {
    if (config.ideas.disabled.includes(source.id)) continue;
    if (source.command) {
      if (!isSkillEnabled(config, source.command)) continue;
      if (firstUnmet(project, GUIDE_COMMANDS[source.command].requires, ctx)) continue;
    } else if (!config.answers.enabled) {
      continue;
    }
    const vars = source.relevant ? source.relevant(project) : {};
    if (!vars) continue;
    out.push({
      source,
      onTab: named(source),
      idea: {
        id: source.id,
        command: source.command,
        group: source.group,
        ...(vars.name || vars.language ? { vars } : {}),
        ...(source.instant ? { instant: true } : {}),
        ...(source.marked ? { marked: true } : {}),
        ...(here(source) ? {} : { elsewhere: true }),
      },
    });
  }
  return out;
}

export interface QuestionExample {
  /** What a tap is counted under. */
  id: string;
  /** The text's key under `guide.examples`. */
  key: string;
}

export interface QuestionIdeas {
  question: GuideQuestionId;
  /** The question's one-line tip is in `guide.examples.<question>.tip`. */
  tip: boolean;
  /** Every example for this question, the ones the reader has tried least first. */
  examples: QuestionExample[];
}

/**
 * Example answers to the question the guide has open, or null when there are
 * none to show. They need no book and no skill (the reader is answering, not
 * changing anything), so they ignore the tab and the skills' requirements; the
 * admin's switch for suggestions turns them off with the rest.
 */
export function questionIdeasFor(
  question: GuideQuestionId | null,
  config: GuideAgentConfig,
  used: Readonly<Record<string, number>> = {},
): QuestionIdeas | null {
  if (!question || !config.enabled || !config.ideas.enabled || !config.ideas.questionExamples) return null;
  const { examples: count, tip } = QUESTION_EXAMPLES[question];
  const examples = Array.from({ length: count }, (_, index) => ({
    id: questionExampleId(question, index + 1),
    key: `${question}.${index + 1}`,
  })).sort((a, b) => (used[a.id] ?? 0) - (used[b.id] ?? 0));
  return examples.length > 0 || tip ? { question, tip, examples } : null;
}

/** The key that records an offer was set aside for this state of this book. */
export function offerKey(projectId: string, idea: GuideIdeaId, state: string): string {
  return `${projectId}:${idea}:${state}`;
}

/**
 * The skill that can run now and moves the book toward being drawn: what
 * `drawBook` still waits on, followed through each skill's own remedy until one
 * has nothing missing. Null when the next step is a card, not a skill.
 */
function stepTowardDrawing(project: Project, guest: boolean): { command: GuideCommandId; state: string } | null {
  const goal = GUIDE_COMMANDS.drawBook;
  const unmet = firstUnmet(project, goal.requires, { guest });
  if (!unmet) return { command: "drawBook", state: "ready" };
  let current: { command?: GuideCommandId; requirement: string } = unmet;
  for (let depth = 0; depth < 5 && current.command; depth += 1) {
    const next = firstUnmet(project, GUIDE_COMMANDS[current.command].requires, { guest });
    if (!next) return { command: current.command, state: current.requirement };
    current = next;
  }
  return null;
}

function leadingOffer(
  project: Project,
  ctx: IdeaContext,
  all: readonly Eligible[],
  messages: readonly GuideMessage[],
  dismissed: readonly string[],
): { entry: Eligible; key: string } | null {
  if (!ctx.view) return null;
  const open = (entry: Eligible, state: string) => {
    const key = offerKey(project.id, entry.idea.id, state);
    return dismissed.includes(key) ? null : key;
  };
  // A skill that asks to be offered (the story nobody has read yet) goes first.
  for (const entry of all) {
    if (!entry.onTab || !entry.source.offer) continue;
    const state = entry.source.offer(project, messages);
    const key = state ? open(entry, state) : null;
    if (key) return { entry, key };
  }
  const step = stepTowardDrawing(project, ctx.guest);
  if (!step) return null;
  const entry = all.find((candidate) => candidate.onTab && candidate.source.lead && candidate.source.command === step.command);
  const key = entry ? open(entry, `step:${step.state}`) : null;
  return entry && key ? { entry, key } : null;
}

/**
 * The few chips under the composer. The book's next step, if it has one, takes
 * the first place, inside the admin's maximum. `used` counts what the reader
 * has already tried, so a chip they know gives way to one they don't.
 */
export function suggestionsFor(
  project: Project,
  config: GuideAgentConfig,
  ctx: IdeaContext & {
    messages?: readonly GuideMessage[];
    dismissed?: readonly string[];
    used?: Readonly<Record<string, number>>;
    /**
     * Turns the chips: the book's next step stays first, the rest rotate by this
     * (the count of the reader's messages), so each turn shows other things the
     * chat can do instead of the same few.
     */
    seed?: number;
  },
): GuideIdea[] {
  const all = eligibleIdeas(project, config, ctx, { used: ctx.used });
  const marked = ctx.marked === true && ctx.view === "story";
  const offer = marked ? null : leadingOffer(project, ctx, all, ctx.messages ?? [], ctx.dismissed ?? []);
  const rest = rotated(all.filter((entry) => entry !== offer?.entry).map((entry) => entry.idea), ctx.seed ?? 0, config.ideas.max);
  const list = offer ? [{ ...offer.entry.idea, next: true, dismissKey: offer.key }, ...rest] : rest;
  return list.slice(0, config.ideas.max);
}

/**
 * The suggestions turned by `seed`: when there are more than fit, the window
 * moves on by one each turn through them in their usual order (the open tab's
 * first), so every suggestion comes round and none is shown every time.
 */
function rotated(ideas: readonly GuideIdea[], seed: number, max: number): GuideIdea[] {
  if (seed <= 0 || ideas.length <= max) return [...ideas];
  const shift = seed % ideas.length;
  return [...ideas.slice(shift), ...ideas.slice(0, shift)];
}

export interface IdeaMenuGroup {
  group: GuideIdeaGroup;
  /** These belong to another tab. */
  elsewhere: boolean;
  ideas: GuideIdea[];
}

/**
 * Everything the chat can be asked to do, in groups: the menu next to the
 * composer. The open tab's come first and the other tabs' follow, so no skill
 * depends on the reader having met it at the right moment. Suggestions about a
 * marked passage are not here, since they need a mark; the menu tells the
 * reader how to make one instead.
 */
export function ideaMenuFor(project: Project, config: GuideAgentConfig, ctx: IdeaContext): IdeaMenuGroup[] {
  const all = eligibleIdeas(project, config, { ...ctx, marked: false }, { elsewhere: true });
  const groups: IdeaMenuGroup[] = [];
  for (const { idea } of all) {
    const elsewhere = idea.elsewhere === true;
    let entry = groups.find((candidate) => candidate.group === idea.group && candidate.elsewhere === elsewhere);
    if (!entry) {
      entry = { group: idea.group, elsewhere, ideas: [] };
      groups.push(entry);
    }
    entry.ideas.push(idea);
  }
  return groups.sort((a, b) => Number(a.elsewhere) - Number(b.elsewhere));
}
