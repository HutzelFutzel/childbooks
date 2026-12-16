/* eslint-disable no-console */
/**
 * Offline checks for doing only the story work a book needs
 * (docs/STORY_QUALITY.md, step 10): which steps run, which are skipped, and
 * how the writer's thinking reaches the parent. The pipeline runs end to end
 * against a fake provider, so no model is called.
 *
 *   yarn check:story-pace
 */
import { setProviderHttp } from "../books-frontend/src/core/providers/httpContext";
import { prepareTextRequest } from "../books-frontend/src/core/providers/textParams";
import { generateStoryDraft, type GenerateStoryDraftInput } from "../books-frontend/src/core/pipeline/storyDraft";
import { cleanCritique } from "../books-frontend/src/core/pipeline/storyCritique";
import { needsRewrite } from "../books-frontend/src/core/pipeline/storyFix";
import { verseTargets } from "../books-frontend/src/core/pipeline/storyVerse";
import { rewriteStory, rewriteWantsVerse } from "../books-frontend/src/core/pipeline/storyRevision";
import { isShortBook, lightPolishParams, thoughtHeadline } from "../books-frontend/src/core/pipeline/storyPace";
import { cleanThoughtLine, thoughtLanguageName, thoughtNeedsTranslation, translateThought } from "../books-frontend/src/core/pipeline/storyThought";
import { buildStoryCritiquePrompt, buildStoryDraftPrompt, buildStoryFixPrompt, buildStoryLineEditPrompt } from "../books-frontend/src/core/prompts/story";
import { commonWordSet, rareWordBudget, rareWords, rareWordsOverBudget } from "../books-frontend/src/core/story/wordLevel";
import { checkVerse, cmuPronouncer } from "../books-frontend/src/core/story/verse";
import { wantsPitchedPremise } from "../books-frontend/src/core/story/brief";
import { cleanIdeaMemory, emptyIdeaMemory, IDEA_MEMORY_TITLES, rememberIdeas } from "../books-frontend/src/core/story/ideaMemory";
import { dealPremiseAngles, premiseAnglesFor } from "../books-frontend/src/core/story/premiseAngles";
import { generateStoryPremises } from "../books-frontend/src/core/pipeline/storyPremises";
import { buildStoryPremisePrompt } from "../books-frontend/src/core/prompts/story";
import { createDefaultModelConfig, normalizeModelConfig } from "../books-frontend/src/core/config/modelConfig";
import type { DraftIssues } from "../books-frontend/src/core/pipeline/storyValidate";
import { createDefaultConfig, type BookConfig, type StoryBrief } from "../books-frontend/src/core/types";

const failures: string[] = [];
let cases = 0;
function check(ok: boolean, message: string): void {
  cases++;
  if (!ok) failures.push(message);
}

// ── Pure rules ─────────────────────────────────────────────────────────────

const config = (ageRangeId: string): BookConfig => ({
  ...createDefaultConfig("en-US"),
  ageRangeId,
  textModel: { provider: "openai", id: "fake-writer" },
});
const guided = (name: string, extra: Partial<StoryBrief> = {}): StoryBrief =>
  ({ mode: "guided", heroes: [{ id: name.toLowerCase(), name, role: "hero" }], themeId: "routines", ...extra }) as StoryBrief;

const structureOf = (ageRangeId: string) => buildStoryDraftPrompt(config(ageRangeId), guided("Ella")).craft.structure;
check(isShortBook(structureOf("12-23m")), "A 12–23-month book is not polished as a board book.");
check(isShortBook(structureOf("0-11m")), "A baby book is not polished as a board book.");
check(!isShortBook(structureOf("4-5")), "A 4–5 story is polished lightly, like a board book.");

check(lightPolishParams({ reasoning: "high" }).reasoning === "low", "A light polish keeps high reasoning.");
check(lightPolishParams({ reasoning: "none" }).reasoning === "none", "A light polish raises reasoning that was already lower.");
check(lightPolishParams({}).reasoning === "low", "A light polish leaves the reasoning to the model's default.");
check(lightPolishParams({ reasoning: "medium", temperature: 0.3 }).temperature === 0.3, "A light polish drops the step's other parameters.");

check(thoughtHeadline("**Picturing the bath**\n\nI'm thinking about…\n\n**Finding a rhyme for moon**\n\nMaybe spoon") === "Finding a rhyme for moon", "The newest thought headline is not the one shown.");
check(thoughtHeadline("**Checking the JSON schema**\n\nThe output…") === null, "A thought about the machinery reaches the parent.");
check(thoughtHeadline("**Re-reading the user's constraints**") === null, "A thought about the instructions reaches the parent.");
check(thoughtHeadline("just text, no heading") === null, "A thought without a headline is shown.");
check(thoughtHeadline(`**${"Very long heading ".repeat(6)}**`) === null, "An overlong thought headline is shown.");

check(!thoughtNeedsTranslation("en") && !thoughtNeedsTranslation("en-GB"), "An English reader's thinking line is translated.");
check(thoughtNeedsTranslation("de"), "A German reader's thinking line is not translated.");
check(thoughtLanguageName("de") === "German", `The thinking line is translated into "${thoughtLanguageName("de")}", not German.`);
check(cleanThoughtLine("„Suche einen Reim auf Mond…“") === "Suche einen Reim auf Mond", "A translated thinking line keeps its quotes or trailing dots.");
check(cleanThoughtLine("") === null && cleanThoughtLine("x".repeat(120)) === null, "An empty or overlong translated line is shown.");

const issues = (over: Partial<DraftIssues>): DraftIssues => ({
  repairInstruction: "it was only 20 words.",
  wordMiss: 30,
  missingNames: [],
  missingMentioned: [],
  longSentences: 0,
  longestSentenceWords: 6,
  ruleMisses: [],
  ...over,
});
check(!needsRewrite(issues({ repairInstruction: "" }), false), "A draft with no misses is written again.");
check(needsRewrite(issues({}), false), "A prose draft that still misses is not written again.");
check(!needsRewrite(issues({}), true), "A rhyming draft is written whole again for its length (minutes for the parent).");
check(needsRewrite(issues({ missingNames: ["Ella"] }), true), "A rhyming draft without the hero is not written again.");

const revise = { scores: { idea: 2, turn: 3, agency: 3, ending: 3, pageTurns: 3, ageFit: 4 }, notes: [{ problem: "Flat idea", where: "whole story", fix: "Give it a turn" }], verdict: "revise", changes: [{ before: "a", after: "b", note: "1" }] };
check(cleanCritique(revise).verdict === "revise" && cleanCritique(revise).changes.length === 0, "A prose critique that asks for a revision keeps line changes.");
const patch = cleanCritique(revise, { patchOnly: true });
check(patch.verdict === "keep" && patch.changes.length === 1, "A patch-only critique asks for a rewrite or loses its fixes.");

const verseBrief = guided("Ella", { deviceIds: ["rhythmic-rhyme"] });
const critiquePrompt = buildStoryCritiquePrompt(config("2y"), verseBrief, "Ella hops.", null, { patchOnly: true });
check(critiquePrompt.system.includes("will not be written again"), "The patch-only critique prompt does not say the book will not be rewritten.");
check(!critiquePrompt.system.includes("When the verdict is \"revise\", return no changes"), "The patch-only critique prompt still offers a revision.");
const prosePrompt = buildStoryCritiquePrompt(config("4-5"), guided("Mia"), "Mia ran.", null);
check(!prosePrompt.system.includes("will not be written again"), "A prose critique is told it cannot ask for a revision.");
const fixPrompt = buildStoryFixPrompt(config("2y"), verseBrief, "Ella hops.", "it left out Finn.");
check(fixPrompt.user.includes("it left out Finn.") && fixPrompt.system.includes("rhyming pairs"), "The repair prompt misses the problems or the verse rules.");

check(wantsPitchedPremise(guided("Ella")), "A bare brief does not want a pitched idea.");
check(!wantsPitchedPremise(guided("Ella", { customTheme: "Ella finds a dragon" })), "A parent's own plot gets a pitched idea on top.");

// The rhyming writer follows the story writer until it is set on its own.
const stored = createDefaultModelConfig();
const followed = normalizeModelConfig({ ...stored, textBindings: { storyDraft: { provider: "openai", speed: "slow" } } });
check(followed.textBindings.storyDraftVerse.provider === "openai", "The rhyming writer does not follow a story writer set in Admin.");
const own = normalizeModelConfig({ ...stored, textBindings: { storyDraft: { provider: "openai", speed: "slow" }, storyDraftVerse: { provider: "google", speed: "fast" } } });
check(own.textBindings.storyDraftVerse.provider === "google" && own.textBindings.storyDraftVerse.speed === "fast", "A rhyming writer set on its own is overwritten.");

// Thought summaries are asked for only where a model thinks.
const geminiUrl = "https://example.test/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse";
const withThoughts = JSON.stringify({ contents: [], generationConfig: { thinkingConfig: { includeThoughts: true } } });
const kept = JSON.parse(prepareTextRequest("google", geminiUrl, withThoughts, { reasoning: "high" }).body) as { generationConfig: { thinkingConfig?: Record<string, unknown> } };
check(kept.generationConfig.thinkingConfig?.includeThoughts === true && Boolean(kept.generationConfig.thinkingConfig?.thinkingLevel), `Thought summaries or the thinking level are lost (${JSON.stringify(kept.generationConfig.thinkingConfig)}).`);
const oldModel = "https://example.test/v1beta/models/gemini-1.5-flash:streamGenerateContent?alt=sse";
const dropped = JSON.parse(prepareTextRequest("google", oldModel, withThoughts, { reasoning: "high" }).body) as { generationConfig: { thinkingConfig?: Record<string, unknown> } };
check(dropped.generationConfig.thinkingConfig?.includeThoughts === undefined, "Thought summaries are asked of a model that does not think.");

// ── The pipeline, end to end, on a fake provider ──────────────────────────

interface FakeCalls {
  [schema: string]: number;
}
interface Script {
  drafts: string[];
  critique?: unknown;
  fix?: { before: string; after: string }[];
  verse?: { before: string; after: string; reason: string }[];
  rewrite?: string;
  premises?: { angle: string; title: string }[];
  /** The editor answers only when its call is stopped: a step still running at the time limit. */
  slowCritique?: boolean;
}
let script: Script = { drafts: [] };
let calls: FakeCalls = {};
let critiqueSystem = "";
let thoughtPrompt = "";
let premisePrompt = "";

setProviderHttp({
  baseUrl: () => "https://fake.test",
  fetch: async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      response_format?: { json_schema?: { name?: string } };
      messages?: { role: string; content: string }[];
    };
    const schema = body.response_format?.json_schema?.name ?? "unknown";
    calls[schema] = (calls[schema] ?? 0) + 1;
    let answer: unknown = {};
    if (schema === "story_draft") {
      const story = script.drafts.shift() ?? "";
      answer = { title: "A Fake Title", story, subtitles: [] };
    } else if (schema === "story_critique" && script.slowCritique) {
      const signal = init?.signal;
      await new Promise<void>((resolve) => {
        if (signal?.aborted) return resolve();
        signal?.addEventListener("abort", () => resolve(), { once: true });
        setTimeout(resolve, 5_000);
      });
      throw signal?.reason ?? new DOMException("The step was stopped.", "AbortError");
    } else if (schema === "story_critique") {
      critiqueSystem = body.messages?.find((m) => m.role === "system")?.content ?? "";
      answer = script.critique ?? { scores: { idea: 4, turn: 4, agency: 4, ending: 4, pageTurns: 4, ageFit: 4 }, notes: [], verdict: "keep", changes: [] };
    } else if (schema === "story_analysis") {
      answer = { summary: "A girl's morning.", anchors: [{ name: "Ella", type: "character", description: "A human toddler.", importance: "high" }], embeddings: [] };
    } else if (schema === "story_review") {
      answer = { problems: [], changes: [] };
    } else if (schema === "story_fix") {
      answer = { changes: (script.fix ?? []).map((c) => ({ ...c, reason: "fix" })) };
    } else if (schema === "story_thought") {
      thoughtPrompt = (body.messages ?? []).map((m) => m.content).join("\n");
      answer = { line: "„Suche einen Reim auf Mond“" };
    } else if (schema === "story_premises") {
      premisePrompt = (body.messages ?? []).map((m) => m.content).join("\n");
      answer = {
        premises: (script.premises ?? []).map((p) => ({ ...p, hook: "A hook.", want: "A want.", obstacle: "An obstacle.", turn: "A turn.", ending: "An ending.", appeal: 4 })),
      };
    } else if (schema === "story_rewrite") {
      answer = { summary: "Rewrote it.", story: script.rewrite ?? "" };
    } else if (schema === "story_verse") {
      answer = { changes: script.verse ?? [] };
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  },
});

const step = { provider: "openai" as const, model: "fake-step", creds: { apiKey: "test" } };
async function draft(brief: StoryBrief, ageRangeId: string, next: Script, extra: Partial<GenerateStoryDraftInput> = {}) {
  script = next;
  calls = {};
  critiqueSystem = "";
  const steps: string[] = [];
  const result = await generateStoryDraft({
    brief,
    config: config(ageRangeId),
    creds: { apiKey: "test" },
    model: "fake-writer",
    examples: false,
    random: () => 0,
    review: step,
    fix: step,
    critique: step,
    verse: { ...step, pronounce: null },
    onStep: (event) => {
      if (event.state === "start") steps.push(event.step);
    },
    ...extra,
  });
  return { result, calls: { ...calls }, steps, critiqueSystem };
}

const VERSE = [
  "Ella in the bath, splash splash,",
  "Ella with a duck, dash dash.",
  "",
  "Ella and the sun, play play,",
  "Ella in the hay, hooray.",
  "",
  "Ella on the mat, pat pat,",
  "Ella with the cat, scat scat.",
  "",
  "Ella and the moon, soon soon,",
  "Ella hums a tune, croon croon.",
  "",
  "Ella in her bed, head head,",
  "Ella dreams of red, said said.",
  "",
  "Ella in the dark, hark hark,",
  "Ella hears a lark in the park.",
].join("\n");

const rhyming = guided("Ella", { deviceIds: ["rhythmic-rhyme"], themeId: "routines" });

// 1. A rhyming book the editor finds flat is fixed line by line, never written whole again.
{
  const { calls: c, steps, critiqueSystem: sys } = await draft(rhyming, "12-23m", {
    drafts: [VERSE, "SHOULD NOT BE WRITTEN"],
    critique: {
      scores: { idea: 2, turn: 2, agency: 3, ending: 3, pageTurns: 3, ageFit: 4 },
      notes: [{ problem: "The ending is flat", where: "Ella in the dark", fix: "Land on a quiet image" }],
      verdict: "revise",
      changes: [{ before: "Ella in the dark, hark hark,\nElla hears a lark in the park.", after: "Ella in the dark, hush hush,\nElla hears the night go shush.", note: "1" }],
    },
  });
  check((c.story_draft ?? 0) === 1, `A rhyming book was written whole again after the critique (${c.story_draft} drafts).`);
  check(!steps.includes("revision"), "A rhyming book ran the revision step.");
  check(sys.includes("will not be written again"), "A rhyming book's editor was not told it cannot ask for a rewrite.");
  const wanted = verseTargets(checkVerse(VERSE, { locale: "en-US", pronounce: null })).length > 0 ? 1 : 0;
  check((c.story_verse ?? 0) === wanted, `The verse editor ran ${c.story_verse ?? 0} times; the verse check asked for ${wanted}.`);
  check(steps.includes("verse") === Boolean(wanted), "The rhyme step is shown when nothing needs fixing, or hidden when it ran.");
}

// 2. A prose draft too short for its age is grown in place, not written again.
const SHORT = "Ella wakes up. Ella stretches. Hello, sun!";
const GROWN =
  "Ella wakes up. Ella stretches. Hello, sun! Ella finds her socks. One sock, two socks. Ella finds her shoes. Stomp, stomp, stomp! " +
  "Ella eats her toast. Crunch, crunch! Ella drinks her milk. Gulp! Ella brushes her teeth. Swish, swish, swish! " +
  "Ella waves to Dad. Bye-bye, Dad! Ella hugs her bear. Squeeze! Ella finds her hat. Red hat on! Ella finds her coat. Zip, zip, zip! " +
  "Ella sees the bus. Beep, beep! Ella sees a dog. Woof, woof! Ella jumps in a puddle. Splash! Ella is ready. Here we go, Ella!";
{
  const { result, calls: c, steps } = await draft(guided("Ella"), "12-23m", {
    drafts: [SHORT, "SHOULD NOT BE WRITTEN"],
    fix: [{ before: "Hello, sun!", after: GROWN.slice(SHORT.length - "Hello, sun!".length) }],
  });
  check((c.story_fix ?? 0) === 1, `A thin draft was not repaired in place (${c.story_fix ?? 0} repairs).`);
  check((c.story_draft ?? 0) === 1, `A thin draft repaired in place was written again anyway (${c.story_draft} drafts).`);
  check(result.story.includes("Stomp, stomp, stomp!"), "The repair's lines did not land in the story.");
  check(steps.filter((s) => s === "repair").length === 1, "The repair step is not on the timeline once.");
}

// 3. A prose draft the repair cannot fix is written once more, as before.
{
  const { calls: c } = await draft(guided("Ella"), "12-23m", { drafts: [SHORT, GROWN], fix: [] });
  check((c.story_draft ?? 0) === 2, `A prose draft that still missed was not written again (${c.story_draft} drafts).`);
}

// 4. A rhyming draft that is short but has its hero keeps the better attempt: no second draft for minutes.
{
  const shortVerse = VERSE.split("\n").slice(0, 2).join("\n");
  const { calls: c } = await draft(rhyming, "12-23m", { drafts: [shortVerse, "SHOULD NOT BE WRITTEN"], fix: [] });
  check((c.story_draft ?? 0) === 1, `A short rhyming draft was written whole again (${c.story_draft} drafts).`);
}

// 5. Without a repair model, a miss is repaired as before: the whole draft again.
{
  const { calls: c } = await draft(guided("Ella"), "12-23m", { drafts: [SHORT, GROWN] }, { fix: undefined });
  check((c.story_draft ?? 0) === 2 && !c.story_fix, "Without a repair model the old repair pass did not run.");
}

// 6. A prose critique that asks for a revision still gets one.
{
  const { calls: c, steps } = await draft(guided("Ella"), "12-23m", {
    drafts: [GROWN, GROWN.replace("Here we go", "Off we go")],
    critique: {
      scores: { idea: 2, turn: 2, agency: 3, ending: 3, pageTurns: 3, ageFit: 4 },
      notes: [{ problem: "Flat", where: "whole story", fix: "A turn" }],
      verdict: "revise",
      changes: [],
    },
  });
  check((c.story_draft ?? 0) === 2 && steps.includes("revision"), "A prose draft the editor found flat was not revised.");
}

// The draft is read while it is polished, not after; a draft written again is not given the first one's reading.
{
  const reader = { readFacts: { step: { ...step, model: "fake-reader" } } };
  const kept = await draft(guided("Ella"), "12-23m", { drafts: [GROWN] }, reader);
  check(kept.result.facts?.anchors.some((a) => a.name === "Ella") === true, "A polished draft did not come back read.");
  check((kept.calls.story_analysis ?? 0) === 1, `The draft was read ${kept.calls.story_analysis ?? 0} times.`);
  const rewritten = await draft(
    guided("Ella"),
    "12-23m",
    {
      drafts: [GROWN, GROWN.replace("Here we go", "Off we go")],
      critique: {
        scores: { idea: 2, turn: 2, agency: 3, ending: 3, pageTurns: 3, ageFit: 4 },
        notes: [{ problem: "Flat", where: "whole story", fix: "A turn" }],
        verdict: "revise",
        changes: [],
      },
    },
    reader,
  );
  check(rewritten.result.facts === undefined, "A draft the editor had written again came back with the first draft's reading.");
}

// 7. The thinking line, translated for a German reader.
{
  const line = await translateThought({ line: "Finding a rhyme for moon", uiLocale: "de", ...step });
  check(line === "Suche einen Reim auf Mond", `The translated thinking line came back as ${JSON.stringify(line)}.`);
  check(thoughtPrompt.includes("German") && thoughtPrompt.includes("Finding a rhyme for moon"), "The translation prompt misses the language or the line.");
}

// 8. "Make it rhyme" in the chat: the rewrite goes through the verse check and editor like a fresh rhyming draft.
check(rewriteWantsVerse(SHORT, "Make it rhyme", { contentLocale: "en-US" }), "\"Make it rhyme\" does not ask for verse.");
check(rewriteWantsVerse(VERSE, "Make it simpler", { contentLocale: "en-US" }), "A simpler rewrite of a rhyming story is not kept rhyming.");
check(!rewriteWantsVerse(GROWN, "Make it simpler", { contentLocale: "en-US" }), "A simpler rewrite of prose is sent to the verse editor.");
{
  const limping = VERSE.replace("Ella hears a lark in the park.", "Ella sees a star so far.");
  script = {
    drafts: [],
    rewrite: limping,
    verse: [{ before: "Ella in the dark, hark hark,\nElla sees a star so far.", after: "Ella in the dark, hark hark,\nElla hears a lark in the park.", reason: "rhyme" }],
  };
  calls = {};
  const input = { config: config("12-23m"), story: GROWN, instruction: "Make it rhyme", creds: { apiKey: "test" }, provider: "openai" as const, model: "fake-editor" };
  // A few dictionary entries, so the check can hear that "hark" and "far" do not rhyme.
  const pronounce = cmuPronouncer({ hark: "HH AA1 R K", far: "F AA1 R", park: "P AA1 R K" });
  const proposal = await rewriteStory({ ...input, verse: { ...step, pronounce } });
  const after = proposal.changes.map((change) => change.after).join("\n");
  check((calls.story_verse ?? 0) === 1, `"Make it rhyme" ran the verse editor ${calls.story_verse ?? 0} times.`);
  check(after.includes("lark in the park") && !after.includes("star so far"), "The verse editor's fix did not reach the parent's review.");
  script = { drafts: [], rewrite: limping };
  calls = {};
  await rewriteStory(input);
  check(!calls.story_verse, "A rewrite without a verse model called the verse editor.");
  script = { drafts: [], rewrite: GROWN.replace("Here we go", "Off we go") };
  calls = {};
  await rewriteStory({ ...input, story: GROWN, instruction: "Make it simpler", verse: { ...step, pronounce: null } });
  check(!calls.story_verse, "A prose rewrite called the verse editor.");
}

// 9. The ideas a family was pitched lately: fresh angles first, their titles never again.
{
  const band = "4-5";
  const all = premiseAnglesFor(band).map((a) => a.id);
  const recent = all.slice(0, all.length - 3);
  const dealt = dealPremiseAngles(band, 3, Math.random, recent).map((a) => a.id);
  check(dealt.every((id) => !recent.includes(id)), `Angles the family just had were dealt before fresh ones (${dealt.join(", ")}).`);
  const allUsed = dealPremiseAngles(band, 2, () => 0, all).map((a) => a.id);
  check(allUsed[0] === all[all.length - 1], "When every angle was used, the oldest does not come back first.");

  let memory = rememberIdeas(emptyIdeaMemory(), [{ angle: "secret-world", title: "The Last Blue Crayon" }], 1);
  memory = rememberIdeas(memory, [{ angle: "invention", title: "Ella's Sock Machine" }, { angle: "secret-world", title: "the last blue crayon" }], 2);
  check(memory.titles.length === 2 && memory.titles[0]!.title === "Ella's Sock Machine", "A repeated title is kept twice or out of order.");
  check(memory.angles.map((a) => a.id).join(",") === "invention,secret-world", "Angles are not remembered newest first, once each.");
  const many = rememberIdeas(memory, Array.from({ length: 40 }, (_, i) => ({ title: `Idea ${i}` })), 3);
  check(many.titles.length === IDEA_MEMORY_TITLES, "The memory of titles grows without limit.");
  check(cleanIdeaMemory({ titles: [{ title: 5 }, { title: "Ok", at: 1 }], angles: "x" }).titles.length === 1, "A malformed stored memory is not cleaned.");

  const prompt = buildStoryPremisePrompt(config(band), guided("Ella"), dealPremiseAngles(band, 3), null, ["The Last Blue Crayon"]);
  check(prompt.system.includes("The Last Blue Crayon") && prompt.system.includes("already been offered"), "The pitcher is not told the titles the family already had.");
  check(prompt.system.includes("Before the … Goes Out"), "The pitcher is not warned off worn title shapes.");
  const fresh = buildStoryPremisePrompt(config(band), guided("Ella"), dealPremiseAngles(band, 3), null);
  check(!fresh.system.includes("already been offered"), "A new family is told about ideas it never had.");

  script = { drafts: [], premises: [{ angle: "x", title: "The Last Blue Crayon" }, { angle: "y", title: "Ella and the Night Bus" }] };
  const pitched = await generateStoryPremises({ brief: guided("Ella"), config: config(band), count: 3, ...step, memory });
  check(pitched.length === 1 && pitched[0]!.title === "Ella and the Night Bus", `A title the family already had was pitched again (${pitched.map((p) => p.title).join(", ")}).`);
  check(premisePrompt.includes("Ella's Sock Machine"), "The memory did not reach the pitch.");
}

// ── 10. Rare words: code flags them past the band's budget, the line editor judges them ──
{
  const common = commonWordSet("the a and was in on her his it to of went home with little dog sat said big red ball friend".split(" "));
  const story = "Ella went home with the little dog. The dog sat on the ominous mat. Woof woof woof, said the dog. Her friend Bobo sat with her. The gargantuan ball was red, reluctantly.";
  const found = rareWords(story, { common, locale: "en-US", names: ["Ella"] });
  check(found.words.join(",") === "ominous,gargantuan,reluctantly", `Rare words found: ${found.words.join(", ")}.`);
  // "Woof" (three times), "Ella" (a name), "Bobo" (capitalized mid-sentence), "mat" (short) are never flagged.
  check(rareWordBudget("4-5", 400) === 10 && rareWordBudget("0-11m", 20) === 1 && rareWordBudget("8-9", 2000) === null, "The rare-word budget is off.");
  check(rareWordsOverBudget(story, { common, locale: "en-US", ageRangeId: "4-5", names: ["Ella"] }).words.length === 3, "A short story over its budget is not flagged.");
  check(rareWordsOverBudget(story, { common, locale: "en-US", ageRangeId: "10-12" }).words.length === 0, "An older band's story is flagged for rare words.");
  const german = rareWords("Der Hund lief nach Hause. Dann kam die Dämmerung.", { common: commonWordSet(["der", "hund", "lief", "nach", "hause", "dann", "kam", "die"]), locale: "de-DE" });
  check(german.words.join(",") === "Dämmerung", "A German noun is taken for a name because it is capitalized.");
  const french = rareWords("L'écureuil regarde l'arbre.", { common: commonWordSet(["regarde", "arbre"]), locale: "fr-FR" });
  check(french.words.join(",") === "L'écureuil", `French elision is not stripped (${french.words.join(", ")}).`);

  const edit = buildStoryLineEditPrompt(config("4-5"), guided("Ella"), story, null, { commonWords: common });
  check(edit.system.includes("WORDS TO WEIGH") && edit.system.includes("ominous, gargantuan, reluctantly"), "The flagged rare words do not reach the line editor.");
  check(!buildStoryLineEditPrompt(config("4-5"), guided("Ella"), story).system.includes("WORDS TO WEIGH"), "The line editor is told about rare words without a list.");

  // Another form of a common word is common ("cuddled" when the list has "cuddle").
  const forms = rareWords("Ella cuddled the dog and hugged the cat. She was happier.", { common: commonWordSet(["the", "dog", "and", "cat", "she", "was", "cuddle", "hug", "happy"]), locale: "en-US", names: ["Ella"] });
  check(forms.words.length === 0, `Inflected forms of common words are flagged (${forms.words.join(", ")}).`);
  // Where the list misses most inflected forms, there is no budget: ordinary verbs would crowd out the edits.
  const polish = "Ola pobiegła do domu. Mama przytuliła Olę. Potem wypiły kakao i zjadły ciastka. Kotek zamruczał na kolanach.";
  check(rareWordsOverBudget(polish, { common: commonWordSet(["do", "domu", "mama", "potem", "kakao", "kotek", "na"]), locale: "pl-PL", ageRangeId: "4-5" }).words.length === 0, "A Polish story's verb forms are sent to the line editor as rare words.");
  // A name the parent gave for someone outside the cast is never a rare word.
  const named = buildStoryLineEditPrompt(
    config("4-5"),
    guided("Ella", { mustInclude: "their dog Brummbart" }),
    "Ella and Brummbart sat on the ominous gargantuan mat, reluctantly.",
    null,
    { commonWords: common },
  );
  check(named.system.includes("WORDS TO WEIGH") && !/WORDS TO WEIGH[^\n]*Brummbart/.test(named.system), "A name the parent gave is flagged as a rare word.");
}

// A step still running when the draft's time is up is skipped: the reader keeps the draft
// they watched being written. Only their Stop (or the hard limit) fails it.
{
  let failed: unknown = null;
  const started = Date.now();
  const kept = await draft(guided("Ella"), "12-23m", { drafts: [GROWN], slowCritique: true }, { finishBy: Date.now() + 80 }).catch((err: unknown) => {
    failed = err;
    return null;
  });
  check(failed === null, `A draft failed when its polish ran out of time (${String(failed)}).`);
  check(kept?.result.story === GROWN, "A draft whose polish ran out of time did not keep the story as written.");
  check(Date.now() - started < 3_000, "A polish out of time was waited for instead of skipped.");

  const stop = new AbortController();
  setTimeout(() => stop.abort(new DOMException("The reader stopped the draft.", "AbortError")), 80);
  let stopped = false;
  await draft(guided("Ella"), "12-23m", { drafts: [GROWN], slowCritique: true }, { finishBy: Date.now() + 60_000, signal: stop.signal }).catch(() => {
    stopped = true;
  });
  check(stopped, "The reader's Stop during the polish did not end the draft.");
}

// A picked idea card gives way to the parent's own plot.
{
  const premise = { title: "The Lost Kite", hook: "Ella's kite flies off to the moon", want: "get it back", obstacle: "it is far", turn: "a bird helps", ending: "home at dusk" };
  const withIdea = guided("Ella", { premise } as Partial<StoryBrief>);
  const prompt = (brief: StoryBrief) => {
    const p = buildStoryDraftPrompt(config("3-5"), brief, null);
    return `${p.system}\n${p.user}`;
  };
  check(prompt(withIdea).includes("Ella's kite flies off to the moon"), "A picked idea did not reach the writer.");
  check(
    !prompt({ ...withIdea, customTheme: "Her first day at school" }).includes("Ella's kite flies off to the moon"),
    "A picked idea still steered the story after the parent typed their own plot.",
  );
}

if (failures.length > 0) {
  console.error(`Story pace: ${failures.length} of ${cases} checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Story pace: ${cases} checks hold (steps run only when a book needs them).`);
}
