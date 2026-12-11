/**
 * Invariants for a story written as the reader watches.
 *
 * The claims a reader would notice:
 *
 * - the words on the page are always a beginning of the finished story: cut
 *   the answer anywhere (mid-word, mid-escape, mid-surrogate, between the two
 *   halves of `\\n`) and what shows is a prefix of the final text, never a
 *   stray backslash or half a character;
 * - both providers' streams (OpenAI chat completions, Gemini `alt=sse`) come
 *   out as the same parsed draft as their one-piece answers, however the
 *   network cuts the bytes;
 * - an account that cannot stream still gets its draft, in one piece;
 * - the page only ever shows whole words, never falls far behind the writing,
 *   and starts over when the writing does.
 *
 * Offline and deterministic: a fake network serves recorded-shape streams.
 */
import { z } from "zod";
import { readPartialFields } from "../books-frontend/src/core/story/partialJson";
import { partialStoryDraft, polishReason } from "../books-frontend/src/core/pipeline/storyDraft";
import {
  endStoryStream,
  polishStoryStream,
  settleStoryStream,
  startStoryStream,
  updateStoryStream,
  useStoryStream,
} from "../books-frontend/src/state/storyStream";
import { advanceReveal, REVEAL_CATCH_UP_SECONDS, type RevealState } from "../books-frontend/src/core/story/streamReveal";
import { providerHttp, setProviderHttp, type ProviderHttp } from "../books-frontend/src/core/providers/httpContext";
import { openaiTextProvider } from "../books-frontend/src/core/providers/openai";
import { googleTextProvider } from "../books-frontend/src/core/providers/google";
import { requestEvents } from "../books-frontend/src/core/providers/http-helpers";
import type { CheckResult } from "./guide-agent-invariants";

const failures: string[] = [];
const notes: string[] = [];
let cases = 0;

function check(condition: boolean, message: string): void {
  cases += 1;
  if (!condition) failures.push(message);
}

const DRAFT = {
  title: "Mila and the \"Moon\" Boat",
  story:
    "Mila found a boat made of moonlight.\n\n“Where are you going?” asked Grandpa.\nShe waved: über die Wellen \u{1F319} — and back by tea.\\nThe end.",
  subtitles: ["A night on the water"],
};
const RAW = JSON.stringify(DRAFT, null, 1);
/** The story as the finished draft shows it (`restoreModelLineBreaks`, trimmed). */
const FINAL_STORY = DRAFT.story.replace(/\\n/g, "\n").trim();

/** Every cut of the answer shows a beginning of the finished title and story. */
function checkPartialReads(): void {
  let previousStory = "";
  for (let cut = 0; cut <= RAW.length; cut += 1) {
    const partial = partialStoryDraft(RAW.slice(0, cut));
    check(FINAL_STORY.startsWith(partial.story), `Cut at ${cut}: the page showed "${partial.story.slice(-12)}", which the story never says.`);
    check(DRAFT.title.startsWith(partial.title) || partial.title === DRAFT.title.trim(), `Cut at ${cut}: the title read "${partial.title}".`);
    check(partial.story.length >= previousStory.length, `Cut at ${cut}: the story got shorter while the same answer was being written.`);
    check(!/[\uD800-\uDBFF]$/.test(partial.story), `Cut at ${cut}: half a character showed.`);
    previousStory = partial.story;
  }
  const whole = partialStoryDraft(RAW);
  check(whole.story === FINAL_STORY, "The whole answer did not read as the finished story.");
  check(whole.title === DRAFT.title, "The whole answer did not read as the finished title.");

  // Fields in any order, other values of any shape in between, fenced answers.
  const odd = '```json\n{"subtitles": ["a", {"x": "}]"}], "n": 3, "story": "One \\"two\\" three", "title": "T"}\n```';
  const fields = readPartialFields(odd, ["title", "story"]);
  check(fields.story?.value === 'One "two" three' && fields.story.complete, "A story after other fields was not read.");
  check(fields.title?.value === "T" && fields.title.complete, "A title after the story was not read.");
  check(Object.keys(readPartialFields('{"title": 4, "story": null', ["title", "story"])).length === 0, "A value that is not a string was read as one.");
  check(readPartialFields("I am thinking", ["story"]).story === undefined, "Text before the JSON was read as a field.");
  notes.push(`Streaming: ${RAW.length + 1} cuts of a draft with escapes, emoji, umlauts and doubled line breaks each show a beginning of the finished story`);
}

/** Split `text` into pieces at awkward places (mid-line, mid-character, one byte). */
function cutUp(bytes: Uint8Array, seed: number): Uint8Array[] {
  const pieces: Uint8Array[] = [];
  let at = 0;
  let state = seed;
  while (at < bytes.length) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const size = 1 + (state % 23);
    pieces.push(bytes.slice(at, at + size));
    at += size;
  }
  return pieces;
}

function streamResponse(body: string, seed: number, contentType = "text/event-stream"): Response {
  const pieces = cutUp(new TextEncoder().encode(body), seed);
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < pieces.length) controller.enqueue(pieces[i++]!);
      else controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": contentType } });
}

/** An answer in deltas of a few characters each, the way a model writes it. */
function deltas(text: string, seed: number): string[] {
  const out: string[] = [];
  let at = 0;
  let state = seed;
  while (at < text.length) {
    state = (state * 48271) % 2147483647;
    const size = 1 + (state % 9);
    out.push(text.slice(at, at + size));
    at += size;
  }
  return out;
}

function openaiStream(text: string, seed: number): string {
  const events = deltas(text, seed).map(
    (piece) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece } }] })}\n\n`,
  );
  // Line endings as a proxy may rewrite them; the usage event and the sentinel last.
  return (
    `: keep-alive\n\n` +
    events.join("").replace(/\n\n/g, seed % 2 ? "\r\n\r\n" : "\n\n") +
    `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 20 } })}\n\n` +
    "data: [DONE]\n\n"
  );
}

function geminiStream(text: string, seed: number): string {
  return deltas(text, seed)
    .map((piece) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: piece }], role: "model" } }], usageMetadata: { promptTokenCount: 10 } })}\r\n\r\n`)
    .join("");
}

const schema = z.object({ title: z.string(), story: z.string(), subtitles: z.array(z.string()).optional() });

async function checkProviders(): Promise<void> {
  let previous: ProviderHttp | null = null;
  try {
    previous = providerHttp();
  } catch {
    previous = null;
  }
  const seen: { url: string; body: Record<string, unknown> }[] = [];
  let refuseStreaming = false;
  let seed = 1;
  setProviderHttp({
    baseUrl: (provider) => (provider === "openai" ? "https://openai.test" : "https://gemini.test"),
    fetch: async (url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      seen.push({ url, body });
      if (url.includes("openai")) {
        if (body.stream && refuseStreaming) {
          return new Response(
            JSON.stringify({ error: { message: "Your organization must be verified to stream this model.", param: "stream", code: "unsupported_value" } }),
            { status: 400, headers: { "content-type": "application/json" } },
          );
        }
        if (body.stream) return streamResponse(openaiStream(RAW, seed), seed);
        return new Response(JSON.stringify({ choices: [{ message: { content: RAW } }] }), { headers: { "content-type": "application/json" } });
      }
      if (url.includes(":streamGenerateContent")) return streamResponse(geminiStream(RAW, seed), seed);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: RAW }] } }] }), { headers: { "content-type": "application/json" } });
    },
  });
  try {
    const request = (onText?: (soFar: string) => void) => ({
      model: "m",
      schema,
      schemaName: "story_draft",
      messages: [{ role: "user" as const, content: "Write." }],
      ...(onText ? { onText } : {}),
    });
    for (const [name, provider] of [
      ["OpenAI", openaiTextProvider],
      ["Gemini", googleTextProvider],
    ] as const) {
      for (seed = 1; seed <= 24; seed += 1) {
        const texts: string[] = [];
        const result = await provider.generateStructured({ apiKey: "k" }, request((soFar) => texts.push(soFar)));
        check(JSON.stringify(result) === JSON.stringify(DRAFT), `${name} (cut ${seed}): the streamed draft parsed differently from the answer.`);
        check(texts.length > 3, `${name} (cut ${seed}): the writing was not followed.`);
        check(texts.every((text, i) => i === 0 || text.startsWith(texts[i - 1]!)), `${name} (cut ${seed}): the followed text did not only grow.`);
        check(texts.at(-1)?.trim() === RAW, `${name} (cut ${seed}): the followed text did not end as the whole answer.`);
      }
      const last = seen.at(-1)!;
      if (name === "OpenAI") {
        check(last.body.stream === true && (last.body.stream_options as { include_usage?: boolean })?.include_usage === true, "OpenAI streamed without asking for its usage.");
      } else {
        check(last.url.includes(":streamGenerateContent?alt=sse"), "Gemini did not stream as server-sent events.");
      }
      const whole = await provider.generateStructured({ apiKey: "k" }, request());
      check(JSON.stringify(whole) === JSON.stringify(DRAFT), `${name}: the one-piece answer parsed differently.`);
      check(!seen.at(-1)!.body.stream && !seen.at(-1)!.url.includes("stream"), `${name} streamed a request nobody follows.`);
    }

    // An organization that may not stream still gets its draft, in one piece.
    refuseStreaming = true;
    seen.length = 0;
    const followed: string[] = [];
    const fallback = await openaiTextProvider.generateStructured({ apiKey: "k" }, request((soFar) => followed.push(soFar)));
    check(JSON.stringify(fallback) === JSON.stringify(DRAFT), "A refused stream did not fall back to the one-piece answer.");
    check(seen.length === 2 && seen[0]!.body.stream === true && !seen[1]!.body.stream, "A refused stream was not asked again without streaming.");
    check((seen[1]!.body.response_format as { type?: string })?.type === "json_schema", "A refused stream also gave up the strict schema.");
    refuseStreaming = false;

    // The event reader on its own: comments, multi-line data, CRLF, a missing final blank line.
    const raw = ": hi\n\ndata: a\ndata: b\n\nevent: x\ndata: c\r\n\r\ndata: d";
    for (let s = 1; s <= 12; s += 1) {
      setProviderHttp({ baseUrl: () => "", fetch: async () => streamResponse(raw, s) });
      const got: string[] = [];
      for await (const payload of requestEvents("openai", "https://x.test", {})) got.push(payload);
      check(got.join("|") === "a\nb|c|d", `Event reader (cut ${s}) read ${JSON.stringify(got)}.`);
    }
    notes.push("Streaming: OpenAI and Gemini streams cut 24 ways parse to the same draft; a refused stream answers in one piece");
  } finally {
    if (previous) setProviderHttp(previous);
  }
}

/** The page's pace: whole words, never far behind, starts over with the writing. */
function checkReveal(): void {
  const story = FINAL_STORY + " " + "and the moon boat sailed on ".repeat(40);
  const words = (text: string) => text.split(/\s+/u).filter(Boolean).length;
  for (let seed = 1; seed <= 30; seed += 1) {
    let state: RevealState = { shown: 0, carry: 0 };
    let previous = "";
    let arrived = 0;
    let s = seed;
    let frames = 0;
    let lastBehind = 0;
    while (state.shown < story.length && frames < 5000) {
      s = (s * 16807) % 2147483647;
      // Bursts: often nothing, sometimes a big piece.
      if (s % 7 === 0) arrived = Math.min(story.length, arrived + (s % 400));
      else if (s % 3 === 0) arrived = Math.min(story.length, arrived + (s % 12));
      const text = story.slice(0, arrived);
      const final = arrived === story.length;
      state = advanceReveal(state, text, previous, 16, final);
      previous = text;
      frames += 1;
      const shownText = text.slice(0, state.shown);
      check(state.shown === 0 || state.shown === text.length || /\s/u.test(text[state.shown] ?? " "), `Reveal (run ${seed}) stopped mid-word at ${state.shown}.`);
      check(text.startsWith(shownText), `Reveal (run ${seed}) showed text the story does not have.`);
      lastBehind = words(text) - words(shownText);
    }
    check(state.shown === story.length, `Reveal (run ${seed}) never finished the story.`);
    check(lastBehind === 0, `Reveal (run ${seed}) ended behind.`);
  }

  // Never far behind: a whole story landing at once is shown within the catch-up time (plus a frame).
  let state: RevealState = { shown: 0, carry: 0 };
  let elapsed = 0;
  while (state.shown < story.length && elapsed < 10_000) {
    state = advanceReveal(state, story, story, 16, true);
    elapsed += 16;
  }
  check(elapsed <= REVEAL_CATCH_UP_SECONDS * 1000 + 32, `A story that arrived at once took ${elapsed}ms to show.`);

  // A word still being written waits; a finished text shows its last word.
  const held = advanceReveal({ shown: 0, carry: 0 }, "Once upon a ti", "", 5000);
  check(held.shown === "Once upon a".length, `A word still being written showed (${held.shown}).`);
  check(advanceReveal(held, "Once upon a time", "Once upon a ti", 5000, true).shown === "Once upon a time".length, "The last word of a finished text was held back.");

  // The writing started over: so does the page.
  const restarted = advanceReveal({ shown: 20, carry: 0 }, "A new beginning here and", "Once upon a time there", 0);
  check(restarted.shown === 0, "The page kept words from a draft that started over.");
  notes.push("Streaming: 30 bursty runs reveal whole words only, catch up within a few seconds and finish with the story");
}

/** The polish: why it is said, what stays on screen, and what the reader is handed at the end. */
function checkPolish(): void {
  const issues = { repairInstruction: "x", wordMiss: 0, missingNames: [], missingMentioned: [], ruleMisses: [], longSentences: 0, longestSentenceWords: 0 };
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
  check(polishReason({ ...issues, wordMiss: 40, missingNames: ["Mia"] }, words(10), 300) === "names", "A missing name was not the reason given first.");
  check(polishReason({ ...issues, wordMiss: 40, ruleMisses: [{ word: "Mommy", use: "Mama" }] }, words(10), 300) === "rules", "A broken parent's rule was not given before the length.");
  check(polishReason({ ...issues, wordMiss: 40 }, words(10), 300) === "longer", "A thin draft was not said to be getting longer.");
  check(polishReason({ ...issues, wordMiss: 40 }, words(400), 300) === "shorter", "A long draft was not said to be getting shorter.");
  check(polishReason({ ...issues, longSentences: 3 }, words(200), 300) === "sentences", "Long sentences were not the reason given.");

  const at = 4242;
  startStoryStream("book", at);
  updateStoryStream(at, { title: "The Moon Boat", story: "Once there was a boat." });
  polishStoryStream(at, "longer");
  let s = useStoryStream.getState();
  check(s.previous === "Once there was a boat." && s.story === "" && s.pass === 1 && s.reason === "longer", "The first draft was not kept, dimmed, for the polish.");
  updateStoryStream(at, { title: "The Mo", story: "" });
  check(useStoryStream.getState().title === "The Moon Boat", "The title blanked while the polish wrote it again.");
  updateStoryStream(at, { title: "The Moon Boat Sails", story: "Once" });
  check(useStoryStream.getState().title === "The Moon Boat Sails", "The polish's new title did not show.");
  check(settleStoryStream(at, "The Moon Boat Sails", "Once there was a boat that sailed.") === true, "A better polish was not revealed.");
  s = useStoryStream.getState();
  check(s.settling && s.previous === "" && !s.polishing, "A settled polish still showed the old draft.");
  endStoryStream(at);

  startStoryStream("book", at + 1);
  updateStoryStream(at + 1, { title: "T", story: "First draft." });
  polishStoryStream(at + 1, "sentences");
  check(settleStoryStream(at + 1, "T", "First draft.") === false && useStoryStream.getState().startedAt === null, "A first draft that was kept was revealed a second time.");
  // Lines fixed in place: nothing was streamed, so the story is not typed out again.
  startStoryStream("book", at + 2);
  updateStoryStream(at + 2, { title: "T", story: "Mia ran. The sun was big." });
  polishStoryStream(at + 2, "lineEdit");
  check(
    settleStoryStream(at + 2, "T", "Mia ran. The sun was huge and warm.") === false && useStoryStream.getState().startedAt === null,
    "A draft with a few lines polished was revealed again from its first word.",
  );
  // A rewrite that lost to the draft before it: the kept story comes back whole, not typed out again.
  startStoryStream("book", at + 3);
  updateStoryStream(at + 3, { title: "T", story: "Mia ran. The sun was big." });
  polishStoryStream(at + 3, "revision");
  updateStoryStream(at + 3, { title: "T", story: "One morning Mia raced down" });
  check(
    settleStoryStream(at + 3, "T", "Mia ran. The sun was huge.") === false && useStoryStream.getState().startedAt === null,
    "A dropped rewrite restarted the reveal of the story that was kept.",
  );
  // The rewrite that wins is still revealed to its end, its last words included.
  startStoryStream("book", at + 4);
  updateStoryStream(at + 4, { title: "T", story: "Mia ran." });
  polishStoryStream(at + 4, "revision");
  updateStoryStream(at + 4, { title: "T", story: "One morning Mia rac" });
  check(settleStoryStream(at + 4, "T", "One morning Mia raced to the sea.") === true, "A winning rewrite was not revealed to its end.");
  endStoryStream(at + 4);
  notes.push("Streaming: the polish says why, keeps the first draft and its title on screen, and a kept first draft is not revealed twice");
}

export async function checkGuideStream(): Promise<CheckResult> {
  checkPolish();
  checkPartialReads();
  await checkProviders();
  checkReveal();
  return { failures, notes, report: [], cases };
}
