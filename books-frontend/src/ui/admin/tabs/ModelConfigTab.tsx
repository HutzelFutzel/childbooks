"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { ALL_PROVIDERS, providerHasDecisions } from "../../../core/providers";
import type { Modality, ProviderId } from "../../../core/config/options";
import {
  activeModels,
  CUSTOMER_IMAGE_TIER,
  DECISION_SPEED_LABELS,
  DECISION_SPEEDS,
  decisionParamsFor,
  IMAGE_SPEED_LABELS,
  IMAGE_SPEEDS,
  TEXT_SPEED_LABELS,
  TEXT_SPEEDS,
  textActionEnabled,
  textFallbackFor,
  textParamsFor,
  type DecisionCallParams,
  type DecisionSpeed,
  type ImageSpeed,
  type ImageTier,
  type ModelConfig,
  type ModelSlots,
  type TextSpeed,
  modelConfigSchema,
  normalizeModelConfig,
} from "../../../core/config/modelConfig";
import {
  costKey,
  costKindFor,
  createTextCost,
  hasUsableModelCost,
  modelCostTableSchema,
  type ModelCost,
  type ModelCostTable,
} from "../../../core/config/modelCosts";
import type {
  CostSuggestionResult,
  ModelResolutionResult,
} from "../../../core/config/costSuggestion";
import {
  DECISION_ACTIONS,
  IMAGE_ACTIONS,
  OPTIONAL_TEXT_ACTIONS,
  TEXT_ACTIONS,
  type DecisionActionId,
  type ImageActionId,
  type TextActionId,
} from "../../../core/ai/actions";
import { classifyModel, FALLBACK_MODELS, isDecisionModelId } from "../../../core/models/catalog";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSettingsStore } from "../../../state/settingsStore";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Toggle } from "../../components/Toggle";
import {
  costEquals,
  ModelCostEditor,
  summarizeCost,
} from "./ModelCostsTab";
import { ImageCapabilitiesPanel } from "./ImageGeometryPanel";
import { GenerationTuningPanel } from "./GenerationTuningPanel";
import type { CapabilityOverrides } from "../../../core/config/modelCapabilities";
import { AdminSaveBar } from "../AdminPageHeader";
import { Disclosure, EditorTabs } from "./products/parts";
import { TextActionParams } from "./models/TextActionParams";
import { DecisionActionParams } from "./models/DecisionActionParams";
import { ModelChecksPanel, PreviousCheckRunNotice, checkedSaveButton } from "./models/ModelChecksPanel";
import { runActive, type ModelCheckRun } from "../../../core/ai/modelProbe";
import { useModelChecks } from "./models/useModelChecks";
import { useUrlState } from "../useUrlState";

const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI",
  google: "Google",
};

type Panel = "slots" | "assignments" | "quality";
type SlotTarget =
  | { provider: ProviderId; modality: "text"; speed: TextSpeed }
  | { provider: ProviderId; modality: "image"; speed: ImageSpeed }
  | { provider: ProviderId; modality: "decision"; speed: DecisionSpeed };

const MODALITY_LABELS: Record<Modality, string> = {
  text: "Text",
  image: "Image",
  decision: "Decision",
};

/** The select value for "this decision step calls no decision model". */
const DECISION_OFF = "off";

function speedLabelFor(target: SlotTarget): string {
  switch (target.modality) {
    case "text":
      return TEXT_SPEED_LABELS[target.speed];
    case "image":
      return IMAGE_SPEED_LABELS[target.speed];
    case "decision":
      return DECISION_SPEED_LABELS[target.speed];
  }
}

interface PendingRate {
  result: CostSuggestionResult;
  suggested: ModelCost;
}

function slotTargetValue(target: SlotTarget): string {
  return `${target.provider}:${target.modality}:${target.speed}`;
}

function slotTargetLabel(target: SlotTarget): string {
  return `${PROVIDER_LABELS[target.provider]} · ${MODALITY_LABELS[target.modality]} · ${speedLabelFor(target)}`;
}

function recommendedTarget(result: ModelResolutionResult): SlotTarget {
  if (result.modality === "decision") {
    return { provider: result.provider, modality: "decision", speed: DECISION_SPEEDS[0] };
  }
  if (result.modality === "image") {
    return {
      provider: result.provider,
      modality: "image",
      speed: result.tier === "economy" ? "fast" : "slow",
    };
  }
  return {
    provider: result.provider,
    modality: "text",
    speed: result.tier === "economy" ? "fast" : "slow",
  };
}

function targetOptions(result: ModelResolutionResult): SlotTarget[] {
  if (result.modality === "decision") {
    return DECISION_SPEEDS.map((speed) => ({
      provider: result.provider,
      modality: "decision" as const,
      speed,
    }));
  }
  if (result.modality === "image") {
    return IMAGE_SPEEDS.map((speed) => ({
      provider: result.provider,
      modality: "image" as const,
      speed,
    }));
  }
  return TEXT_SPEEDS.map((speed) => ({
    provider: result.provider,
    modality: "text" as const,
    speed,
  }));
}

function setSlot(config: ModelConfig, target: SlotTarget, modelId: string): ModelConfig {
  if (target.modality === "decision") {
    return {
      ...config,
      slots: {
        ...config.slots,
        decision: {
          ...config.slots.decision,
          [target.provider]: {
            ...config.slots.decision[target.provider],
            [target.speed]: modelId,
          },
        },
      },
    };
  }
  if (target.modality === "text") {
    return {
      ...config,
      slots: {
        ...config.slots,
        text: {
          ...config.slots.text,
          [target.provider]: {
            ...config.slots.text[target.provider],
            [target.speed]: modelId,
          },
        },
      },
    };
  }
  return {
    ...config,
    slots: {
      ...config.slots,
      image: {
        ...config.slots.image,
        [target.provider]: {
          ...config.slots.image[target.provider],
          [target.speed]: modelId,
        },
      },
    },
  };
}

function modelAt(config: ModelConfig, target: SlotTarget): string {
  switch (target.modality) {
    case "text":
      return config.slots.text[target.provider][target.speed];
    case "image":
      return config.slots.image[target.provider][target.speed];
    case "decision":
      return config.slots.decision?.[target.provider]?.[target.speed] ?? "";
  }
}

function useModelSuggestions(): string[] {
  const discovery = useSettingsStore((state) => state.discovery);
  return useMemo(() => {
    const ids = new Set<string>();
    for (const provider of ALL_PROVIDERS) {
      const raw = discovery[provider]?.models ?? [];
      for (const model of raw) {
        if (classifyModel(provider, model)) ids.add(model.id);
      }
      if (raw.length === 0) {
        FALLBACK_MODELS[provider].forEach((model) => ids.add(model.id));
      }
    }
    return [...ids].sort();
  }, [discovery]);
}

function ModalityBadge({ modality }: { modality: Modality }) {
  const tone =
    modality === "text"
      ? "bg-info-100 text-info-700"
      : modality === "image"
        ? "bg-magic-100 text-magic-700"
        : "bg-success-100 text-success-700";
  const Icon = modality === "text" ? FileText : modality === "image" ? ImageIcon : Scale;
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide " +
        tone
      }
    >
      <Icon className="size-3" />
      {MODALITY_LABELS[modality]}
    </span>
  );
}

function priceForSlot(
  costs: ModelCostTable,
  provider: ProviderId,
  modelId: string,
  modality: Modality,
): ModelCost | undefined {
  const cost = costs.models[costKey(provider, modelId.trim())];
  // A decision model is billed per input token, so it carries a text price row.
  return cost?.kind === costKindFor(modality) ? cost : undefined;
}

function bindingOptions(
  slots: ModelSlots,
  costs: ModelCostTable,
  modality: Modality,
): { value: string; label: string; disabled?: boolean }[] {
  const options: { value: string; label: string; disabled?: boolean }[] = [];
  for (const provider of ALL_PROVIDERS) {
    if (modality === "decision" && !providerHasDecisions(provider)) continue;
    const speeds: readonly string[] =
      modality === "text" ? TEXT_SPEEDS : modality === "image" ? IMAGE_SPEEDS : DECISION_SPEEDS;
    for (const speed of speeds) {
      const target = { provider, modality, speed } as SlotTarget;
      const modelId = modelAt({ slots } as ModelConfig, target);
      if (!modelId.trim()) continue;
      const cost = priceForSlot(costs, provider, modelId, modality);
      const priced = hasUsableModelCost(cost);
      const speedLabel = speedLabelFor(target);
      options.push({
        value: `${provider}:${speed}`,
        label: `${PROVIDER_LABELS[provider]} · ${speedLabel} · ${modelId}${priced ? "" : " · price required"}`,
        disabled: !priced,
      });
    }
  }
  return options;
}

/** A step's exact-model choice, kept apart from slot values ("provider:speed"). */
const EXACT_PREFIX = "exact|";
const exactValue = (provider: ProviderId, modelId: string) => `${EXACT_PREFIX}${provider}|${modelId}`;

/**
 * Priced text models a step can name exactly, beyond the slots: every text row
 * in the cost table. A model is priced when it is added, so a model added once
 * stays choosable after its slot moves on.
 */
function exactTextOptions(
  slots: ModelSlots,
  costs: ModelCostTable,
): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  for (const [key, cost] of Object.entries(costs.models)) {
    if (cost.kind !== "text" || !hasUsableModelCost(cost)) continue;
    const at = key.indexOf(":");
    const provider = key.slice(0, at) as ProviderId;
    const modelId = key.slice(at + 1);
    if (!ALL_PROVIDERS.includes(provider) || !modelId || isDecisionModelId(modelId)) continue;
    const inSlots = TEXT_SPEEDS.filter((speed) => slots.text[provider]?.[speed] === modelId);
    options.push({
      value: exactValue(provider, modelId),
      label: `${PROVIDER_LABELS[provider]} · exact · ${modelId}${inSlots.length ? ` (also ${inSlots.join(", ")})` : ""}`,
    });
  }
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

export function ModelConfigTab() {
  const storedConfig = useAppConfigStore((state) => state.modelConfig);
  const storedCosts = useAppConfigStore((state) => state.adminModelCosts);
  const saveSetup = useAppConfigStore((state) => state.saveModelSetup);
  const resolveModel = useAppConfigStore((state) => state.resolveModel);
  const suggestCosts = useAppConfigStore((state) => state.suggestCosts);
  const settingsLoaded = useSettingsStore((state) => state.loaded);
  const loadSettings = useSettingsStore((state) => state.load);
  const providerAvailable = useSettingsStore((state) => state.providerAvailable);
  const discovery = useSettingsStore((state) => state.discovery);
  const suggestions = useModelSuggestions();
  const listId = useId();
  const addPanelRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<ModelConfig>(storedConfig);
  const [costs, setCosts] = useState<ModelCostTable>(storedCosts);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // "Test all models": every call the setup makes, not only what changed.
  const [testAll, setTestAll] = useState(false);
  const [modelId, setModelId] = useState("");
  const [resolving, setResolving] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [resolution, setResolution] = useState<ModelResolutionResult | null>(null);
  const [resolutionError, setResolutionError] = useState("");
  const [target, setTarget] = useState<SlotTarget | null>(null);
  const [forcedTarget, setForcedTarget] = useState<SlotTarget | null>(null);
  const [openCostTarget, setOpenCostTarget] = useState("");
  const [pendingRates, setPendingRates] = useState<Record<string, PendingRate>>({});
  const [editorSeed, setEditorSeed] = useState(0);
  const [panel, setPanel] = useUrlState<Panel>("panel", "slots", ["slots", "assignments", "quality"]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (dirty) return;
    setDraft(storedConfig);
    setCosts(storedCosts);
    setEditorSeed((seed) => seed + 1);
  }, [storedConfig, storedCosts, dirty]);

  useEffect(() => {
    if (!settingsLoaded) void loadSettings();
  }, [loadSettings, settingsLoaded]);

  const selectedModels = useMemo(() => activeModels(draft), [draft]);
  const missingPrice = useMemo(
    () =>
      selectedModels.filter(
        (model) =>
          !hasUsableModelCost(
            priceForSlot(costs, model.provider, model.modelId, model.modality),
          ),
      ),
    [selectedModels, costs],
  );
  const unavailableModels = useMemo(
    () =>
      selectedModels.filter((model) => {
        const catalog = discovery[model.provider]?.models;
        // The model list may leave out decision models; their live check proves them.
        if (model.modality === "decision") return false;
        return (
          catalog &&
          catalog.length > 0 &&
          !catalog.some(
            (candidate) =>
              candidate.id.toLowerCase() === model.modelId.toLowerCase(),
          )
        );
      }),
    [discovery, selectedModels],
  );
  const disconnectedProviders = useMemo(
    () =>
      settingsLoaded
        ? [...new Set(selectedModels.map((model) => model.provider))].filter(
            (provider) => !providerAvailable[provider],
          )
        : [],
    [providerAvailable, selectedModels, settingsLoaded],
  );
  const textOptions = useMemo(
    () => bindingOptions(draft.slots, costs, "text"),
    [draft.slots, costs],
  );
  const imageOptions = useMemo(
    () => bindingOptions(draft.slots, costs, "image"),
    [draft.slots, costs],
  );
  const decisionOptions = useMemo(
    () => bindingOptions(draft.slots, costs, "decision"),
    [draft.slots, costs],
  );
  const exactOptions = useMemo(() => exactTextOptions(draft.slots, costs), [draft.slots, costs]);
  const decisionValues = new Set(decisionOptions.map((option) => option.value));
  const textValues = new Set(textOptions.map((option) => option.value));
  const imageValues = new Set(imageOptions.map((option) => option.value));
  const invalidBindings =
    TEXT_ACTIONS.filter((action) => {
      const binding = draft.textBindings[action.id];
      // An exact model is checked for its price and liveness with the active models.
      if (binding.model) return false;
      return !textValues.has(`${binding.provider}:${binding.speed}`);
    }).length +
    IMAGE_ACTIONS.filter((action) => {
      const binding = draft.imageBindings[action.id]?.[CUSTOMER_IMAGE_TIER];
      return !binding || !imageValues.has(`${binding.provider}:${binding.speed}`);
    }).length +
    DECISION_ACTIONS.filter((action) => {
      const binding = draft.decisionBindings[action.id];
      // Off is a valid choice: the step then always asks its fallback LLM.
      return binding?.enabled && !decisionValues.has(`${binding.provider}:${binding.speed}`);
    }).length;
  const ready =
    settingsLoaded &&
    missingPrice.length === 0 &&
    unavailableModels.length === 0 &&
    disconnectedProviders.length === 0 &&
    invalidBindings === 0 &&
    Object.keys(pendingRates).length === 0;
  // Live checks stand between an edit and its publication: they are planned as
  // soon as there is an unsaved change, and run as the first step of saving.
  // The server publishes a passing "Check & save" run itself — possibly after
  // this tab was closed. When it does, this tab's draft is what is published.
  const onPublished = useCallback(() => {
    setDirty(false);
    setPendingRates({});
    toast.success("Checks passed — AI models and costs saved.");
  }, []);
  const checkDraft = useMemo(() => ({ config: draft, costs }), [draft, costs]);
  const checks = useModelChecks({ draft: checkDraft, active: dirty, target: "model-setup", onPublished });
  const allDraft = useMemo(() => ({ config: draft }), [draft]);
  const allChecks = useModelChecks({ draft: allDraft, active: testAll, target: "all-models" });
  const checksRef = useRef<HTMLDivElement>(null);
  const allChecksRef = useRef<HTMLDivElement>(null);
  const checking = runActive(checks.run) || runActive(allChecks.run);
  const busy = resolving || bulkRunning || saving || checking;
  const saveButton = checkedSaveButton(checks, "Save models & costs");

  // A full test still running from an earlier visit opens its panel.
  const allRunActive = runActive(allChecks.run);
  useEffect(() => {
    if (allRunActive) setTestAll(true);
  }, [allRunActive]);

  /** Put a check run's draft back into the editor (after a closed tab). */
  const restoreRun = (run: ModelCheckRun): boolean => {
    const config = modelConfigSchema.safeParse(run.draft.config);
    const table = modelCostTableSchema.safeParse(run.draft.costs);
    if (!config.success || !table.success) return false;
    setDraft(normalizeModelConfig(config.data));
    setCosts(table.data);
    setDirty(true);
    setEditorSeed((seed) => seed + 1);
    return true;
  };

  const resetAddPanel = () => {
    setAdding(false);
    setModelId("");
    setResolution(null);
    setResolutionError("");
    setTarget(null);
    setForcedTarget(null);
  };

  const beginReplace = (nextTarget: SlotTarget, currentId = "") => {
    setPanel("slots");
    setAdding(true);
    setForcedTarget(nextTarget);
    setTarget(nextTarget);
    setModelId(currentId);
    setResolution(null);
    setResolutionError("");
    addPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const validate = async (id = modelId, requestedTarget = forcedTarget) => {
    const trimmed = id.trim();
    if (!trimmed) {
      setResolutionError("Enter a model id.");
      return;
    }
    setPanel("slots");
    setAdding(true);
    setResolving(true);
    setResolution(null);
    setResolutionError("");
    try {
      const result = await resolveModel(trimmed, requestedTarget?.provider);
      setModelId(result.modelId);
      setResolution(result);
      const compatibleForced =
        requestedTarget &&
        requestedTarget.provider === result.provider &&
        requestedTarget.modality === result.modality;
      setTarget(compatibleForced ? requestedTarget : recommendedTarget(result));
      if (!result.found || !result.modelCost) {
        setResolutionError(
          result.notes ||
            `The model exists, but no trustworthy price was found in the ${PROVIDER_LABELS[result.provider]} documentation.`,
        );
      }
    } catch (err) {
      setResolutionError(err instanceof Error ? err.message : "Model validation failed.");
    } finally {
      setResolving(false);
    }
  };

  const applyResolution = () => {
    if (!resolution || !target) return;
    const priced = Boolean(resolution.found && resolution.modelCost);
    // An unpriced decision model goes into its slot with an empty input rate to fill in by hand.
    if (!priced && resolution.modality !== "decision") return;
    const key = costKey(resolution.provider, resolution.modelId);
    setDraft((config) => setSlot(config, target, resolution.modelId));
    setCosts((table) => ({
      ...table,
      models: {
        ...table.models,
        [key]: priced ? resolution.modelCost! : (table.models[key] ?? createTextCost()),
      },
    }));
    if (!priced) setOpenCostTarget(slotTargetValue(target));
    setPendingRates(({ [key]: _removed, ...rest }) => rest);
    setDirty(true);
    setEditorSeed((seed) => seed + 1);
    toast.success(`${resolution.modelId} is ready in ${slotTargetLabel(target)}.`);
    resetAddPanel();
  };

  const fetchAllPrices = async () => {
    if (selectedModels.length === 0) return;
    setBulkRunning(true);
    try {
      const results = await suggestCosts(
        selectedModels.map((model) => ({
          provider: model.provider,
          modelId: model.modelId,
        })),
      );
      let applied = 0;
      let review = 0;
      let unavailable = 0;
      const nextModels = { ...costs.models };
      const nextPending = { ...pendingRates };
      for (const result of results) {
        if (!result.found || !result.modelCost) {
          unavailable += 1;
          continue;
        }
        const key = costKey(result.provider, result.requestedModelId);
        const current = nextModels[key];
        if (
          result.approximate ||
          (hasUsableModelCost(current) && !costEquals(current, result.modelCost))
        ) {
          nextPending[key] = { result, suggested: result.modelCost };
          review += 1;
        } else {
          nextModels[key] = result.modelCost;
          delete nextPending[key];
          applied += 1;
        }
      }
      setCosts((table) => ({ ...table, models: nextModels }));
      setPendingRates(nextPending);
      if (applied > 0) {
        setDirty(true);
        setEditorSeed((seed) => seed + 1);
      }
      const summary = [
        applied ? `${applied} updated` : "",
        review ? `${review} need review` : "",
        unavailable ? `${unavailable} not found` : "",
      ]
        .filter(Boolean)
        .join(", ");
      if (review || unavailable) toast.warning(summary || "No prices changed.");
      else toast.success(summary || "All prices are current.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not fetch model prices.");
    } finally {
      setBulkRunning(false);
    }
  };

  const acceptPending = (key: string) => {
    const pending = pendingRates[key];
    if (!pending) return;
    setCosts((table) => ({
      ...table,
      models: { ...table.models, [key]: pending.suggested },
    }));
    setPendingRates(({ [key]: _removed, ...rest }) => rest);
    setDirty(true);
    setEditorSeed((seed) => seed + 1);
  };

  const discard = () => {
    setDraft(storedConfig);
    setCosts(storedCosts);
    setDirty(false);
    setPendingRates({});
    setOpenCostTarget("");
    setEditorSeed((seed) => seed + 1);
    resetAddPanel();
  };

  const onSave = async () => {
    // Step 1: the live checks, run by the server. They publish the draft
    // themselves when every check passes, so the tab may close meanwhile.
    if (checks.phase === "needed" || checks.phase === "failed" || checks.phase === "publish-failed") {
      checksRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      try {
        await checks.start({ publish: true });
        toast.info("Checking on the server. The change is saved automatically when every check passes.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not start the model checks.");
      }
      return;
    }
    if (checks.phase !== "passed" && checks.phase !== "none-needed") return;
    // Nothing left to check: publish now (the server re-verifies the results).
    setSaving(true);
    try {
      await saveSetup(draft, costs);
      setDirty(false);
      setPendingRates({});
      toast.success("AI models and costs saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save model setup.");
      // A refusal from the gate means the server sees a different picture: ask again.
      checks.replan();
    } finally {
      setSaving(false);
    }
  };

  const patchCost = (provider: ProviderId, modelIdValue: string, cost: ModelCost) => {
    const key = costKey(provider, modelIdValue);
    setCosts((table) => ({
      ...table,
      models: { ...table.models, [key]: cost },
    }));
    setPendingRates(({ [key]: _removed, ...rest }) => rest);
    setDirty(true);
  };

  const setTextBinding = (
    action: TextActionId,
    provider: ProviderId,
    speed: TextSpeed,
    model?: string,
  ) => {
    setDraft((config) => ({
      ...config,
      textBindings: {
        ...config.textBindings,
        [action]: model ? { provider, speed, model } : { provider, speed },
      },
    }));
    setDirty(true);
  };

  const setImageBinding = (
    action: ImageActionId,
    tier: ImageTier,
    provider: ProviderId,
    speed: ImageSpeed,
  ) => {
    setDraft((config) => ({
      ...config,
      imageBindings: {
        ...config.imageBindings,
        [action]: {
          ...config.imageBindings[action],
          [tier]: { provider, speed },
        },
      },
    }));
    setDirty(true);
  };

  const setDecisionBinding = (action: DecisionActionId, value: string) => {
    setDraft((config) => {
      const current = config.decisionBindings[action];
      if (value === DECISION_OFF) {
        return {
          ...config,
          decisionBindings: { ...config.decisionBindings, [action]: { ...current, enabled: false } },
        };
      }
      const [provider, speed] = value.split(":");
      return {
        ...config,
        decisionBindings: {
          ...config.decisionBindings,
          [action]: { provider: provider as ProviderId, speed: speed as DecisionSpeed, enabled: true },
        },
      };
    });
    setDirty(true);
  };

  const setDecisionParams = (action: DecisionActionId, params: DecisionCallParams) => {
    setDraft((config) => ({
      ...config,
      decisionParams: { ...config.decisionParams, [action]: params },
    }));
    setDirty(true);
  };

  const setCapabilities = (
    capabilities: CapabilityOverrides | undefined,
  ) => {
    setDraft((config) => ({
      ...config,
      capabilities: capabilities ?? {},
    }));
    setDirty(true);
  };

  const renderSlot = (targetValue: SlotTarget) => {
    const currentModel = modelAt(draft, targetValue).trim();
    const cost = priceForSlot(
      costs,
      targetValue.provider,
      currentModel,
      targetValue.modality,
    );
    const priced = hasUsableModelCost(cost);
    const assigned =
      targetValue.modality === "decision"
        ? Object.values(draft.decisionBindings).some(
            (binding) =>
              binding.enabled &&
              binding.provider === targetValue.provider &&
              binding.speed === targetValue.speed,
          )
        : targetValue.modality === "text"
        ? Object.values(draft.textBindings).some(
            (binding) =>
              binding.provider === targetValue.provider &&
              binding.speed === targetValue.speed,
          )
        : IMAGE_ACTIONS.some((action) => {
            const binding =
              draft.imageBindings[action.id]?.[CUSTOMER_IMAGE_TIER];
            return (
              binding?.provider === targetValue.provider &&
              binding.speed === targetValue.speed
            );
          });
    const key = costKey(targetValue.provider, currentModel);
    const targetKey = slotTargetValue(targetValue);
    const pending = pendingRates[key];
    const speedLabel = speedLabelFor(targetValue);
    // A decision model may be missing from the pricing pages the price lookup
    // reads, so its input-token rate can be entered by hand.
    const manualPrice = !cost && targetValue.modality === "decision" && Boolean(currentModel);
    return (
      <div key={targetKey} className="border-t border-ink-100 first:border-t-0">
        <div className="grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-ink-700">{speedLabel}</span>
          </div>
          <div className="min-w-0">
            <div className="truncate font-mono text-sm text-ink-800">
              {currentModel || "No model"}
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1 text-xs ${
                priced
                  ? "text-success-700"
                  : assigned
                    ? "text-accent-700"
                    : "text-ink-400"
              }`}
            >
              {priced ? (
                <>
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span className="truncate">{summarizeCost(cost)}</span>
                </>
              ) : assigned ? (
                <>
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Price required
                </>
              ) : (
                "Not assigned"
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            {currentModel && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void validate(currentModel, targetValue)}
                disabled={
                  busy || (settingsLoaded && !providerAvailable[targetValue.provider])
                }
                title="Confirm this model still exists and check its official price"
              >
                Check
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => beginReplace(targetValue)}
              disabled={
                busy || (settingsLoaded && !providerAvailable[targetValue.provider])
              }
            >
              Replace
            </Button>
            {manualPrice && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  patchCost(targetValue.provider, currentModel, createTextCost());
                  setEditorSeed((seed) => seed + 1);
                  setOpenCostTarget(targetKey);
                }}
                disabled={busy}
                title="Enter the price per 1M input tokens from the provider's pricing page"
              >
                Set price
              </Button>
            )}
            {cost && (
              <Button
                variant="ghost"
                size="sm"
                rightIcon={
                  <ChevronDown
                    className={`size-3.5 transition-transform ${openCostTarget === targetKey ? "rotate-180" : ""}`}
                  />
                }
                onClick={() =>
                  setOpenCostTarget((open) => (open === targetKey ? "" : targetKey))
                }
              >
                Rates
              </Button>
            )}
          </div>
        </div>

        {pending && (
          <div className="mb-3 rounded-lg bg-accent-50 p-3 text-xs text-accent-900 ring-1 ring-inset ring-accent-200">
            <div className="font-semibold">Official pricing differs</div>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              <span>Current: {cost ? summarizeCost(cost) : "unpriced"}</span>
              <span>Official: {summarizeCost(pending.suggested)}</span>
            </div>
            {pending.result.approximate && (
              <p className="mt-1">
                Closest documented model:{" "}
                <span className="font-mono">{pending.result.canonicalModelId}</span>. Review before
                accepting.
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => acceptPending(key)}>
                Use official price
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setPendingRates(({ [key]: _removed, ...rest }) => rest)
                }
              >
                Keep current
              </Button>
            </div>
          </div>
        )}

        {cost && openCostTarget === targetKey && (
          <div className="mb-4 rounded-xl bg-ink-50/70 p-3 ring-1 ring-inset ring-ink-100">
            <div className="mb-3">
              <div className="text-xs font-semibold text-ink-700">Advanced rates</div>
              <p className="text-2xs text-ink-500">
                Usually filled from official documentation. Edit only when the provider has
                changed its billing structure.
              </p>
            </div>
            <ModelCostEditor
              key={`${editorSeed}-${targetKey}`}
              cost={cost}
              onChange={(next) =>
                patchCost(targetValue.provider, currentModel, next)
              }
            />
          </div>
        )}
      </div>
    );
  };

  const candidateExistingCost =
    resolution &&
    resolution.modelCost &&
    costs.models[costKey(resolution.provider, resolution.modelId)];
  const candidateUnchanged =
    Boolean(candidateExistingCost && resolution?.modelCost) &&
    costEquals(candidateExistingCost!, resolution!.modelCost!);
  const candidateAlreadyInTarget =
    Boolean(target && resolution) && modelAt(draft, target!) === resolution!.modelId;
  const showAdd = adding || Boolean(forcedTarget || resolution || resolutionError);
  const exceptions = [
    disconnectedProviders.length
      ? `${disconnectedProviders.map((provider) => PROVIDER_LABELS[provider]).join(", ")} unavailable`
      : null,
    unavailableModels.length ? `${unavailableModels.length} not live` : null,
    missingPrice.length ? `${missingPrice.length} need pricing` : null,
    invalidBindings ? `${invalidBindings} steps unassigned` : null,
    Object.keys(pendingRates).length
      ? `${Object.keys(pendingRates).length} prices to review`
      : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${exceptions.length ? "text-accent-800" : "text-ink-500"}`}>
          {exceptions.length ? exceptions.join(" · ") : `${selectedModels.length} models in slots`}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<ShieldCheck className="size-4" />}
            onClick={() => {
              setTestAll(true);
              allChecks
                .start({ publish: false })
                .catch((err: unknown) => toast.error(err instanceof Error ? err.message : "Could not start the model test."));
              setTimeout(() => allChecksRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
            }}
            loading={allRunActive}
            disabled={busy || selectedModels.length === 0}
            title="Check every model call this setup makes against the live API. Results from the last 30 days are reused; only missing checks cost a little."
          >
            Test all models
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="size-4" />}
            onClick={() => void fetchAllPrices()}
            loading={bulkRunning}
            disabled={busy || selectedModels.length === 0}
          >
            Fetch prices
          </Button>
          <Button
            size="sm"
            leftIcon={<Plus className="size-3.5" />}
            onClick={() => {
              setPanel("slots");
              setAdding(true);
            }}
            disabled={busy}
          >
            Add
          </Button>
        </div>
      </div>

      <EditorTabs
        items={[
          { id: "slots", label: "Slots" },
          { id: "assignments", label: "Assignments" },
          { id: "quality", label: "Image quality" },
        ]}
        value={panel}
        onChange={(id) => setPanel(id as Panel)}
      />

      {panel === "slots" && (
        <div className="space-y-6">
          {showAdd ? (
            <section ref={addPanelRef} className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-900">
                  {forcedTarget ? `Replace ${slotTargetLabel(forcedTarget)}` : "Add or replace a model"}
                </h2>
                <p className="text-sm text-ink-500">
                  Enter an exact model id. We confirm it is live and fetch its official price.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field label="Model id" className="min-w-0 flex-1">
                  <Input
                    list={listId}
                    value={modelId}
                    placeholder="e.g. gpt-image-2, gemini-2.5-flash or gemini-decision-1"
                    onChange={(event) => {
                      setModelId(event.target.value);
                      setResolution(null);
                      setResolutionError("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void validate();
                      }
                    }}
                  />
                  <datalist id={listId}>
                    {suggestions.map((suggestion) => (
                      <option key={suggestion} value={suggestion} />
                    ))}
                  </datalist>
                </Field>
                <Button
                  size="sm"
                  onClick={() => void validate()}
                  loading={resolving}
                  disabled={busy || !modelId.trim()}
                >
                  Validate &amp; fetch
                </Button>
                <Button variant="ghost" size="sm" onClick={resetAddPanel} disabled={busy}>
                  Cancel
                </Button>
              </div>
              {resolutionError && (
                <p className="flex items-start gap-2 text-sm text-danger-700">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  {resolutionError}
                </p>
              )}
              {resolution && resolution.modality === "decision" && !(resolution.found && resolution.modelCost) && target && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-ink-700">
                    <span className="font-mono font-semibold text-ink-900">{resolution.modelId}</span>
                    <ModalityBadge modality="decision" />
                    Use it and enter the price per 1M input tokens by hand.
                  </div>
                  <Button size="sm" onClick={applyResolution}>
                    Use in {slotTargetLabel(target)}
                  </Button>
                </div>
              )}
              {resolution?.found && resolution.modelCost && target && (
                <div className="flex flex-wrap items-start justify-between gap-3 border-t border-ink-100 pt-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="size-4 text-success-600" />
                      <span className="font-mono text-sm font-semibold text-ink-900">
                        {resolution.modelId}
                      </span>
                      <ModalityBadge modality={resolution.modality} />
                      <span className="text-sm text-ink-500">
                        Live on {PROVIDER_LABELS[resolution.provider]}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink-700">{summarizeCost(resolution.modelCost)}</p>
                    {resolution.approximate && (
                      <p className="mt-1 text-sm text-accent-700">
                        Pricing is from the closest documented variant{" "}
                        <span className="font-mono">{resolution.canonicalModelId}</span>. Review it
                        before use.
                      </p>
                    )}
                    {resolution.sourceQuote && (
                      <p className="mt-1 line-clamp-2 text-sm text-ink-500">
                        Source: “{resolution.sourceQuote}”
                      </p>
                    )}
                    {resolution.reportedCapabilities?.length ? (
                      <p className="mt-1 text-sm text-ink-500">
                        Provider reports: {resolution.reportedCapabilities.join(", ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="w-full space-y-2 sm:w-72">
                    <Field label="Use for">
                      <Select
                        value={slotTargetValue(target)}
                        options={targetOptions(resolution).map((option) => ({
                          value: slotTargetValue(option),
                          label: slotTargetLabel(option),
                        }))}
                        onChange={(event) => {
                          const next = targetOptions(resolution).find(
                            (option) => slotTargetValue(option) === event.target.value,
                          );
                          if (next) setTarget(next);
                        }}
                      />
                    </Field>
                    <Button
                      className="w-full"
                      onClick={applyResolution}
                      disabled={candidateAlreadyInTarget && candidateUnchanged}
                    >
                      {candidateAlreadyInTarget && candidateUnchanged
                        ? "Already up to date"
                        : resolution.approximate
                          ? "Use reviewed price"
                          : candidateAlreadyInTarget
                            ? "Update price"
                            : `Use in ${speedLabelFor(target)}`}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <div ref={addPanelRef} />
          )}

          <section className="space-y-3">
            <p className="text-sm text-ink-500">
              Each speed is a reusable slot. Replacing one updates every pipeline step assigned to
              it.
            </p>
            <div className="grid gap-6 lg:grid-cols-2">
              {ALL_PROVIDERS.map((provider) => (
                <div key={provider}>
                  <div className="flex items-center justify-between gap-2 pb-2">
                    <h3 className="text-sm font-semibold text-ink-900">
                      {PROVIDER_LABELS[provider]}
                    </h3>
                    <span
                      className={`text-sm ${
                        !settingsLoaded
                          ? "text-ink-500"
                          : providerAvailable[provider]
                            ? "text-success-700"
                            : "text-accent-800"
                      }`}
                    >
                      {!settingsLoaded
                        ? "Checking connection…"
                        : providerAvailable[provider]
                          ? "Connected"
                          : "Key unavailable"}
                    </span>
                  </div>
                  <p className="pb-1 text-xs font-medium text-ink-400">Text</p>
                  {TEXT_SPEEDS.map((speed) =>
                    renderSlot({ provider, modality: "text", speed }),
                  )}
                  <p className="mt-3 pb-1 text-xs font-medium text-ink-400">Image</p>
                  {IMAGE_SPEEDS.map((speed) =>
                    renderSlot({ provider, modality: "image", speed }),
                  )}
                  <p className="mt-3 pb-1 text-xs font-medium text-ink-400">Decision</p>
                  {providerHasDecisions(provider) ? (
                    DECISION_SPEEDS.map((speed) =>
                      renderSlot({ provider, modality: "decision", speed }),
                    )
                  ) : (
                    <p className="border-t border-ink-100 py-3 text-xs text-ink-400">
                      {PROVIDER_LABELS[provider]} has no decision API.
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          <Disclosure label="Image capabilities">
            <ImageCapabilitiesPanel config={draft} onChange={setCapabilities} />
          </Disclosure>
        </div>
      )}

      {panel === "assignments" && (
        <div className="space-y-6">
          <section className="space-y-3">
            <p className="text-sm text-ink-500">
              Which priced slot each generation step uses.
            </p>
            <div>
              <p className="pb-2 text-xs font-medium text-ink-400">Text and vision</p>
              {TEXT_ACTIONS.map((action) => {
                const binding = draft.textBindings[action.id];
                const value = binding.model
                  ? exactValue(binding.provider, binding.model)
                  : `${binding.provider}:${binding.speed}`;
                const exactListed = binding.model ? exactOptions.some((o) => o.value === value) : false;
                const valid = binding.model ? true : textValues.has(value);
                return (
                  <div
                    key={action.id}
                    className="grid gap-2 border-t border-ink-100 py-2.5 sm:grid-cols-[minmax(0,1fr)_20rem] sm:items-center"
                    title={action.help}
                  >
                    <span className="flex items-center gap-3 text-sm text-ink-700">
                      {action.label}
                      {OPTIONAL_TEXT_ACTIONS.includes(action.id) && (
                        <Toggle
                          checked={textActionEnabled(draft, action.id)}
                          label={`${action.label}: ${textActionEnabled(draft, action.id) ? "on" : "off"}`}
                          onChange={(on) => {
                            setDraft((config) => {
                              const { [action.id]: _was, ...rest } = config.textEnabled ?? {};
                              const { textEnabled: _old, ...base } = config;
                              return on ? (Object.keys(rest).length > 0 ? { ...base, textEnabled: rest } : base) : { ...base, textEnabled: { ...rest, [action.id]: false } };
                            });
                            setDirty(true);
                          }}
                        />
                      )}
                    </span>
                    <Select
                      value={valid ? value : ""}
                      options={[
                        ...(valid
                          ? []
                          : [{ value: "", label: "Select a priced model", disabled: true }]),
                        ...textOptions,
                        ...exactOptions,
                        // An exact model with no price row yet still shows, flagged.
                        ...(binding.model && !exactListed
                          ? [{ value, label: `${PROVIDER_LABELS[binding.provider]} · exact · ${binding.model} · price required` }]
                          : []),
                      ]}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (next.startsWith(EXACT_PREFIX)) {
                          const [provider, ...rest] = next.slice(EXACT_PREFIX.length).split("|");
                          // The slot stays as the fallback when this provider is unavailable.
                          const fallback = (TEXT_SPEEDS as string[]).includes(binding.speed) ? binding.speed : "slow";
                          setTextBinding(action.id, provider as ProviderId, fallback, rest.join("|"));
                          return;
                        }
                        const [provider, speed] = next.split(":");
                        setTextBinding(
                          action.id,
                          provider as ProviderId,
                          speed as TextSpeed,
                        );
                      }}
                    />
                    <TextActionParams
                      action={action.id}
                      params={textParamsFor(draft, action.id)}
                      fallback={textFallbackFor(draft, action.id)}
                      onChange={(params, fallback) => {
                        setDraft((config) => ({
                          ...config,
                          textParams: { ...config.textParams, [action.id]: params },
                          textFallback: { ...config.textFallback, [action.id]: fallback },
                        }));
                        setDirty(true);
                      }}
                    />
                  </div>
                );
              })}
              <p className="pb-2 pt-4 text-xs font-medium text-ink-400">Decisions</p>
              <p className="pb-2 text-xs text-ink-500">
                A decision model answers a fixed question about a text, with a confidence. When it fails, is
                unsure or is off, the step&apos;s fallback LLM above answers instead.
              </p>
              {DECISION_ACTIONS.map((action) => {
                const binding = draft.decisionBindings[action.id];
                const value = binding ? `${binding.provider}:${binding.speed}` : "";
                const on = Boolean(binding?.enabled);
                const valid = !on || decisionValues.has(value);
                const fallbackLabel =
                  TEXT_ACTIONS.find((text) => text.id === action.fallback)?.label ?? action.fallback;
                return (
                  <div
                    key={action.id}
                    className="grid gap-2 border-t border-ink-100 py-2.5 sm:grid-cols-[minmax(0,1fr)_20rem] sm:items-center"
                    title={action.help}
                  >
                    <span className="text-sm text-ink-700">{action.label}</span>
                    <Select
                      value={!on ? DECISION_OFF : valid ? value : ""}
                      options={[
                        ...(valid
                          ? []
                          : [{ value: "", label: "Select a priced model", disabled: true }]),
                        { value: DECISION_OFF, label: `Off · always ask ${fallbackLabel}` },
                        ...decisionOptions,
                      ]}
                      onChange={(event) => setDecisionBinding(action.id, event.target.value)}
                    />
                    {on && (
                      <DecisionActionParams
                        action={action.id}
                        params={decisionParamsFor(draft, action.id)}
                        stored={draft.decisionParams?.[action.id]}
                        fallbackLabel={fallbackLabel}
                        onChange={(params) => setDecisionParams(action.id, params)}
                      />
                    )}
                  </div>
                );
              })}
              <p className="pb-2 pt-4 text-xs font-medium text-ink-400">Artwork</p>
              {IMAGE_ACTIONS.map((action) => {
                const binding = draft.imageBindings[action.id]?.[CUSTOMER_IMAGE_TIER];
                const value = binding ? `${binding.provider}:${binding.speed}` : "";
                const valid = imageValues.has(value);
                return (
                  <div
                    key={action.id}
                    className="grid gap-2 border-t border-ink-100 py-2.5 sm:grid-cols-[minmax(0,1fr)_20rem] sm:items-center"
                    title={action.help}
                  >
                    <span className="text-sm text-ink-700">{action.label}</span>
                    <Select
                      value={valid ? value : ""}
                      options={[
                        ...(valid
                          ? []
                          : [{ value: "", label: "Select a priced model", disabled: true }]),
                        ...imageOptions,
                      ]}
                      onChange={(event) => {
                        const [provider, speed] = event.target.value.split(":");
                        setImageBinding(
                          action.id,
                          CUSTOMER_IMAGE_TIER,
                          provider as ProviderId,
                          speed as ImageSpeed,
                        );
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <Disclosure label="Historical economy bindings">
            <p className="text-sm text-ink-500">
              Retained for historical jobs and internal tools. Customers always use the artwork
              assignments above.
            </p>
            {IMAGE_ACTIONS.map((action) => {
              const tier: ImageTier = "quick";
              const binding = draft.imageBindings[action.id]?.[tier];
              const value = binding ? `${binding.provider}:${binding.speed}` : "";
              const valid = imageValues.has(value);
              return (
                <div
                  key={action.id}
                  className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_20rem] sm:items-center"
                >
                  <span className="text-sm text-ink-600">{action.label}</span>
                  <Select
                    value={valid ? value : ""}
                    options={[
                      ...(valid
                        ? []
                        : [{ value: "", label: "Select a priced model", disabled: true }]),
                      ...imageOptions,
                    ]}
                    onChange={(event) => {
                      const [provider, speed] = event.target.value.split(":");
                      setImageBinding(
                        action.id,
                        tier,
                        provider as ProviderId,
                        speed as ImageSpeed,
                      );
                    }}
                  />
                </div>
              );
            })}
          </Disclosure>
        </div>
      )}

      {panel === "quality" && <GenerationTuningPanel />}

      {testAll && (
        <ModelChecksPanel
          ref={allChecksRef}
          checks={allChecks}
          title="All model calls in use"
          onClose={() => {
            setTestAll(false);
            void allChecks.dismiss().catch(() => {});
          }}
        />
      )}

      <PreviousCheckRunNotice checks={checks} onRestore={restoreRun} />

      <ModelChecksPanel ref={checksRef} checks={checks} title="Checks before saving" />

      <AdminSaveBar
        dirty={dirty}
        saving={saving || saveButton.loading}
        saveDisabled={!ready || saveButton.disabled || (busy && !saveButton.loading)}
        saveTitle={
          !ready
            ? "Resolve pricing, assignments, and pending rate reviews before saving."
            : saveButton.title
        }
        saveLabel={saving ? "Saving…" : saveButton.label}
        status={saveButton.status}
        onSave={() => void onSave()}
        onDiscard={discard}
        discardDisabled={checking}
      />
    </div>
  );
}
