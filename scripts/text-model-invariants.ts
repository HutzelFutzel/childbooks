/**
 * Invariants for sending one request shape to every generation of text model.
 *
 * What an operator would notice, and what these hold:
 *
 * - switching a slot from an old model to a new one (or back) never turns a
 *   working action into a 400: a reasoning level a model does not take is
 *   snapped to one it does, and `temperature` never reaches a model that
 *   refuses it while it is thinking;
 * - a model nobody has written down yet runs on its family's profile, and a
 *   refusal from the API is learned once and not repeated;
 * - GPT Image 2.6 gets the quality ladder 2.5 has.
 *
 * Offline and deterministic: only the request builder is exercised.
 */
import {
  learnFromRejection,
  prepareTextRequest,
  resetLearnedTextCapabilities,
  type PreparedTextRequest,
} from "../books-frontend/src/core/providers/textParams";
import { textCapabilitiesFor } from "../books-frontend/src/core/config/textModelCapabilities";
import { capabilitiesFor } from "../books-frontend/src/core/config/modelCapabilities";
import {
  activeModels,
  createDefaultModelConfig,
  modelConfigSchema,
  normalizeModelConfig,
  resolveTextModel,
  type TextCallParams,
} from "../books-frontend/src/core/config/modelConfig";
import { createDefaultGenerationTuningConfig } from "../books-frontend/src/core/config/generationTuning";
import {
  changedProbePlans,
  checksFor,
  plannedProbe,
  planModelProbes,
  probeProblems,
  receiptKey,
  receiptUsable,
  runProbe,
  runProbeCheck,
  PROBE_RECEIPT_TTL_MS,
  decideRunOutcome,
  type ModelCheckRun,
  type ProbeCheck,
  type ProbeDeps,
} from "../books-frontend/src/core/ai/modelProbe";
import { ALL_IMAGE_ACTION_IDS, ALL_TEXT_ACTION_IDS } from "../books-frontend/src/core/ai/actions";
import { openaiImageProvider, openaiTextProvider } from "../books-frontend/src/core/providers/openai";
import { ProviderError } from "../books-frontend/src/core/errors";
import {
  fallbackTextSlot,
  isModelGoneResponse,
  requestModelOf,
  textSlotsNaming,
  withRequestModel,
} from "../books-frontend/src/core/providers/modelGone";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const failures: string[] = [];
let cases = 0;
function check(condition: boolean, message: string): void {
  cases += 1;
  if (!condition) failures.push(message);
}

const CHAT = "https://api.openai.com/v1/chat/completions";
const RESPONSES = "https://api.openai.com/v1/responses";
const gemini = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

/** What the OpenAI adapter sends for a structured call: a temperature is always on it. */
function openai(model: string, params: TextCallParams, url = CHAT): { prepared: PreparedTextRequest; body: Record<string, unknown> } {
  const prepared = prepareTextRequest("openai", url, JSON.stringify({ model, messages: [], temperature: 0.4 }), params);
  return { prepared, body: JSON.parse(prepared.body) as Record<string, unknown> };
}

function google(model: string, params: TextCallParams): Record<string, unknown> {
  const body = prepareTextRequest("google", gemini(model), JSON.stringify({ generationConfig: {} }), params).body;
  return (JSON.parse(body) as { generationConfig: Record<string, unknown> }).generationConfig;
}

const effort = (model: string, reasoning: TextCallParams["reasoning"]) => openai(model, { reasoning }).body.reasoning_effort;
const hasTemperature = (model: string, params: TextCallParams) => "temperature" in openai(model, params).body;

// --- Every OpenAI generation, one request shape -----------------------------------------------------
{
  resetLearnedTextCapabilities();
  // Classic chat models: no reasoning field (it would be the error), sampling as asked.
  check(effort("gpt-4o", "medium") === undefined, "gpt-4o was sent a reasoning level.");
  check(openai("gpt-4.1", { temperature: 0.2 }).body.temperature === 0.2, "gpt-4.1 lost its temperature.");

  // o-series and GPT-5: reasoning only, never sampling.
  check(effort("o3", "none") === "low", "o3 was sent a level it does not take.");
  check(!hasTemperature("o3", {}), "temperature reached o3.");
  check(effort("gpt-5", "none") === "minimal", "gpt-5 did not get its lowest level.");
  check(effort("gpt-5-mini-2025-08-07", "xhigh") === "high", "A dated gpt-5 snapshot was sent a level above its highest.");
  check(!hasTemperature("gpt-5", { reasoning: "minimal", temperature: 0.3 }), "temperature reached gpt-5.");

  // GPT-5.1+: sampling only with reasoning off.
  check(effort("gpt-5.1", "none") === "none" && hasTemperature("gpt-5.1", { reasoning: "none" }), "gpt-5.1 lost reasoning none or its temperature.");
  check(!hasTemperature("gpt-5.1", { reasoning: "medium" }), "temperature reached gpt-5.1 while it was thinking.");

  // GPT-6 Sol and Luna (original): `none` works and carries temperature; `minimal` is gone.
  check(effort("gpt-6-sol", "none") === "none" && hasTemperature("gpt-6-sol", { reasoning: "none" }), "gpt-6-sol lost reasoning none.");
  check(effort("gpt-6-luna-2026-09-22", "none") === "none", "A dated gpt-6-luna snapshot lost reasoning none.");
  check(effort("gpt-6-sol", "minimal") === "low", "`minimal` reached GPT-6, which has no such level.");
  check(effort("gpt-6-sol", "max") === "max", "GPT-6 lost its max level.");

  // GPT-6.1+ Sol and Astra refuse `none`: the marketingTranslate default must not be a 400.
  check(effort("gpt-6.2-sol", "none") === "low", "`none` reached gpt-6.2-sol, which refuses it.");
  check(effort("gpt-6-astra", "none") === "low", "`none` reached GPT-6 Astra, which refuses it.");
  check(!hasTemperature("gpt-6.2-sol", { reasoning: "none", temperature: 0 }), "temperature reached gpt-6.2-sol while it was thinking.");

  // The blocker this was written for: a structured call with no per-action parameters at all.
  check(!hasTemperature("gpt-6.2-sol", {}), "The adapter's default temperature reached a thinking GPT-6 model.");
  check(!hasTemperature("gpt-6-luna", {}), "temperature reached gpt-6-luna at its default (medium) reasoning.");

  // A generation nobody wrote down yet runs on the newest family's rules.
  check(effort("gpt-7-nova", "medium") === "medium" && !hasTemperature("gpt-7-nova", {}), "A future GPT model did not inherit the GPT-6 rules.");

  // The Responses API names the same thing differently.
  const responses = openai("gpt-6.2-sol", { reasoning: "high", maxOutputTokens: 900 }, RESPONSES).body;
  check(
    (responses.reasoning as { effort?: string } | undefined)?.effort === "high" && responses.max_output_tokens === 900 && !("reasoning_effort" in responses),
    "The Responses API body was not shaped for it.",
  );

  // Image requests are not text requests.
  const image = prepareTextRequest("openai", CHAT, JSON.stringify({ model: "gpt-image-2.6-sunburst", temperature: 1 }), { reasoning: "none" });
  check(JSON.parse(image.body).temperature === 1 && !image.model, "An image-model body was rewritten.");
}

// --- Gemini keeps working, and takes the new upper levels ------------------------------------------
{
  resetLearnedTextCapabilities();
  const level = (model: string, reasoning: TextCallParams["reasoning"]) =>
    (google(model, { reasoning }).thinkingConfig as { thinkingLevel?: string } | undefined)?.thinkingLevel;
  const budget = (model: string, reasoning: TextCallParams["reasoning"]) =>
    (google(model, { reasoning }).thinkingConfig as { thinkingBudget?: number } | undefined)?.thinkingBudget;
  check(level("gemini-3.5-flash-lite", "none") === "minimal", "Gemini 3 lost its minimal floor.");
  check(level("gemini-3.8-flash", "minimal") === "low", "`minimal` reached a Gemini model known to refuse it.");
  check(level("gemini-3.8-flash", "max") === "high", "A GPT-6-only level reached Gemini.");
  check(budget("gemini-2.5-flash", "none") === 0, "Gemini 2.5 Flash could not switch thinking off.");
  check((budget("gemini-2.5-pro", "none") ?? 0) > 0, "Gemini 2.5 Pro was sent a zero thinking budget.");
  check(google("gemini-2.0-flash", { reasoning: "high" }).thinkingConfig === undefined, "A model without thinking was sent a thinking setting.");
  check(google("gemini-3.8-flash", { reasoning: "low", temperature: 0.7 }).temperature === 0.7, "Gemini lost its temperature.");

  // Gemini 4: `low` is the floor (`minimal` is an error), sampling is removed,
  // and only Neon and Hydrogen take `xhigh`.
  check(level("gemini-4-hydrogen", "none") === "low", "`minimal` reached Gemini 4 Hydrogen.");
  check(level("gemini-4-carbon", "minimal") === "low", "`minimal` reached Gemini 4 Carbon.");
  check(level("gemini-4-neon", "xhigh") === "xhigh", "Gemini 4 Neon lost `xhigh`.");
  check(level("gemini-4-hydrogen", "max") === "xhigh", "Gemini 4 Hydrogen was not sent its highest level.");
  check(level("gemini-4-argon", "xhigh") === "high", "`xhigh` reached Gemini 4 Argon.");
  check(level("gemini-3.1-pro-preview", "xhigh") === "high", "`xhigh` reached Gemini 3.");
  check(
    !("temperature" in google("gemini-4-hydrogen", { reasoning: "low", temperature: 0.7 })),
    "temperature reached Gemini 4.",
  );
}

// --- On Gemini, thinking shares maxOutputTokens: the answer's budget gets room to think on top -----
{
  resetLearnedTextCapabilities();
  const ceiling = (model: string, params: TextCallParams, written?: number) => {
    const body = JSON.stringify({ generationConfig: written === undefined ? {} : { maxOutputTokens: written } });
    const sent = JSON.parse(prepareTextRequest("google", gemini(model), body, params).body) as { generationConfig: { maxOutputTokens?: number } };
    return sent.generationConfig.maxOutputTokens;
  };
  // gemini-3.8-flash at medium has spent 15 724 thinking tokens on one page plan.
  check((ceiling("gemini-3.8-flash", { reasoning: "medium" }, 16_384) ?? 0) >= 16_384 + 16_000, "A Gemini 3 plan call was left no room to think.");
  check((ceiling("gemini-3.8-flash", { reasoning: "medium" }, 2_048) ?? 0) >= 2_048 + 16_000, "A short Gemini 3 call was left no room to think.");
  check((ceiling("gemini-3.8-flash", {}, 2_048) ?? 0) > 2_048, "A Gemini 3 call at the model's default thinking got no room for it.");
  check(ceiling("gemini-2.5-flash", { reasoning: "medium" }, 2_048) === 2_048 + 4_096, "Gemini 2.5 was not given exactly its thinking budget on top.");
  check(ceiling("gemini-2.5-flash", { reasoning: "none" }, 2_048) === 2_048, "Gemini 2.5 with thinking off got thinking room.");
  check(ceiling("gemini-2.0-flash", { reasoning: "high" }, 2_048) === 2_048, "A Gemini model without thinking got thinking room.");
  check(ceiling("gemini-3.8-flash", { reasoning: "medium", maxOutputTokens: 600 }) !== undefined && ceiling("gemini-3.8-flash", { reasoning: "medium", maxOutputTokens: 600 })! > 600, "An admin's answer budget on Gemini got no room to think.");
  check((ceiling("gemini-4-neon", { reasoning: "xhigh" }, 60_000) ?? 0) <= 65_536, "A Gemini budget went past the model's output ceiling.");
  check(ceiling("gemini-3.8-flash", { reasoning: "medium" }) === undefined, "A Gemini call without a budget was given one.");
}

// --- What nobody wrote down is learned from the API, once ------------------------------------------
{
  resetLearnedTextCapabilities();
  // A level the profile thought fine is refused: the next request goes one level up.
  const first = openai("gpt-6.9-nova", { reasoning: "low" }).prepared;
  check(first.reasoning === "low", "The unknown model did not start at the requested level.");
  check(
    learnFromRejection("openai", first, 400, "Unsupported value: 'reasoning_effort' does not support 'low' with this model. Supported values are: 'medium', 'high'."),
    "A refused reasoning level was not learned.",
  );
  check(openai("gpt-6.9-nova", { reasoning: "low" }).prepared.reasoning === "medium", "A learned refusal was sent again.");

  // A refused temperature on a model believed to take it.
  const sampled = openai("gpt-4.5-preview", {}).prepared;
  check(sampled.sampling, "The classic model did not send its temperature.");
  check(
    learnFromRejection("openai", sampled, 400, "Unsupported value: 'temperature' does not support 0.4 with this model. Only the default (1) value is supported."),
    "A refused temperature was not learned.",
  );
  const unsampled = openai("gpt-4.5-preview", {}).prepared;
  check(!unsampled.sampling && !("temperature" in JSON.parse(unsampled.body)), "A learned temperature refusal was sent again.");
  check(!learnFromRejection("openai", unsampled, 400, "Unsupported value: 'temperature'…"), "A retry was offered that would change nothing.");

  // The reasoning field itself is unknown to the model.
  const unknownField = openai("gpt-7-mini", { reasoning: "medium" }).prepared;
  check(
    learnFromRejection("openai", unknownField, 400, "Unsupported parameter: 'reasoning_effort' is not supported with this model."),
    "An unknown reasoning parameter was not learned.",
  );
  check(effort("gpt-7-mini", "medium") === undefined, "A refused reasoning parameter was sent again.");

  // Not every 400 is ours to fix.
  const ok = openai("gpt-6.2-sol", { reasoning: "high" }).prepared;
  check(!learnFromRejection("openai", ok, 400, "Invalid schema for response_format 'x'."), "A schema error was taken for a refused setting.");
  check(!learnFromRejection("openai", ok, 500, "reasoning is not supported"), "A server error was taken for a refused setting.");
  const top = openai("gpt-6.2-sol", { reasoning: "max" }).prepared;
  check(top.reasoning === "max" && !learnFromRejection("openai", top, 400, "Unsupported value: 'reasoning_effort' does not support 'max'."), "A retry was offered above the highest level.");
  resetLearnedTextCapabilities();
}

// --- The written-down profiles ---------------------------------------------------------------------
{
  check(textCapabilitiesFor("openai", "gpt-6.2-sol").profile === "openai-gpt-6", "gpt-6.2-sol did not resolve to the GPT-6 profile.");
  check(textCapabilitiesFor("openai", "gpt-6-luna").profile === "openai-gpt-6-sol-luna", "gpt-6-luna did not resolve to its own profile.");
  check(textCapabilitiesFor("openai", "custom-gpt-6-wrapper").profile === "openai-chat", "Profile matching is not anchored.");
}

// --- The gate reads stored results: what counts, and what blocks a save ------------------------------
{
  const plan = planModelProbes(createDefaultModelConfig(), createDefaultGenerationTuningConfig()).find((p) => p.kind === "image")!;
  const now = Date.now();
  const at = (status: ProbeCheck["status"], age = 0): ProbeCheck => ({ name: "generate", status, durationMs: 1, at: now - age });
  check(receiptUsable(at("pass"), now) && receiptUsable(at("corrected"), now), "A passing result was not accepted.");
  check(!receiptUsable(at("fail"), now), "A failed result let a save through.");
  check(!receiptUsable(at("pass", PROBE_RECEIPT_TTL_MS + 1), now), "An expired result let a save through.");

  const names = checksFor(plan);
  const allPassed = Object.fromEntries(names.map((n) => [receiptKey(plan.signature, n), { ...at("pass"), name: n }]));
  check(probeProblems([plannedProbe(plan, allPassed)], now).length === 0, "A fully checked call shape still blocked the save.");
  const oneMissing = { ...allPassed };
  delete oneMissing[receiptKey(plan.signature, names[names.length - 1]!)];
  const missing = probeProblems([plannedProbe(plan, oneMissing)], now);
  check(missing.length === 1 && /not been checked/.test(missing[0]!), "An unchecked call did not block the save.");
  const oneFailed = { ...allPassed, [receiptKey(plan.signature, names[0]!)]: { ...at("fail"), name: names[0]!, detail: "HTTP 400 — nope" } };
  const failedProblems = probeProblems([plannedProbe(plan, oneFailed)], now);
  check(failedProblems.length === 1 && /failed: HTTP 400/.test(failedProblems[0]!), "A failed call did not block the save with the provider's words.");
  check(
    plannedProbe(plan, allPassed).checks.every((c) => c.receipt) && plannedProbe(plan, {}).checks.every((c) => !c.receipt),
    "Stored results were not attached to the checks they belong to.",
  );
}

// --- A server run decides once, and publishes only what fully passed ----------------------------------
{
  const result = (status: ProbeCheck["status"]): ProbeCheck => ({ name: "structured", status, durationMs: 1, at: 0 });
  const run = (publish: boolean, states: [ModelCheckRun["checks"][string]["state"], ProbeCheck["status"]?][], status: ModelCheckRun["status"] = "running") => ({
    status,
    publish,
    checks: Object.fromEntries(
      states.map(([state, r], i) => [`k${i}`, { signature: "s", name: "structured" as const, kind: "text" as const, state, ...(r ? { result: result(r) } : {}) }]),
    ),
  });
  check(decideRunOutcome(run(true, [["done", "pass"], ["running"]])).kind === "wait", "A run published before its checks finished.");
  check(decideRunOutcome(run(true, [["done", "pass"], ["queued"]])).kind === "wait", "A queued check was treated as finished.");
  check(decideRunOutcome(run(true, [["done", "pass"], ["done", "corrected"]])).kind === "publish", "A fully passed save-run did not publish.");
  check(decideRunOutcome(run(false, [["done", "pass"]])).kind === "passed", "A check-only run published.");
  const failed = decideRunOutcome(run(true, [["done", "pass"], ["done", "fail"]]));
  check(failed.kind === "failed" && failed.failed === 1, "A save-run with a failed check was not refused.");
  check(decideRunOutcome(run(true, [["done"]])).kind === "failed", "A check without a result counted as passed.");
  for (const status of ["stopped", "publishing", "published", "failed", "conflict"] as const) {
    check(decideRunOutcome(run(true, [["done", "pass"]], status)).kind === "wait", `A ${status} run was decided again (a second publish).`);
  }
  check(decideRunOutcome(run(true, [])).kind === "publish", "A save with nothing left to check did not publish.");
}

// --- GPT Image 2.6 has the 2.5 quality ladder --------------------------------------------------------
{
  const levels = (id: string) => capabilitiesFor({ provider: "openai", id }).outputs.qualityLevels;
  check(levels("gpt-image-2.6-sunburst").includes("max") && levels("gpt-image-2.6-flare").includes("xhigh"), "GPT Image 2.6 lost xhigh/max.");
  check(levels("gpt-image-2.5-sunburst").includes("max"), "GPT Image 2.5 lost xhigh/max.");
  check(!levels("gpt-image-2").includes("xhigh"), "gpt-image-2 was given a quality level it does not have.");
  check(capabilitiesFor({ provider: "openai", id: "gpt-image-2.6-flare" }).traits.latency === "fast", "GPT Image 2.6 Flare lost its fast profile.");
  check(capabilitiesFor({ provider: "openai", id: "gpt-image-2.6-sunburst-2026-11-04" }).outputs.qualityLevels.includes("max"), "A dated 2.6 snapshot lost xhigh/max.");
}

// --- The publish gate: what gets probed, and what a probe concludes ----------------------------------
{
  const base = createDefaultModelConfig();
  const tuning = createDefaultGenerationTuningConfig();
  const plans = planModelProbes(base, tuning);
  // Per kind: a decision action shares its id with the text action that is its LLM fallback.
  const covered = (kind: string, ids: readonly string[]) =>
    ids.every((id) => plans.filter((p) => p.kind === kind && (p.actions as string[]).includes(id)).length === 1);
  check(covered("text", ALL_TEXT_ACTION_IDS) && covered("image", ALL_IMAGE_ACTION_IDS), "An action is probed zero or several times.");
  check(plans.length < ALL_TEXT_ACTION_IDS.length + ALL_IMAGE_ACTION_IDS.length, "Identical call shapes were not shared.");

  // Only a change in what is actually CALLED is probed.
  check(changedProbePlans(planModelProbes(base, tuning), plans).length === 0, "An unchanged setup would be probed (and paid for) again.");
  const unusedSlot = structuredClone(base);
  unusedSlot.slots.text.openai.slow = "gpt-6.2-astra";
  check(changedProbePlans(planModelProbes(unusedSlot, tuning), plans).length === 0, "A slot no action uses was probed.");
  const moved = structuredClone(base);
  moved.textBindings.marketingTranslate = { provider: "openai", speed: "fast" };
  const changed = changedProbePlans(planModelProbes(moved, tuning), plans);
  check(changed.length === 1 && changed[0]!.actions.join() === "marketingTranslate", "Rebinding one action did not probe exactly that action.");
  // An exact model per step: probed, priced and resolved on its own.
  const exact = structuredClone(base);
  exact.textBindings.storyDraft = { ...exact.textBindings.storyDraft, model: "gemini-4-pro-exact" };
  const exactChanged = changedProbePlans(planModelProbes(exact, tuning), plans);
  check(exactChanged.length === 1 && exactChanged[0]!.actions.join() === "storyDraft" && exactChanged[0]!.modelId === "gemini-4-pro-exact", "An exact model on one step was not probed for exactly that step.");
  check(activeModels(exact).some((m) => m.modelId === "gemini-4-pro-exact" && m.modality === "text"), "An exact model is not among the active models (so it would go unpriced).");
  const resolvedExact = resolveTextModel(exact, "storyDraft");
  check(resolvedExact?.id === "gemini-4-pro-exact" && resolvedExact.provider === exact.textBindings.storyDraft.provider, "A step does not resolve to its exact model.");
  const bound = exact.textBindings.storyDraft.provider;
  const other = bound === "google" ? "openai" : "google";
  const exactFallback = resolveTextModel(exact, "storyDraft", (p) => p !== bound);
  check(exactFallback?.provider === other && exactFallback.id === exact.slots.text[other][exact.textBindings.storyDraft.speed], "An exact model on an unavailable provider does not fall back to the other provider's slot.");
  const strictExact = structuredClone(exact);
  strictExact.textFallback = { ...strictExact.textFallback, storyDraft: "strict" };
  check(resolveTextModel(strictExact, "storyDraft", (p) => p !== bound) === null, "A strict step with an exact model ran on another provider.");
  const cleared = normalizeModelConfig({ ...structuredClone(base), textBindings: { ...base.textBindings, storyDraft: { ...base.textBindings.storyDraft, model: "  " } } });
  check(!("model" in cleared.textBindings.storyDraft), "A blank exact model was kept as an override.");
  check(normalizeModelConfig(modelConfigSchema.parse(exact)).textBindings.storyDraft.model === "gemini-4-pro-exact", "An exact model does not survive saving and loading.");
  const params = structuredClone(base);
  params.textParams = { ...params.textParams, storyDraft: { reasoning: "max" } };
  check(changedProbePlans(planModelProbes(params, tuning), plans).length === 1, "A new reasoning level was not probed.");
  const quality = structuredClone(tuning);
  quality.actions.coverIllustration.quality = "max";
  const newQuality = changedProbePlans(planModelProbes(base, quality), plans);
  check(newQuality.length === 1 && newQuality[0]!.actions.join() === "coverIllustration", "A new image quality was not probed for its action.");

  // Verdicts, with the provider replaced.
  const text = openaiTextProvider as unknown as Record<string, unknown>;
  const image = openaiImageProvider as unknown as Record<string, unknown>;
  const saved = { s: text.generateStructured, t: text.generateText, i: image.generateImage };
  const deps = (failedAttempts: string[] = []): ProbeDeps => ({
    credentials: () => ({ apiKey: "test" }),
    scoped: async (_params, fn) => ({ value: await fn(), failedAttempts }),
    sampleImage: async () => "c2FtcGxl",
    holeMask: async () => "mask",
  });
  const textPlan = planModelProbes(moved, tuning).find((p) => p.kind === "text" && p.provider === "openai")!;
  const visionPlan = { ...textPlan, vision: true };
  const imagePlan = plans.find((p) => p.kind === "image")!;
  try {
    text.generateStructured = async (_c: unknown, req: { schemaName?: string }) =>
      req.schemaName === "probe_vision" ? { color: "red" } : { ok: true, word: "apple" };
    text.generateText = async () => ({ text: "apple", model: "x" });
    image.generateImage = async () => ({ base64: "aW1n", mimeType: "image/png", model: "x" });

    const pass = await runProbe(visionPlan, deps());
    check(pass.status === "pass" && pass.checks.length === 3, "A working vision model did not pass all three checks.");
    const img = await runProbe(imagePlan, deps());
    check(img.status === "pass" && img.checks.map((c) => c.name).join() === "generate,reference,mask", "The image checks were not all run.");
    check((await runProbeCheck(textPlan, "generate", deps())).status === "fail", "A check that is not part of the call shape was run.");
    check((await runProbe(textPlan, deps(["400 temperature unsupported"]))).status === "corrected", "A pass after a refused attempt was not reported as a correction.");
    check((await runProbe(textPlan, { ...deps(), credentials: () => null })).status === "fail", "A missing API key passed.");

    text.generateStructured = async () => {
      throw new ProviderError("Bad request", { kind: "invalid_request", provider: "openai", status: 400, details: "Unsupported value: 'reasoning_effort'" });
    };
    const refused = await runProbe(textPlan, deps());
    check(refused.status === "fail" && /reasoning_effort/.test(refused.checks[0]!.detail ?? ""), "A refused call passed, or lost the provider's words.");
    text.generateStructured = async () => ({ ok: false, word: "" });
    check((await runProbe(textPlan, deps())).status === "fail", "A model that ignored the instruction passed.");

    // Checks are independent: each runs as its own request, so an edit does not
    // depend on (or wait for) the generation — a masked-edit refusal stands alone.
    image.generateImage = async (_c: unknown, req: { mask?: unknown }) => {
      if (req.mask) throw new ProviderError("Bad request", { kind: "invalid_request", provider: "openai", status: 400, details: "mask is not supported" });
      return { base64: "aW1n", mimeType: "image/png", model: "x" };
    };
    const noMask = await runProbe(imagePlan, deps());
    check(
      noMask.status === "fail" && noMask.checks.map((c) => c.status).join() === "pass,pass,fail" && /mask/.test(noMask.checks[2]!.detail ?? ""),
      "A refused masked edit was not reported on its own.",
    );
  } finally {
    text.generateStructured = saved.s;
    text.generateText = saved.t;
    image.generateImage = saved.i;
  }
}

// --- A configured model the provider no longer serves: noticed, stood in for, never a model in code ----
{
  const googleGone = JSON.stringify({
    error: {
      code: 404,
      message: "models/old-text-model is not found for API version v1beta, or is not supported for generateContent. Call ListModels to see the list of available models and their supported methods.",
      status: "NOT_FOUND",
    },
  });
  const openaiGone = JSON.stringify({
    error: { message: "The model `old-text-model` does not exist or you do not have access to it.", type: "invalid_request_error", code: "model_not_found" },
  });
  check(isModelGoneResponse(404, googleGone), "Gemini's 404 NOT_FOUND for a model was not read as a gone model.");
  check(isModelGoneResponse(404, openaiGone), "OpenAI's model_not_found was not read as a gone model.");
  check(isModelGoneResponse(400, JSON.stringify({ error: { message: "The model old-text-model has been deprecated." } })), "A 400 saying the model was deprecated was not read as gone.");
  check(isModelGoneResponse(410, ""), "A 410 with no body was not read as gone.");
  check(
    !isModelGoneResponse(400, JSON.stringify({ error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model." } })),
    "A refused setting was taken for a gone model (textParams.ts handles that).",
  );
  check(!isModelGoneResponse(429, JSON.stringify({ error: { message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED" } })), "A throttle was taken for a gone model.");
  check(!isModelGoneResponse(500, googleGone.replace("404", "500").replace("NOT_FOUND", "INTERNAL")), "A server error was taken for a gone model.");

  // The request names the model: Gemini in the URL, OpenAI in the body; the stand-in replaces it there only.
  const gUrl = "https://generativelanguage.googleapis.com/v1beta/models/old-text-model:streamGenerateContent?alt=sse";
  const gBody = JSON.stringify({ contents: [] });
  check(requestModelOf("google", gUrl, gBody) === "old-text-model", "The Gemini request's model was not read from its URL.");
  const gMoved = withRequestModel("google", gUrl, gBody, "fast-text-model");
  check(
    gMoved?.url === "https://generativelanguage.googleapis.com/v1beta/models/fast-text-model:streamGenerateContent?alt=sse" && gMoved.body === gBody,
    `The Gemini stand-in did not replace only the model in the URL: ${gMoved?.url}`,
  );
  const oBody = JSON.stringify({ model: "old-text-model", messages: [{ role: "user", content: "hi" }] });
  check(requestModelOf("openai", CHAT, oBody) === "old-text-model", "The OpenAI request's model was not read from its body.");
  const oMoved = withRequestModel("openai", CHAT, oBody, "fast-text-model");
  check(
    Boolean(oMoved) && oMoved!.url === CHAT && JSON.parse(oMoved!.body).model === "fast-text-model" && JSON.parse(oMoved!.body).messages.length === 1,
    "The OpenAI stand-in did not replace only the body's model.",
  );

  // The stand-in is another slot the admin configured for the same provider: the nearest speed first.
  const cfg = createDefaultModelConfig();
  cfg.slots.text.google = { ultrafast: "lite-text-model", fast: "fast-text-model", slow: "old-text-model" };
  const slowGone = fallbackTextSlot(cfg, "google", "old-text-model");
  check(slowGone?.id === "fast-text-model" && slowGone.speed === "fast", `The slow slot's stand-in should be the fast slot: ${JSON.stringify(slowGone)}`);
  check(textSlotsNaming(cfg, "google", "OLD-text-model").join() === "slow", "The slots naming the gone model were not found (case-insensitively).");
  const skipFast = fallbackTextSlot(cfg, "google", "old-text-model", (id) => id === "fast-text-model");
  check(skipFast?.id === "lite-text-model", "A stand-in already known to be gone was offered again.");
  cfg.slots.text.google = { ultrafast: "lite-text-model", fast: "old-text-model", slow: "strong-text-model" };
  check(fallbackTextSlot(cfg, "google", "old-text-model")?.id === "strong-text-model", "Between equally near slots, the stronger did not stand in.");
  cfg.slots.text.google = { ultrafast: "old-text-model", fast: "old-text-model", slow: "old-text-model" };
  check(fallbackTextSlot(cfg, "google", "old-text-model") === null, "A stand-in was invented when every slot names the gone model.");
  cfg.slots.text.google = { ultrafast: "", fast: "", slow: "old-text-model" };
  check(fallbackTextSlot(cfg, "google", "old-text-model") === null, "An empty slot was offered as a stand-in.");
  // Never across providers: the request is shaped (and keyed) for its own provider's API.
  cfg.slots.text.openai = { ultrafast: "o-lite", fast: "o-fast", slow: "o-slow" };
  check(fallbackTextSlot(cfg, "google", "old-text-model") === null, "A stand-in came from another provider.");

  // Wiring: every backend provider call goes through meteredFetch, which stands in and alerts;
  // a model check must see a gone model fail, so it runs on the exact model.
  // The bundle runs from a cache folder: find the repo from the working directory.
  let root = process.cwd();
  while (!existsSync(join(root, "functions/src/usage.ts")) && dirname(root) !== root) root = dirname(root);
  const source = (file: string) => readFileSync(join(root, file), "utf8");
  const usage = source("functions/src/usage.ts");
  const fallback = source("functions/src/modelFallback.ts");
  const probes = source("functions/src/modelProbes.ts");
  check(/isModelGoneResponse\(/.test(usage) && /noteModelGone\(/.test(usage) && /withRequestModel\(/.test(usage), "meteredFetch no longer notices a gone model and stands in for it.");
  check(/modelFallbackAllowed\(\)/.test(usage) && /withExactModels\(/.test(probes), "Model checks could pass on a stand-in model.");
  check(/raiseAlert\(/.test(fallback) && /Models & rates/.test(fallback), "A gone model no longer raises an admin alert that says where to fix it.");
  check(!/fallbackId\(|FALLBACK_MODELS|DEFAULT_TEXT_SLOTS/.test(fallback), "The stand-in must be a model the admin configured, not one written in code.");
}

if (failures.length) {
  console.error(`✗ Text-model compatibility: ${failures.length} of ${cases} checks failed`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log(`✓ Text-model compatibility: ${cases} checks hold (GPT-4 → GPT-7, Gemini 2.5 → 4, GPT Image 2.6, publish gate)`);
}
