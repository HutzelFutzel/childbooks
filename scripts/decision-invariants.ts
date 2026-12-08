/**
 * Invariants for decision models (`core/ai/decision.ts`) and their first use,
 * "story or idea" (`core/guide/openingRead.ts`).
 *
 * What these hold:
 *
 * - the Gemini Decisions adapter sends the documented request and reads only an
 *   answer that fits the question; any other answer is an error, never a guess;
 * - a safety refusal, a rate limit, a timeout or a malformed answer is a failure
 *   the LLM answers for, never a reading;
 * - the LLM answers whenever the decision model is off, unset, unreachable,
 *   failing or less sure than the threshold, and the result says why;
 * - a cancel by the caller is passed on, not turned into a second paid call;
 * - the shipped configuration asks Google's decision model for "story or idea",
 *   with the OpenAI lite LLM behind it, and normalizing a document saved before
 *   decisions existed keeps it that way;
 * - the decision call is metered on input tokens and probed before it goes live.
 *
 * Offline and deterministic: every provider answer is recorded.
 */
import { setProviderHttp } from "../books-frontend/src/core/providers/httpContext";
import {
  decisionUsage,
  DECISION_QUESTION_KEY,
  googleDecisionProvider,
} from "../books-frontend/src/core/providers/google/decision";
import { getDecisionProvider, providerHasDecisions } from "../books-frontend/src/core/providers";
import { decideWithFallback, type DecisionPhase } from "../books-frontend/src/core/ai/decision";
import {
  activeModels,
  createDefaultModelConfig,
  decisionParamsFor,
  DECISION_PARAM_LIMITS,
  modelConfigSchema,
  normalizeModelConfig,
  resolveDecisionModel,
  type DecisionResolution,
  type ModelConfig,
} from "../books-frontend/src/core/config/modelConfig";
import { classifyModel, isDecisionModelId } from "../books-frontend/src/core/models/catalog";
import { costKindFor } from "../books-frontend/src/core/config/modelCosts";
import { checksFor, planModelProbes } from "../books-frontend/src/core/ai/modelProbe";
import {
  decideOpeningKind,
  OPENING_DECISION_KEY,
  openingDecisionQuestion,
} from "../books-frontend/src/core/guide/openingRead";
import { ProviderError } from "../books-frontend/src/core/errors";
import type { DecisionQuestion } from "../books-frontend/src/core/providers/types";

const failures: string[] = [];
let cases = 0;
// AbortSignal.timeout does not keep Node alive; a "hung" provider would end the run instead of timing out.
const keepAlive = setInterval(() => {}, 1_000);

function check(ok: boolean, message: string): void {
  cases += 1;
  if (!ok) failures.push(message);
}

// ---- A recorded Decisions API --------------------------------------------------------------------

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: { model: string; input: string; questions: Record<string, Record<string, unknown>> };
}

type Reply = { status: number; body: unknown } | Error | "hang";

let replies: Reply[] = [];
let sent: Sent[] = [];

setProviderHttp({
  baseUrl: () => "https://decisions.test",
  fetch: async (url, init) => {
    sent.push({
      url,
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
      body: JSON.parse(String(init?.body ?? "{}")),
    });
    const reply = replies.shift() ?? { status: 500, body: { error: { message: "no recorded reply" } } };
    if (reply instanceof Error) throw reply;
    if (reply === "hang") {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "Content-Type": "application/json" } });
  },
});

function record(...next: Reply[]): void {
  replies = [...next];
  sent = [];
}

const CREDS = { apiKey: "test-key" };
const CHOICE: Record<string, DecisionQuestion> = {
  pick: { type: "choice", instructions: "Which fruit?", options: { apple: "An apple", pear: "A pear", none: "Neither" } },
};

function choiceReply(choice: string, confidence: number, extra: Record<string, unknown> = {}) {
  const rest = (1 - confidence) / 2;
  const probabilities: Record<string, number> = { apple: rest, pear: rest, none: rest };
  probabilities[choice] = confidence;
  return {
    status: 200,
    body: {
      answers: { pick: { type: "choice", choice, probabilities, confidence, ...extra } },
      usage: { total_input_tokens: 42, total_output_tokens: 0 },
    },
  };
}

async function attempt<T>(fn: () => Promise<T>): Promise<T | Error> {
  return fn().catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
}

const decide = (questions = CHOICE, input = "A red apple.") =>
  attempt(() => googleDecisionProvider.decide(CREDS, { model: "gemini-decision-1", input, questions }));

// ---- The adapter ---------------------------------------------------------------------------------
{
  record(choiceReply("apple", 0.9));
  const out = await decide();
  const req = sent[0];
  check(req?.url === "https://decisions.test/v1beta/decisions", "The decision call does not go to /v1beta/decisions.");
  check(req?.headers["x-goog-api-key"] === "test-key", "The decision call does not send the key in x-goog-api-key.");
  check(req?.body.model === "gemini-decision-1" && req.body.input === "A red apple.", "The decision request lost its model or input.");
  const wire = req?.body.questions.pick;
  check(
    wire?.type === "choice" && JSON.stringify(wire.criteria) === JSON.stringify(CHOICE.pick.type === "choice" ? CHOICE.pick.options : null),
    "A choice question is not sent with its options as criteria.",
  );
  check(
    !(out instanceof Error) && out.answers.pick?.type === "choice" && out.answers.pick.choice === "apple" && out.inputTokens === 42,
    "A well-formed choice answer was not read.",
  );

  record({
    status: 200,
    body: { answers: { ok: { type: "noul", noul: 0.2, confidence: 0.8 } }, usage: { total_input_tokens: 5 } },
  });
  const yes = await decide({ ok: { type: "yesNo", instructions: "Is it fine?" } });
  check(sent[0]?.body.questions.ok?.type === "noul", "A yes/no question is not sent as a noul question.");
  check(!(yes instanceof Error) && yes.answers.ok?.type === "yesNo" && yes.answers.ok.yes === 0.2, "A yes/no answer was not read.");

  record({
    status: 200,
    body: { answers: { lvl: { type: "score", score: 1.4, legend: {}, probabilities: { "0": 0.1, "1": 0.4, "2": 0.5 }, confidence: 0.5 } } },
  });
  const score = await decide({ lvl: { type: "score", instructions: "How long?", levels: ["short", "medium", "long"] } });
  check(
    JSON.stringify(sent[0]?.body.questions.lvl?.criteria) === JSON.stringify(["short", "medium", "long"]),
    "A score question is not sent with its ordered levels.",
  );
  check(!(score instanceof Error) && score.answers.lvl?.type === "score", "A score answer was not read.");

  // Answers that do not fit the question are errors, never readings.
  record(choiceReply("banana", 0.9));
  const offList = await decide();
  check(offList instanceof ProviderError && offList.kind === "parse", "A choice that was not offered was accepted.");

  record({ status: 200, body: { answers: {} } });
  const missing = await decide();
  check(missing instanceof ProviderError && missing.kind === "parse", "A response that skipped a question was accepted.");

  record({ status: 200, body: { answers: { pick: { type: "noul", noul: 0.5, confidence: 0.5 } } } });
  const wrongType = await decide();
  check(wrongType instanceof ProviderError && wrongType.kind === "parse", "An answer of another type was accepted.");

  record(choiceReply("apple", 1.7));
  const outOfRange = await decide();
  check(outOfRange instanceof ProviderError, "A probability above 1 was accepted.");

  // Requests the API would refuse are refused before they cost a call.
  record(choiceReply("apple", 0.9));
  const blank = await decide(CHOICE, "   ");
  check(blank instanceof ProviderError && blank.kind === "invalid_request" && sent.length === 0, "A blank input was sent.");
  const badKey = await decide({ "bad key!": CHOICE.pick });
  check(badKey instanceof ProviderError && sent.length === 0, "A question key outside [A-Za-z0-9_-] was sent.");
  const oneOption = await decide({ pick: { type: "choice", instructions: "?", options: { only: "One" } } });
  check(oneOption instanceof ProviderError && sent.length === 0, "A choice with one option was sent.");
  check(DECISION_QUESTION_KEY.test("opening") && !DECISION_QUESTION_KEY.test(""), "The question key pattern is wrong.");

  // Errors keep their kind, so the fallback and the logs say what happened.
  record({ status: 400, body: { error: { code: "safety", message: "Blocked" } } });
  const safety = await decide();
  check(
    safety instanceof ProviderError && safety.kind === "invalid_request" && /refused the input \(safety\)/.test(safety.message),
    "A safety refusal is not reported as one.",
  );
  record({ status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota" } } });
  const limited = await decide();
  check(limited instanceof ProviderError && limited.kind === "rate_limit", "A 429 is not a rate limit.");
  record({ status: 401, body: { error: { message: "bad key" } } });
  const auth = await decide();
  check(auth instanceof ProviderError && auth.kind === "auth", "A 401 is not an auth error.");

  check(Boolean(getDecisionProvider("google")) && providerHasDecisions("google"), "Google has no decision provider.");
  check(!getDecisionProvider("openai") && !providerHasDecisions("openai"), "OpenAI claims a decision API.");
}

// ---- Metering ------------------------------------------------------------------------------------
{
  const usage = decisionUsage({ answers: {}, usage: { total_input_tokens: 120, total_output_tokens: 0 } });
  check(usage?.inputTokens === 120 && usage.outputTokens === 0, "Decision usage is not read from usage.total_input_tokens.");
  check(decisionUsage({ answers: {} }) === null, "A decision response without usage was metered.");
  check(costKindFor("decision") === "text" && costKindFor("image") === "image", "A decision model is not priced on a text row.");
}

// ---- Falling back --------------------------------------------------------------------------------
{
  const cfg = createDefaultModelConfig();
  const resolution = resolveDecisionModel(cfg, "guideReadOpening");
  const phases: DecisionPhase[] = [];
  let llmCalls = 0;
  const run = (over: Partial<Parameters<typeof decideWithFallback<string>>[0]> = {}) =>
    attempt(() =>
      decideWithFallback<string>({
        resolution,
        credentials: () => CREDS,
        input: "A red apple.",
        questions: CHOICE,
        read: (answers) => {
          const a = answers.pick;
          return a?.type === "choice" ? { value: a.choice, confidence: a.confidence } : null;
        },
        fallback: async () => {
          llmCalls += 1;
          return "llm";
        },
        scope: (phase, _ms, fn) => {
          phases.push(phase);
          return fn();
        },
        ...over,
      }),
    );
  const reset = (...next: Reply[]) => {
    record(...next);
    phases.length = 0;
    llmCalls = 0;
  };

  reset(choiceReply("apple", 0.95));
  const sure = await run();
  check(
    !(sure instanceof Error) && sure.value === "apple" && sure.source === "decision" && llmCalls === 0,
    "A confident decision was not used, or the LLM was asked anyway.",
  );
  check(phases.join(",") === "decision", "The decision call was not run in its own metered step.");

  reset(choiceReply("apple", 0.55));
  const unsure = await run();
  check(
    !(unsure instanceof Error) && unsure.value === "llm" && unsure.fallbackReason === "undecided" && unsure.decisionConfidence === 0.55,
    "An unsure decision was used instead of the LLM.",
  );
  check(phases.join(",") === "decision,fallback", "The fallback was not run in its own metered step.");

  for (const [label, reply] of [
    ["safety refusal", { status: 400, body: { error: { code: "safety", message: "Blocked" } } }],
    ["rate limit", { status: 429, body: { error: { message: "Quota" } } }],
    ["server error", { status: 503, body: { error: { message: "Overloaded" } } }],
    ["malformed answer", { status: 200, body: { answers: { pick: { type: "choice", choice: "kiwi", probabilities: {}, confidence: 1 } } } }],
    ["network failure", new TypeError("fetch failed")],
  ] as const) {
    reset(reply as Reply);
    const out = await run();
    check(
      !(out instanceof Error) && out.value === "llm" && out.fallbackReason === "error" && Boolean(out.decisionError),
      `A ${label} from the decision model did not fall back to the LLM with its reason.`,
    );
  }

  reset("hang");
  const slow = await run({ resolution: { ...resolution, params: { ...resolution.params, timeoutMs: 50 } } as DecisionResolution });
  check(!(slow instanceof Error) && slow.value === "llm" && slow.fallbackReason === "error", "A decision model past its timeout did not fall back.");

  reset(choiceReply("apple", 0.95));
  const unreadable = await run({ read: () => null });
  check(!(unreadable instanceof Error) && unreadable.fallbackReason === "undecided", "An answer that settles nothing was used.");
  const throwing = await (reset(choiceReply("apple", 0.95)), run({ read: () => { throw new Error("odd"); } }));
  check(!(throwing instanceof Error) && throwing.fallbackReason === "error", "An answer the reader rejected was used.");

  reset(choiceReply("apple", 0.95));
  const noKey = await run({ credentials: () => null });
  check(!(noKey instanceof Error) && noKey.fallbackReason === "noProvider" && sent.length === 0, "A decision was sent without a key.");

  const off = normalizeModelConfig({ ...cfg, decisionBindings: { guideReadOpening: { ...cfg.decisionBindings.guideReadOpening, enabled: false } } });
  reset(choiceReply("apple", 0.95));
  const disabled = await run({ resolution: resolveDecisionModel(off, "guideReadOpening") });
  check(!(disabled instanceof Error) && disabled.fallbackReason === "disabled" && sent.length === 0, "A switched-off decision model was asked.");

  const empty = normalizeModelConfig({ ...cfg, slots: { ...cfg.slots, decision: { ...cfg.slots.decision, google: { standard: "" } } } });
  check(resolveDecisionModel(empty, "guideReadOpening").kind === "none", "An empty decision slot resolved to a model.");
  check(
    resolveDecisionModel(cfg, "guideReadOpening", (p) => p !== "google").kind === "none",
    "A decision model was resolved on a provider without a key.",
  );

  // The caller's own cancel is passed on, not paid for twice.
  reset("hang");
  const controller = new AbortController();
  const pending = run({ signal: controller.signal });
  setTimeout(() => controller.abort(new DOMException("Cancelled", "AbortError")), 20);
  const cancelled = await pending;
  check(cancelled instanceof Error && llmCalls === 0, "A cancelled decision went on to ask the LLM.");

  // Whatever the LLM throws is the caller's.
  reset(choiceReply("apple", 0.3));
  const llmDown = await run({ fallback: async () => { throw new ProviderError("down", { kind: "transient", provider: "openai" }); } });
  check(llmDown instanceof ProviderError, "A failing fallback LLM was swallowed.");
}

// ---- Configuration -------------------------------------------------------------------------------
{
  const cfg = createDefaultModelConfig();
  check(cfg.slots.decision.google.standard === "gemini-decision-1", "Google's decision slot does not ship with gemini-decision-1.");
  check(cfg.slots.decision.openai.standard === "", "OpenAI ships with a decision model it has no API for.");
  const binding = cfg.decisionBindings.guideReadOpening;
  check(binding.provider === "google" && binding.enabled, "Story or idea does not ask the decision model by default.");
  const resolved = resolveDecisionModel(cfg, "guideReadOpening");
  check(resolved.kind === "model" && resolved.selection.id === "gemini-decision-1", "Story or idea does not resolve to gemini-decision-1.");
  check(resolved.fallback === "guideReadOpening", "Story or idea has no LLM behind its decision.");
  const params = decisionParamsFor(cfg, "guideReadOpening");
  check(params.minConfidence >= 0.75 && params.timeoutMs <= 3_000, "Story or idea waits too long or settles for too little.");

  // The shipped document must pass the save validation as it stands.
  const shipped = modelConfigSchema.safeParse(cfg);
  check(shipped.success, `The shipped model configuration does not validate: ${shipped.success ? "" : shipped.error.message.slice(0, 200)}`);

  // A document saved before decisions existed.
  const legacy = JSON.parse(JSON.stringify(cfg)) as Record<string, unknown> & { slots: Record<string, unknown> };
  delete legacy.decisionBindings;
  delete legacy.decisionParams;
  delete legacy.slots.decision;
  check(modelConfigSchema.safeParse(legacy).success, "A model document without decisions no longer validates.");
  const upgraded = normalizeModelConfig(legacy as unknown as ModelConfig);
  check(
    upgraded.slots.decision.google.standard === "gemini-decision-1" && upgraded.decisionBindings.guideReadOpening.enabled,
    "Normalizing an older document did not add the shipped decision setup.",
  );

  // Junk is repaired, not trusted.
  const junk = normalizeModelConfig({
    ...cfg,
    decisionBindings: { guideReadOpening: { provider: "nobody", speed: "warp", enabled: "yes" } },
    decisionParams: { guideReadOpening: { minConfidence: 7, timeoutMs: -3 } },
  } as unknown as ModelConfig);
  const repaired = decisionParamsFor(junk, "guideReadOpening");
  check(
    repaired.minConfidence <= DECISION_PARAM_LIMITS.minConfidence.max && repaired.timeoutMs >= DECISION_PARAM_LIMITS.timeoutMs.min,
    "Out-of-range decision parameters were kept.",
  );
  check(["google", "openai"].includes(junk.decisionBindings.guideReadOpening.provider), "An unknown decision provider was kept.");

  const active = activeModels(cfg).filter((m) => m.modality === "decision");
  check(active.length === 1 && active[0]?.modelId === "gemini-decision-1", "The enabled decision model is not among the active models.");
  const offCfg = normalizeModelConfig({ ...cfg, decisionBindings: { guideReadOpening: { ...binding, enabled: false } } });
  check(!activeModels(offCfg).some((m) => m.modality === "decision"), "A switched-off decision model is still active (priced and checked).");

  // The catalog tells decision models apart.
  check(isDecisionModelId("gemini-decision-1") && !isDecisionModelId("gemini-2.5-flash"), "Decision model ids are not recognized.");
  check(classifyModel("google", { id: "gemini-decision-1" })?.modality === "decision", "gemini-decision-1 is not classified as a decision model.");

  // The live check before saving.
  const plans = planModelProbes(cfg).filter((p) => p.kind === "decision");
  check(plans.length === 1 && plans[0]?.modelId === "gemini-decision-1", "The decision model is not checked before it goes live.");
  check(plans[0] ? checksFor(plans[0]).join(",") === "decide" : false, "The decision check is not one decide call.");
  check(!planModelProbes(offCfg).some((p) => p.kind === "decision"), "A switched-off decision model is still checked.");
}

// ---- Story or idea -------------------------------------------------------------------------------
{
  const NILE =
    "My son Nile is 2. We are moving to Heidelberg and I want a story that explains saying goodbye to his grandparents and starting at a new school in the mountains.";
  const q = openingDecisionQuestion(NILE, "guided");
  const question = q?.questions[OPENING_DECISION_KEY];
  check(q?.input === NILE, "The message is not sent to the decision model as written.");
  check(
    question?.type === "choice" && Object.keys(question.options).sort().join(",") === "request,story,unclear",
    "Story or idea does not offer story, request and unclear.",
  );
  check(question?.type === "choice" && /Guide me/.test(question.instructions), "The road the parent chose is not put to the decision model.");
  check(openingDecisionQuestion("   ", null) === null, "An empty message became a decision question.");

  const cfg = createDefaultModelConfig();
  const reading = (kind: string, confidence: number) => ({
    status: 200,
    body: {
      answers: { [OPENING_DECISION_KEY]: { type: "choice", choice: kind, probabilities: { story: 0, request: 0, unclear: 0, [kind]: confidence }, confidence } },
      usage: { total_input_tokens: 80 },
    },
  });
  let llm = 0;
  const opening = (resolution = resolveDecisionModel(cfg, "guideReadOpening")) =>
    decideOpeningKind({
      text: NILE,
      entry: "guided",
      resolution,
      credentials: () => CREDS,
      fallback: async () => {
        llm += 1;
        return { kind: "request", confidence: 0.9 };
      },
    });

  record(reading("request", 0.93));
  llm = 0;
  const byDecision = await opening();
  check(
    byDecision.source === "decision" && byDecision.value.kind === "request" && byDecision.value.confidence === 0.93 && llm === 0,
    "A sure decision on a request was not used.",
  );

  record(reading("story", 0.6));
  llm = 0;
  const byLlm = await opening();
  check(byLlm.source === "fallback" && byLlm.fallbackReason === "undecided" && llm === 1, "An unsure decision did not ask the LLM.");

  record({ status: 400, body: { error: { code: "prohibited_content", message: "Blocked" } } });
  llm = 0;
  const refused = await opening();
  check(refused.source === "fallback" && refused.fallbackReason === "error" && llm === 1, "A refused decision did not ask the LLM.");

  record(reading("unclear", 0.9));
  const unclear = await opening();
  check(unclear.source === "decision" && unclear.value.kind === "unclear", "A sure 'unclear' was not passed on (the parent is then asked).");

  record(reading("story", 0.95));
  llm = 0;
  const off = await opening({ ...resolveDecisionModel(cfg, "guideReadOpening"), kind: "none", reason: "disabled" } as DecisionResolution);
  check(off.source === "fallback" && off.fallbackReason === "disabled" && sent.length === 0 && llm === 1, "A switched-off decision model was asked.");
}

clearInterval(keepAlive);

const report = [
  "Decisions: Gemini adapter request and answer validation, safety/rate-limit/timeout errors, metering on input tokens",
  "Decisions: the LLM answers when the decision model is off, unset, keyless, failing, late or unsure; cancels are passed on",
  "Decisions: shipped and upgraded configuration, live check before saving; story-or-idea asks the decision model first",
];

if (failures.length) {
  console.error(`✗ ${failures.length} of ${cases} decision checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`✓ ${cases} decision checks passed`);
  for (const line of report) console.log(`  ${line}`);
}
