"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Gauge, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  clampTuningToModel,
  createDefaultGenerationTuningConfig,
  generationTuningConfigSchema,
  normalizeGenerationTuningConfig,
  PROVIDER_DEFAULT,
  tuningChoicesFor,
  type ActionGenerationTuning,
  type GenerationTuningConfig,
} from "../../../core/config/generationTuning";
import { IMAGE_ACTIONS, type ImageActionId } from "../../../core/ai/actions";
import {
  CUSTOMER_IMAGE_TIER,
  resolveBoundImageModel,
} from "../../../core/config/modelConfig";
import { capabilitiesFor } from "../../../core/config/modelCapabilities";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import { useReadOnly } from "../../components/ReadOnlyContext";
import { Select } from "../../components/Select";
import { cn } from "../../lib/cn";
import { EditorTabs } from "./products/parts";
import { ModelChecksPanel, PreviousCheckRunNotice, checkedSaveButton } from "./models/ModelChecksPanel";
import type { ModelCheckRun } from "../../../core/ai/modelProbe";
import { useModelChecks } from "./models/useModelChecks";
import { useUnsavedChanges } from "../unsavedChanges";

const ACTION_COPY: Record<ImageActionId, { short: string; description: string }> = {
  anchorImage: {
    short: "Anchors",
    description: "Character, place, and object reference sheets.",
  },
  pageIllustration: {
    short: "Pages",
    description: "Interior page and spread artwork.",
  },
  coverIllustration: {
    short: "Covers",
    description: "Front and back cover artwork.",
  },
  portrait: {
    short: "Portraits",
    description: "Chat studio portraits of each person, drawn in the saved style.",
  },
};

function numberFrom(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function Toggle({
  checked,
  label,
  description,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  description: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "flex min-h-14 items-start gap-3 rounded-xl px-3 py-2.5",
        "ring-1 ring-inset ring-ink-100 transition-colors",
        checked ? "bg-brand-50/50" : "bg-white",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-ink-50",
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink-800">{label}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">
          {description}
        </span>
      </span>
    </label>
  );
}

export function GenerationTuningPanel() {
  const readOnly = useReadOnly();
  const {
    generationTuning,
    loadGenerationTuning,
    saveGenerationTuning,
    modelConfig,
  } = useAppConfigStore();
  const [draft, setDraft] = useState<GenerationTuningConfig>(generationTuning);
  const [action, setAction] = useState<ImageActionId>("pageIllustration");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadGenerationTuning()
      .then((config) => {
        if (active) setDraft(config);
      })
      .catch((error) => {
        const message =
          error instanceof Error ? error.message : "Could not load image settings.";
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadGenerationTuning]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(generationTuning);
  useUnsavedChanges(dirty, { save: () => save() });
  // A new quality or format is a new image call: it passes a live check before it is saved.
  const checkDraft = useMemo(() => ({ tuning: draft }), [draft]);
  // The server publishes a passing "Check & save" run itself, possibly after this
  // tab closed; reload so the editor shows what is now saved.
  const onPublished = useCallback(() => {
    toast.success("Checks passed — image generation settings saved.");
    void loadGenerationTuning().then(setDraft).catch(() => {});
  }, [loadGenerationTuning]);
  const checks = useModelChecks({ draft: checkDraft, active: dirty && !readOnly, target: "generation-tuning", onPublished });
  const restoreRun = (run: ModelCheckRun): boolean => {
    const parsed = generationTuningConfigSchema.safeParse(run.draft.tuning);
    if (!parsed.success) return false;
    setDraft(normalizeGenerationTuningConfig(parsed.data));
    return true;
  };
  const checksRef = useRef<HTMLDivElement>(null);
  const saveButton = checkedSaveButton(checks, "Save image settings");
  const current = draft.actions[action];
  const selectedModel = resolveBoundImageModel(
    modelConfig,
    action,
    CUSTOMER_IMAGE_TIER,
  );
  const capabilities = useMemo(
    () => capabilitiesFor(selectedModel, modelConfig.capabilities),
    [selectedModel, modelConfig.capabilities],
  );
  const choices = useMemo(
    () => tuningChoicesFor(selectedModel ? capabilities : null),
    [selectedModel, capabilities],
  );
  const [resetNotes, setResetNotes] = useState<string[]>([]);

  // A setting the model cannot take is put back to the provider default rather
  // than kept: a saved value from before a model change, or an old default.
  useEffect(() => {
    if (loading) return;
    const notes: string[] = [];
    const actions = { ...draft.actions };
    for (const item of IMAGE_ACTIONS) {
      const model = resolveBoundImageModel(modelConfig, item.id, CUSTOMER_IMAGE_TIER);
      const { tuning, reset } = clampTuningToModel(
        actions[item.id],
        model ? capabilitiesFor(model, modelConfig.capabilities) : null,
      );
      if (reset.length > 0) {
        actions[item.id] = tuning;
        notes.push(`${ACTION_COPY[item.id].short}: ${reset.join(", ")}`);
      }
    }
    if (notes.length === 0) return;
    setDraft((value) => ({ ...value, actions }));
    setResetNotes((value) => [...value, ...notes]);
  }, [draft, loading, modelConfig]);
  const patchAction = (patch: Partial<ActionGenerationTuning>) => {
    setDraft((value) => ({
      ...value,
      actions: {
        ...value.actions,
        [action]: { ...value.actions[action], ...patch },
      },
    }));
  };

  const patchReferences = (
    patch: Partial<ActionGenerationTuning["references"]>,
  ) => {
    patchAction({ references: { ...current.references, ...patch } });
  };

  const patchQualityControl = (
    patch: Partial<ActionGenerationTuning["qualityControl"]>,
  ) => {
    patchAction({
      qualityControl: { ...current.qualityControl, ...patch },
    });
  };

  const resetAction = () => {
    const defaults = createDefaultGenerationTuningConfig();
    setDraft((value) => ({
      ...value,
      actions: { ...value.actions, [action]: defaults.actions[action] },
    }));
  };

  const save = async () => {
    // Step 1: the live checks, run by the server; it saves the settings itself
    // when every check passes, so this tab may close meanwhile.
    if (checks.phase === "needed" || checks.phase === "failed" || checks.phase === "publish-failed") {
      checksRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      try {
        await checks.start({ publish: true });
        toast.info("Checking on the server. The settings are saved automatically when every check passes.");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not start the model checks.");
      }
      return;
    }
    if (checks.phase !== "passed" && checks.phase !== "none-needed") return;
    setSaving(true);
    try {
      await saveGenerationTuning(draft);
      toast.success("Image generation settings saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save image settings.");
      checks.replan();
    } finally {
      setSaving(false);
    }
  };

  const qc = current.qualityControl;
  const modelName = selectedModel?.id ?? "No production model selected";
  const qualityOptions = [
    { value: PROVIDER_DEFAULT, label: "Provider default" },
    ...choices.qualities.map((quality) => ({
      value: quality,
      label: quality === "auto" ? "Auto" : quality[0].toUpperCase() + quality.slice(1),
    })),
  ];
  const repairQualityOptions = choices.qualities.map((quality) => ({
    value: quality,
    label: quality[0].toUpperCase() + quality.slice(1),
  }));
  const formatOptions = [
    { value: PROVIDER_DEFAULT, label: "Provider default" },
    ...choices.formats.map((format) => ({
      value: format,
      label: format.toUpperCase(),
    })),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Generation payload and quality checks. Applies to newly started renders within about 30
          seconds. Saves separately from models and costs.
        </p>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RotateCcw className="size-3.5" />}
          onClick={resetAction}
          disabled={loading || saving || readOnly}
        >
          Reset {ACTION_COPY[action].short.toLowerCase()}
        </Button>
      </div>

      <EditorTabs
        items={IMAGE_ACTIONS.map((item) => ({
          id: item.id,
          label: ACTION_COPY[item.id].short,
        }))}
        value={action}
        onChange={(id) => setAction(id as ImageActionId)}
      />

      <div className="space-y-6">
        {loadError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-50 px-3 py-2.5 text-xs text-danger-700 ring-1 ring-inset ring-danger-200">
            <span className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" />
              {loadError}
            </span>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="size-3.5" />}
              disabled={loading}
              onClick={() => {
                setLoading(true);
                setLoadError(null);
                void loadGenerationTuning()
                  .then(setDraft)
                  .catch((error) =>
                    setLoadError(
                      error instanceof Error
                        ? error.message
                        : "Could not load image settings.",
                    ),
                  )
                  .finally(() => setLoading(false));
              }}
            >
              Retry
            </Button>
          </div>
        )}
        {resetNotes.length > 0 && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl bg-accent-50 px-3 py-2.5 text-xs text-accent-900 ring-1 ring-inset ring-accent-200"
          >
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent-600" />
              <span>
                The production model does not accept these, so they went back to the provider
                default. Save to keep the change.
                <span className="mt-1 block">{resetNotes.join(" · ")}</span>
              </span>
            </span>
            <button
              type="button"
              onClick={() => setResetNotes([])}
              className="shrink-0 font-medium underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-ink-800">
              {ACTION_COPY[action].description}
            </p>
            <p className="mt-0.5 font-mono text-2xs text-ink-500">{modelName}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-50 px-2.5 py-1 text-2xs font-medium text-ink-600">
              <Gauge className="size-3.5" />
              {capabilities.traits.latency ?? "unknown"} latency profile
            </span>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              Render
            </h3>
            <p className="mt-1 text-xs text-ink-500">
              Provider defaults are safest when models change. Only choices the production model accepts are offered.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Image quality" hint="Lower is faster; higher preserves fine detail.">
              <Select
                value={current.quality}
                options={qualityOptions}
                disabled={loading || saving}
                onChange={(event) =>
                  patchAction({
                    quality: event.target.value as ActionGenerationTuning["quality"],
                  })
                }
              />
            </Field>
            <Field label="Output format" hint="PNG is lossless; WebP and JPEG can be smaller.">
              <Select
                value={current.outputFormat}
                options={formatOptions}
                disabled={loading || saving}
                onChange={(event) => {
                  const outputFormat =
                    event.target.value as ActionGenerationTuning["outputFormat"];
                  patchAction({
                    outputFormat,
                    ...(outputFormat === "jpeg" || outputFormat === "webp"
                      ? {}
                      : { outputCompression: null }),
                  });
                }}
              />
            </Field>
            <Field label="Retry after failure" hint="Retries improve reliability but can double latency.">
              <Select
                value={String(current.retries)}
                options={[
                  { value: "0", label: "No retry" },
                  { value: "1", label: "Retry once" },
                  { value: "2", label: "Retry twice" },
                ]}
                disabled={loading || saving}
                onChange={(event) =>
                  patchAction({ retries: numberFrom(event.target.value, current.retries) })
                }
              />
            </Field>
          </div>
          <Field
            label="Lossy compression quality"
            hint="Only applies to models and formats that support compression. Leave blank for the provider default."
            className="max-w-xs"
          >
            <Input
              type="number"
              min={0}
              max={100}
              placeholder="Provider default"
              value={current.outputCompression ?? ""}
              disabled={
                loading ||
                saving ||
                !choices.compression ||
                (current.outputFormat !== "jpeg" && current.outputFormat !== "webp")
              }
              onChange={(event) =>
                patchAction({
                  outputCompression:
                    event.target.value === ""
                      ? null
                      : numberFrom(event.target.value, current.outputCompression ?? 80),
                })
              }
            />
          </Field>
        </div>

        <div className="border-t border-ink-100 pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            References
          </h3>
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            <Field label="Maximum images" hint="Optional images only; required edit and restyle bases are retained.">
              <Input
                type="number"
                min={0}
                max={64}
                value={current.references.maxImages}
                disabled={loading || saving}
                onChange={(event) =>
                  patchReferences({
                    maxImages: numberFrom(event.target.value, current.references.maxImages),
                  })
                }
              />
            </Field>
            <Field label="Longest edge (px)" hint="Mask-aligned composition images stay at their original size.">
              <Input
                type="number"
                min={256}
                max={4096}
                step={128}
                value={current.references.maxDimension}
                disabled={loading || saving}
                onChange={(event) =>
                  patchReferences({
                    maxDimension: numberFrom(
                      event.target.value,
                      current.references.maxDimension,
                    ),
                  })
                }
              />
            </Field>
            <Field label="Encoding quality" hint="Affects reference upload size, not final output quality.">
              <Input
                type="number"
                min={40}
                max={100}
                value={current.references.encodingQuality}
                disabled={loading || saving}
                onChange={(event) =>
                  patchReferences({
                    encodingQuality: numberFrom(
                      event.target.value,
                      current.references.encodingQuality,
                    ),
                  })
                }
              />
            </Field>
          </div>
        </div>

        <div className="border-t border-ink-100 pt-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                Quality checks
              </h3>
              <p className="mt-1 text-xs text-ink-500">
                Optional checks stop when either cap is reached; the primary image is kept.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success-700">
              <ShieldCheck className="size-3.5" />
              Bounded post-processing
            </span>
          </div>

          {action === "coverIllustration" && (
            <p className="mt-3 rounded-xl bg-info-50 px-3 py-2.5 text-xs leading-relaxed text-info-800">
              These checks apply to ordinary cover renders. A back cover generated as a
              pixel-continuous continuation keeps its required mask-aligned front-cover edge and
              skips subject binding and duplicate cleanup.
            </p>
          )}

          <div className="mt-3 grid gap-4 md:grid-cols-3">
            <Field label="Time budget (seconds)" hint="Maximum time spent after the main render.">
              <Input
                type="number"
                min={0}
                max={180}
                step={5}
                value={qc.budgetMs / 1000}
                disabled={loading || saving}
                onChange={(event) =>
                  patchQualityControl({
                    budgetMs:
                      numberFrom(event.target.value, qc.budgetMs / 1000) * 1000,
                  })
                }
              />
            </Field>
            <Field label="Maximum repair attempts" hint="Hard cap including failed requests and retries.">
              <Input
                type="number"
                min={0}
                max={12}
                value={qc.maxImageCalls}
                disabled={loading || saving}
                onChange={(event) =>
                  patchQualityControl({
                    maxImageCalls: numberFrom(event.target.value, qc.maxImageCalls),
                  })
                }
              />
            </Field>
            <Field label="Repair quality" hint="Small masked regions usually need less detail.">
              <Select
                value={qc.repairQuality}
                options={repairQualityOptions}
                disabled={loading || saving}
                onChange={(event) =>
                  patchQualityControl({
                    repairQuality:
                      event.target.value as ActionGenerationTuning["qualityControl"]["repairQuality"],
                  })
                }
              />
            </Field>
          </div>

          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {action !== "anchorImage" && action !== "portrait" && (
              <>
                <Toggle
                  checked={qc.bindingPass}
                  label="Locate subjects after rendering"
                  description="Records where each character appears and enables duplicate cleanup."
                  disabled={loading || saving || readOnly}
                  onChange={(bindingPass) =>
                    patchQualityControl({
                      bindingPass,
                      ...(bindingPass
                        ? {}
                        : {
                            duplicateRepairLimit: 0,
                            embeddedRepairLimit: 0,
                          }),
                    })
                  }
                />
                <Toggle
                  checked={qc.duplicateRepairLimit > 0}
                  label="Remove duplicate subjects"
                  description="Repairs accidental extra copies, up to the configured limit."
                  disabled={loading || saving || readOnly || !qc.bindingPass}
                  onChange={(enabled) =>
                    patchQualityControl({ duplicateRepairLimit: enabled ? 2 : 0 })
                  }
                />
              </>
            )}
            {action === "anchorImage" && (
              <>
                <Toggle
                  checked={qc.gridCheck}
                  label="Verify anchor sheet grid"
                  description="Checks the panel count and regenerates once when it is wrong."
                  disabled={loading || saving || readOnly}
                  onChange={(gridCheck) => patchQualityControl({ gridCheck })}
                />
                <Toggle
                  checked={qc.flattenBackground}
                  label="Clean reference-sheet background"
                  description="Locally flattens near-white backgrounds after generation."
                  disabled={loading || saving || readOnly}
                  onChange={(flattenBackground) =>
                    patchQualityControl({ flattenBackground })
                  }
                />
              </>
            )}
            {action === "portrait" && (
              <Toggle
                checked={qc.portraitCheck}
                label="Verify finished portraits"
                description="Checks identity, requested traits, composition and art style, then redraws once on a clear miss."
                disabled={loading || saving || readOnly}
                onChange={(portraitCheck) => patchQualityControl({ portraitCheck })}
              />
            )}
            {action !== "portrait" && (
              <Toggle
                checked={qc.embeddedRepairLimit > 0}
                label="Clean embedded-object conflicts"
                description="Removes generic objects that conflict with a specific anchored design."
                disabled={
                  loading ||
                  saving ||
                  readOnly ||
                  (action !== "anchorImage" && !qc.bindingPass)
                }
                onChange={(enabled) =>
                  patchQualityControl({ embeddedRepairLimit: enabled ? 1 : 0 })
                }
              />
            )}
          </div>

          <details className="mt-4 rounded-xl bg-ink-50/60 ring-1 ring-inset ring-ink-100">
            <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-ink-700">
              Repair limits
            </summary>
            <div className="grid gap-4 border-t border-ink-100 px-3 py-3 sm:grid-cols-2">
              <Field label="Duplicate repair limit">
                <Input
                  type="number"
                  min={0}
                  max={8}
                  value={qc.duplicateRepairLimit}
                  disabled={loading || saving || action === "anchorImage"}
                  onChange={(event) =>
                    patchQualityControl({
                      duplicateRepairLimit: numberFrom(
                        event.target.value,
                        qc.duplicateRepairLimit,
                      ),
                    })
                  }
                />
              </Field>
              <Field label="Embedded repair limit">
                <Input
                  type="number"
                  min={0}
                  max={8}
                  value={qc.embeddedRepairLimit}
                  disabled={
                    loading ||
                    saving ||
                    (action !== "anchorImage" && !qc.bindingPass)
                  }
                  onChange={(event) =>
                    patchQualityControl({
                      embeddedRepairLimit: numberFrom(
                        event.target.value,
                        qc.embeddedRepairLimit,
                      ),
                    })
                  }
                />
              </Field>
            </div>
          </details>
        </div>

        <details className="rounded-xl bg-white ring-1 ring-inset ring-ink-100">
          <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-ink-700">
            Advanced execution
          </summary>
          <div className="border-t border-ink-100 px-3 py-3">
            <Field
              label="Parallel subject edits"
              hint="Applies globally. Raise only when provider image-rate limits have headroom."
              className="max-w-xs"
            >
              <Select
                value={String(draft.execution.surgicalConcurrency)}
                options={[1, 2, 3, 4, 5, 6].map((value) => ({
                  value: String(value),
                  label: `${value} at a time`,
                }))}
                disabled={loading || saving}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    execution: {
                      ...value.execution,
                      surgicalConcurrency: numberFrom(
                        event.target.value,
                        value.execution.surgicalConcurrency,
                      ),
                    },
                  }))
                }
              />
            </Field>
          </div>
        </details>

        <details className="rounded-xl bg-ink-50/60 ring-1 ring-inset ring-ink-100">
          <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-ink-700">
            Runtime limits
          </summary>
          <div className="grid gap-3 border-t border-ink-100 px-3 py-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div><span className="block text-ink-500">Task timeout</span><strong className="text-ink-800">4 minutes</strong></div>
            <div><span className="block text-ink-500">Request budget</span><strong className="text-ink-800">280 seconds</strong></div>
            <div><span className="block text-ink-500">Worker concurrency</span><strong className="text-ink-800">Default 2 per instance</strong></div>
            <div><span className="block text-ink-500">Queue concurrency</span><strong className="text-ink-800">Default 10 tasks</strong></div>
            <p className="sm:col-span-2 lg:col-span-4 text-ink-500">
              Deployment-controlled safety limits are shown for context and cannot be changed live.
            </p>
          </div>
        </details>
      </div>

      {!readOnly && <PreviousCheckRunNotice checks={checks} onRestore={restoreRun} />}

      {!readOnly && dirty && (
        <>
          <ModelChecksPanel ref={checksRef} checks={checks} title="Checks before saving" />
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-sm text-ink-500" aria-live="polite">
              {saveButton.status.replace("Unsaved changes", "Unsaved image settings")}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={saving || checks.phase === "running" || checks.phase === "publishing"}
              onClick={() => setDraft(generationTuning)}
            >
              Discard
            </Button>
            <Button
              size="sm"
              loading={saving || saveButton.loading}
              disabled={loading || Boolean(loadError) || saveButton.disabled}
              title={saveButton.title}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : saveButton.label}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
