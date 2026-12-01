/**
 * Customer-story translation invariants — checked against the shipped core code
 * (`core/config/customerStories.ts`), not a restatement of it.
 *
 * What goes wrong here is quiet and public: an edited quote shown with its OLD
 * translation, a machine translation presented as the customer's own words, a
 * consent note or draft leaking into a world-readable document, an English quote
 * "translated" into English, or a translation job re-run forever.
 *
 * Run by `yarn check:story-translations`.
 */
import {
  STORY_TRANSLATION_DAILY_CAP,
  STORY_TRANSLATION_LOCALES,
  STORY_TRANSLATION_MAX_ATTEMPTS,
  baseLanguage,
  buildDisplayStories,
  normalizeCustomerStoriesConfig,
  normalizePublicCustomerStories,
  normalizePublicStoryTranslations,
  planStoryTranslations,
  sameLanguage,
  storyKey,
  storySourceHash,
  storyTranslationBackoffMs,
  storyTranslationState,
  toPublicCustomerStories,
  translationDocId,
  translationProblem,
  translationTargets,
  type CustomerStory,
  type PublicStoryTranslations,
  type StoryTranslationRecord,
} from "../books-frontend/src/core/config/customerStories";

const checks: string[] = [];
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) checks.push(name);
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const NOW = 1_700_000_000_000;

function story(over: Partial<CustomerStory> = {}): CustomerStory {
  return {
    id: "s1",
    quote: "Unser Sohn wollte das Buch jeden Abend hören. Es ist ein Schatz geworden.",
    author: "Lena M.",
    detail: "Mama von zwei Kindern",
    language: "de",
    published: true,
    consent: true,
    source: "email 2026-03-01",
    ...over,
  };
}

function record(s: CustomerStory, locale: string, over: Partial<StoryTranslationRecord> = {}): StoryTranslationRecord {
  return {
    storyId: s.id,
    locale,
    status: "ready",
    sourceHash: storySourceHash(s),
    quote: "Our son wanted to hear the book every evening. It has become a treasure.",
    detail: "Mum of two",
    override: false,
    attempts: 1,
    lastError: "",
    claimedUntil: 0,
    provider: "google",
    model: "m",
    translatedAt: NOW - 1000,
    updatedAt: NOW - 1000,
    ...over,
  };
}

function translations(s: CustomerStory, over: Partial<PublicStoryTranslations["stories"][string]> = {}): PublicStoryTranslations {
  return {
    version: 1,
    locale: "en",
    updatedAt: NOW,
    stories: {
      [s.id]: {
        quote: "Our son wanted to hear the book every evening. It has become a treasure.",
        detail: "Mum of two",
        sourceHash: storySourceHash(s),
        sourceLanguage: "de",
        ...over,
      },
    },
  };
}

// ---- Hash --------------------------------------------------------------------------
{
  const a = story();
  check("hash is stable", storySourceHash(a) === storySourceHash({ ...a }));
  check("hash changes with the quote", storySourceHash(a) !== storySourceHash({ ...a, quote: a.quote + "!" }));
  check("hash changes with the detail", storySourceHash(a) !== storySourceHash({ ...a, detail: "Papa" }));
  check("hash changes with the language", storySourceHash(a) !== storySourceHash({ ...a, language: "fr" }));
  check("hash ignores the author and the private fields", storySourceHash(a) === storySourceHash({ ...a, author: "X", source: "y", consent: false }));
  check("hash treats en-GB like en", storySourceHash({ ...a, language: "en-GB" }) === storySourceHash({ ...a, language: "en" }));
  check("field boundaries are not ambiguous", storySourceHash({ quote: "ab", detail: "c", language: "de" }) !== storySourceHash({ quote: "a", detail: "bc", language: "de" }));
  check("doc ids are slash-free", !translationDocId("a/b/c", "en").includes("/") && storyKey("a/b").length > 0);
  check("doc ids differ per locale", translationDocId("s", "en") !== translationDocId("s", "de"));
}

// ---- Languages ---------------------------------------------------------------------
check("en-GB is English", sameLanguage("en-GB", "en"));
check("pt-BR is Portuguese", sameLanguage("pt-BR", "pt"));
check("pt_BR with underscore", baseLanguage("pt_BR") === "pt");
check("de is not en", !sameLanguage("de", "en"));
check("an unset language is never 'the same'", !sameLanguage("", "en") && !sameLanguage(undefined, "en"));
check("garbage is no language", baseLanguage("not a language!") === "" && baseLanguage(42) === "");
check("no targets when the language is unset", translationTargets({ language: "" }).length === 0);
check("no translation into its own language", !translationTargets({ language: "en-GB" }).includes("en"));
check("a German story targets every other catalogue locale", translationTargets({ language: "de" }).every((l) => l !== "de") && translationTargets({ language: "de" }).length === STORY_TRANSLATION_LOCALES.length - 1);

// ---- Normalisation & the public projection ------------------------------------------
{
  const cfg = normalizeCustomerStoriesConfig({
    updatedAt: NOW,
    updatedBy: "uid1",
    stories: [
      { ...story({ language: "de-AT" }) },
      { ...story({ id: "draft", published: false }) },
      { ...story({ id: "noconsent", consent: false }) },
      { ...story({ id: "nolang", language: "" }) },
    ],
  });
  check("language is reduced to the primary subtag", cfg.stories[0]!.language === "de");
  check("updatedBy survives normalisation", cfg.updatedBy === "uid1");
  check("a story without consent can't be published", cfg.stories[2]!.published === false);

  const pub = toPublicCustomerStories(cfg);
  const ids = pub.stories.map((s) => s.id);
  check("only published stories are public", ids.includes("s1") && ids.includes("nolang") && !ids.includes("draft") && !ids.includes("noconsent"));
  const json = JSON.stringify(pub);
  check("no consent flag or source note leaks", !/consent|source note|email 2026|published|updatedBy|uid1/.test(json));
  check("the public story carries language and hash", pub.stories[0]!.language === "de" && pub.stories[0]!.sourceHash === storySourceHash(cfg.stories[0]!));
  check("a story without a language has no hash", pub.stories.find((s) => s.id === "nolang")!.sourceHash === undefined);

  const round = normalizePublicCustomerStories(pub);
  check("the public doc survives a round trip", JSON.stringify(round.stories) === JSON.stringify(pub.stories));
  const hostile = normalizePublicCustomerStories({ stories: [{ id: "x", quote: "q", author: "a", language: "../../etc", sourceHash: 5 }] });
  check("a hand-edited public doc is sanitised", hostile.stories[0]?.language === undefined && hostile.stories[0]?.sourceHash === undefined);

  const t = normalizePublicStoryTranslations(
    { stories: { a: { quote: "Hi", sourceHash: "h", sourceLanguage: "de" }, b: { quote: "", sourceHash: "h", sourceLanguage: "de" }, c: { quote: "x" } } },
    "en",
  );
  check("translation docs drop incomplete entries", Object.keys(t.stories).join() === "a");
}

// ---- Render-time selection ------------------------------------------------------------
{
  const s = story();
  const pub = toPublicCustomerStories(normalizeCustomerStoriesConfig({ stories: [s] })).stories;

  const shown = buildDisplayStories(pub, "en", translations(s));
  const d = shown.stories[0]!;
  check("a matching translation is shown as the quote", d.quote.startsWith("Our son") && d.detail === "Mum of two");
  check("…flagged as a translation, with the original kept", d.translation?.fromLanguage === "de" && d.translation.originalQuote === s.quote && d.translation.originalDetail === s.detail);
  check("…and nothing is pending", shown.untranslated === 0);
  check("the translated text is tagged with the page language", d.lang === "en");

  const edited = toPublicCustomerStories(normalizeCustomerStoriesConfig({ stories: [{ ...s, quote: s.quote + " Wirklich." }] })).stories;
  const stale = buildDisplayStories(edited, "en", translations(s));
  check("an edited quote never shows its old translation", stale.stories[0]!.translation === undefined && stale.stories[0]!.quote.endsWith("Wirklich."));
  check("…the original is shown in its own language and the gap is counted", stale.stories[0]!.lang === "de" && stale.untranslated === 1);

  const noDetail = toPublicCustomerStories(normalizeCustomerStoriesConfig({ stories: [{ ...s, detail: "" }] })).stories;
  const nd = buildDisplayStories(noDetail, "en", translations({ ...s, detail: "" }, { detail: undefined }));
  check("no detail is invented", nd.stories[0]!.detail === undefined && nd.stories[0]!.translation?.originalDetail === undefined);

  const same = buildDisplayStories(pub, "de", translations(s));
  check("a visitor in the story's language gets the original, unmarked", same.stories[0]!.translation === undefined && same.stories[0]!.lang === undefined && same.untranslated === 0);

  const none = buildDisplayStories(pub, "en", null);
  check("without translations the original shows, in its language", none.stories[0]!.quote === s.quote && none.stories[0]!.lang === "de" && none.untranslated === 1);

  const wrongLang = buildDisplayStories(pub, "en", translations(s, { sourceLanguage: "fr" }));
  check("a translation made from another language is ignored", wrongLang.stories[0]!.translation === undefined);

  const unset = toPublicCustomerStories(normalizeCustomerStoriesConfig({ stories: [{ ...s, language: "" }] })).stories;
  const u = buildDisplayStories(unset, "en", translations(s));
  check("a story with no language is shown as written and never counted", u.stories[0]!.quote === s.quote && u.stories[0]!.lang === undefined && u.untranslated === 0);

  const unknownLocale = buildDisplayStories(pub, "xx", null);
  check("a language we don't translate into is not queued", unknownLocale.untranslated === 0);
}

// ---- Validating a model's answer ---------------------------------------------------------
{
  const s = story();
  const good = { quote: "Our son wanted to hear the book every evening. It has become a treasure.", detail: "Mum of two" };
  check("a good translation passes", translationProblem(s, good, "en") === null);
  check("an empty translation is rejected", translationProblem(s, { ...good, quote: " " }, "en") !== null);
  check("an echoed source is rejected", translationProblem(s, { quote: s.quote, detail: "Mum of two" }, "en") !== null);
  check("a runaway answer is rejected", translationProblem(s, { ...good, quote: good.quote.repeat(8).slice(0, 700) }, "en") !== null);
  check("a truncated answer is rejected", translationProblem(s, { ...good, quote: "Our son" }, "en") !== null);
  check("an invented detail is rejected", translationProblem({ ...s, detail: "" }, good, "en") !== null);
  check("a dropped detail is rejected", translationProblem(s, { ...good, detail: "" }, "en") !== null);
  check("translating into the source language is rejected", translationProblem({ ...s, language: "en" }, good, "en") !== null);
}

// ---- Which work is still to do ------------------------------------------------------------
{
  const s = story();
  const plan = (stories: CustomerStory[], recs: StoryTranslationRecord[], opts?: { force?: boolean }) =>
    planStoryTranslations(stories, new Map(recs.map((r) => [translationDocId(r.storyId, r.locale), r])), NOW, opts);
  const targets = translationTargets(s);

  check("a new published story needs every target", plan([s], []).length === targets.length);
  check("a draft is not translated", plan([story({ published: false })], []).length === 0);
  check("a story without a language is not translated", plan([story({ language: "" })], []).length === 0);
  check("a ready translation is left alone", plan([s], targets.map((l) => record(s, l))).length === 0);
  check("an admin's edit is left alone", plan([s], targets.map((l) => record(s, l, { override: true }))).length === 0);
  check("a translation of older wording is redone", plan([{ ...s, quote: s.quote + "!" }], targets.map((l) => record(s, l))).length === targets.length);
  check("a running translation is not started twice", plan([s], targets.map((l) => record(s, l, { status: "running", claimedUntil: NOW + 60_000 }))).length === 0);
  check("a dead worker's lease expires", plan([s], targets.map((l) => record(s, l, { status: "running", claimedUntil: NOW - 1 }))).length === targets.length);

  const failedRecently = targets.map((l) => record(s, l, { status: "failed", attempts: 1, updatedAt: NOW - 60_000 }));
  check("a fresh failure waits out its backoff", plan([s], failedRecently).length === 0);
  check("…unless an admin asks", plan([s], failedRecently, { force: true }).length === targets.length);
  const failedLongAgo = targets.map((l) => record(s, l, { status: "failed", attempts: 1, updatedAt: NOW - storyTranslationBackoffMs(1) - 1 }));
  check("an old failure is retried", plan([s], failedLongAgo).length === targets.length);
  check("…with the attempt count carried into the task", plan([s], failedLongAgo)[0]?.attempts === 1);
  const exhausted = targets.map((l) => record(s, l, { status: "failed", attempts: STORY_TRANSLATION_MAX_ATTEMPTS, updatedAt: 0 }));
  check("retries stop after the maximum", plan([s], exhausted).length === 0);
  check("…but an admin can still force one", plan([s], exhausted, { force: true }).length === targets.length);
  check("backoff grows and is bounded", storyTranslationBackoffMs(1) < storyTranslationBackoffMs(3) && storyTranslationBackoffMs(99) <= 6 * 3_600_000);

  const states = [
    storyTranslationState(s, null, NOW),
    storyTranslationState(s, record(s, "en"), NOW),
    storyTranslationState(s, record(s, "en", { override: true }), NOW),
    storyTranslationState(s, record(s, "en", { sourceHash: "old" }), NOW),
    storyTranslationState(s, record(s, "en", { status: "failed" }), NOW),
    storyTranslationState(s, record(s, "en", { status: "running", claimedUntil: NOW + 1 }), NOW),
    storyTranslationState(s, record(s, "en", { status: "running", claimedUntil: NOW - 1 }), NOW),
  ];
  check("states are told apart", states.join() === "missing,ready,edited,stale,failed,running,stalled", states.join());
}

check("the daily cap is a sane bound", STORY_TRANSLATION_DAILY_CAP >= 50 && STORY_TRANSLATION_DAILY_CAP <= 5000);

// ---- Report -----------------------------------------------------------------------------
for (const name of checks) console.log(`  ✓ ${name}`);
if (failures.length > 0) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exitCode = 1;
} else {
  console.log(`\n${checks.length} checks passed.`);
}
