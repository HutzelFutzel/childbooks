/**
 * Invariants for the first longer message: the finished story, or the idea for one.
 *
 * What a parent would notice, and what these hold:
 *
 * - a parent who tapped "Guide me" and described the book they want, at length, is not told
 *   "I'll use this as your story" and does not find their instructions printed on the pages
 *   (the book "Nile's New Home in Heidelberg", December 2026);
 * - that holds in any language: the decision is the model's reading, not a list of English phrases;
 * - a real story, pasted, is still kept word for word, and never sent to be redrafted unasked;
 * - after "Guide me", nothing is kept as the story without asking first;
 * - an unsure, failed or late reading asks "Is this the finished story, or the idea for one?";
 * - a short message is settled at once, without a model call.
 *
 * Offline and deterministic: the provider is replaced by recorded answers.
 */
import {
  decideOpeningText,
  OPENING_READ_MAX_CHARS,
  quickOpeningKind,
  type OpeningReading,
} from "../books-frontend/src/core/guide/manuscript";
import { readOpeningText } from "../books-frontend/src/core/guide/openingRead";
import { createDefaultModelConfig, resolveTextModel } from "../books-frontend/src/core/config/modelConfig";
import { ProviderError } from "../books-frontend/src/core/errors";
import { openaiTextProvider } from "../books-frontend/src/core/providers/openai";
import type { CheckResult } from "./guide-agent-invariants";

const failures: string[] = [];
const notes: string[] = [];
const report: string[] = [];
let cases = 0;

function check(ok: boolean, message: string): void {
  cases += 1;
  if (!ok) failures.push(`Opening: ${message}`);
}

const NILE =
  "My son Nile, 2 years old. We are relocating our family (mama, papa and dog Grizzly) from Barcelona to Heidelberg, and I want a story that explains my son how we will have to say goodbye to our family here in Barcelona (2 sets of grandparents, 2 sets of aunt and uncle couples, and 2 cousins), pack our bags and take an airplane to Germany. Then I want the story to explain that we will live in a new house, and that he will go in a new school in the mountains, which is going to be a beautiful and safe place in the mountains, with great teacher that will love him so much. Talk about how it's going to be hard to adapt to a new environment but that his parents and teachers will support him along the way. Also, in Heidelberg there are going to be his friends Aren and Amira (twins, 2 years old) waiting for him, and they will play together on the weekends like the old times.";

const NILE_DE =
  "Mein Sohn Nile ist 2 Jahre alt. Wir ziehen mit Mama, Papa und unserem Hund Grizzly von Barcelona nach Heidelberg, und ich möchte eine Geschichte, die ihm erklärt, dass wir uns von Oma und Opa verabschieden, unsere Koffer packen und mit dem Flugzeug nach Deutschland fliegen. Erzähl auch von der neuen Schule in den Bergen.";

const STORY = [
  "Pip the little fox woke up early and looked out at the snowy hill behind the den.",
  "He wanted to find his red mitten before his sister did.",
  "So he tiptoed past Mama and slipped into the cold, bright morning.",
].join(" ");

// --- Settled in code, without a model ------------------------------------------------------------------
{
  check(quickOpeningKind("Amira and Aaron are twins, both 5") === "brief", "A short brief was not kept in the conversation.");
  check(quickOpeningKind("I'll write it in my own words, it is about our dog") === "ownIntent", "'I'll write it in my own words' was not heard.");
  check(quickOpeningKind(NILE) === null, "A long description was settled without being read.");
  check(quickOpeningKind(NILE_DE) === null, "A long German description was settled without being read.");
  check(quickOpeningKind(STORY) === null, "A pasted story was settled without being read.");
  check(quickOpeningKind("Mia had a balloon.\n\nIt flew away.") === null, "A two-paragraph text was settled without being read.");
}

// --- Deciding from the reading -------------------------------------------------------------------------
{
  const sure = (kind: OpeningReading["kind"]): OpeningReading => ({ kind, confidence: 0.92 });
  check(decideOpeningText(sure("request"), { entry: "guided" }) === "brief", "A request after 'Guide me' was not given to the guide.");
  check(decideOpeningText(sure("request"), { entry: null }) === "brief", "A request was not given to the guide.");
  check(decideOpeningText(sure("request"), { entry: "own" }) === "brief", "A request after 'I have a story' was kept as words.");
  check(decideOpeningText(sure("story"), { entry: "own" }) === "manuscript", "A story after 'I have a story' was not kept.");
  check(decideOpeningText(sure("story"), { entry: null }) === "manuscript", "A story was not kept.");
  check(decideOpeningText(sure("story"), { entry: "guided" }) === "ambiguous", "A text after 'Guide me' was kept as the story unasked.");
  check(decideOpeningText(sure("unclear"), {}) === "ambiguous", "An unclear reading was acted on.");
  check(decideOpeningText({ kind: "story", confidence: 0.6 }, {}) === "ambiguous", "An unsure 'story' reading was kept unasked.");
  check(decideOpeningText({ kind: "request", confidence: 0.6 }, {}) === "ambiguous", "An unsure 'request' reading was redrafted unasked.");
  check(decideOpeningText({ kind: "story", confidence: Number.NaN }, {}) === "ambiguous", "A reading without a confidence was acted on.");
  check(decideOpeningText(null, { entry: "own" }) === "ambiguous", "A failed reading was guessed instead of asked.");
}

// --- The model call ------------------------------------------------------------------------------------
type Step = unknown | Error;

async function replay<T>(steps: Step[], body: () => Promise<T>): Promise<{ value: T | Error; asked: string[] }> {
  const asked: string[] = [];
  const provider = openaiTextProvider as unknown as {
    generateStructured: (
      creds: unknown,
      req: { messages: { content: string }[]; schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: Error } } },
    ) => Promise<unknown>;
  };
  const original = provider.generateStructured;
  provider.generateStructured = async (_creds, req) => {
    asked.push(req.messages.map((m) => m.content).join("\n"));
    const step = steps[Math.min(asked.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    // Validated as the real adapter does, so a schema that rejects an answer fails here too.
    const parsed = req.schema.safeParse(JSON.parse(JSON.stringify(step)));
    if (!parsed.success) {
      throw new ProviderError("Model JSON failed schema validation", { kind: "parse", provider: "openai", details: parsed.error?.message });
    }
    return parsed.data;
  };
  try {
    return { value: await body().catch((err: unknown) => (err instanceof Error ? err : new Error(String(err)))), asked };
  } finally {
    provider.generateStructured = original;
  }
}

const read = (text: string, entry: "guided" | "own" | null) =>
  readOpeningText({ text, entry, creds: { apiKey: "test" }, model: "lite", providerId: "openai" });

{
  const guided = await replay([{ kind: "request", confidence: 0.94 }], () => read(NILE, "guided"));
  check(guided.asked.length === 1, "The reading was not asked exactly once.");
  check(guided.asked[0]?.includes("Talk about how it's going to be hard") ?? false, "The model was not shown the message.");
  check(guided.asked[0]?.includes('tapped "Guide me"') ?? false, "The model was not told the parent tapped 'Guide me'.");
  const value = guided.value as OpeningReading;
  check(!(guided.value instanceof Error) && decideOpeningText(value, { entry: "guided" }) === "brief", "The Nile message did not reach the guide as an idea.");

  const own = await replay([{ kind: "story", confidence: 0.9 }], () => read(STORY, "own"));
  check(own.asked[0]?.includes('tapped "I have a story"') ?? false, "The model was not told the parent has a story.");

  const none = await replay([{ kind: "story", confidence: 0.9 }], () => read(STORY, null));
  check(none.asked[0]?.includes("has not said") ?? false, "The model was told a road the parent never chose.");

  const long = await replay([{ kind: "story", confidence: 0.9 }], () => read("word ".repeat(5_000), null));
  check((long.asked[0]?.length ?? Infinity) < OPENING_READ_MAX_CHARS + 4_000, "A very long message was sent to the model whole.");

  const junk = await replay([{ kind: "maybe", confidence: 2 }], () => read(NILE, "guided"));
  check(junk.value instanceof Error, "An answer outside the schema was accepted.");

  const down = await replay([new ProviderError("overloaded", { kind: "transient", provider: "openai" })], () => read(NILE, null));
  check(down.value instanceof Error && down.asked.length === 1, "A failed reading was retried while the parent waits.");

  const empty = await replay([{ kind: "story", confidence: 1 }], () => read("   ", null));
  check(empty.asked.length === 0, "An empty message was sent to the model.");
}

// --- Shipped binding -----------------------------------------------------------------------------------
{
  const cfg = createDefaultModelConfig();
  check(cfg.textBindings.guideReadOpening?.provider === "openai", "The reading is not bound to OpenAI by default.");
  check(cfg.textBindings.guideReadOpening?.speed === "ultrafast", "The reading is not on the ultra-fast slot by default.");
  const model = resolveTextModel(cfg, "guideReadOpening");
  check(Boolean(model?.id), "The reading resolves to no model.");
  check(model?.params?.reasoning === "none", "The reading spends reasoning while the parent waits.");
}

report.push("Opening: short messages settled in code, longer ones read by a lite model, unsure or failed readings asked");
notes.push("Opening: a long request for a story is given to the guide in any language; a pasted story is kept; nothing after 'Guide me' is kept as the story unasked");

export function checkGuideOpening(): CheckResult {
  return { failures, notes, report, cases };
}
