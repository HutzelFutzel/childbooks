"use client";

/**
 * Per-action decision parameters on Configuration → Models → Assignments: how
 * sure the decision model must be before its answer is used, and how long the
 * app waits for it before asking the fallback LLM instead.
 */
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { DecisionActionId } from "../../../../core/ai/actions";
import {
  DECISION_PARAM_LIMITS,
  DEFAULT_DECISION_PARAMS,
  type DecisionCallParams,
} from "../../../../core/config/modelConfig";
import { cn } from "../../../lib/cn";

function clampOrUndefined(raw: string, min: number, max: number): number | undefined {
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

export function DecisionActionParams({
  action,
  params,
  stored,
  fallbackLabel,
  onChange,
  disabled,
}: {
  action: DecisionActionId;
  /** What the call runs with (stored, else shipped, else general default). */
  params: Required<DecisionCallParams>;
  /** What is stored for this action, so blank inputs show as blank. */
  stored: DecisionCallParams | undefined;
  /** The text step answering when the decision model can't. */
  fallbackLabel: string;
  onChange: (params: DecisionCallParams) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shipped = DEFAULT_DECISION_PARAMS[action] ?? {};
  const current = stored ?? {};
  const changed = JSON.stringify(current) !== JSON.stringify(shipped);
  const set = (patch: Partial<DecisionCallParams>) => {
    const next: DecisionCallParams = { ...current, ...patch };
    for (const key of Object.keys(next) as (keyof DecisionCallParams)[]) {
      if (next[key] === undefined) delete next[key];
    }
    onChange(next);
  };
  const { minConfidence, timeoutMs } = DECISION_PARAM_LIMITS;

  return (
    <div className="sm:col-span-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 text-2xs text-ink-400 hover:text-ink-700"
        aria-expanded={open}
      >
        <ChevronDown className={cn("size-3 transition", open && "rotate-180")} />
        {`at least ${Math.round(params.minConfidence * 100)}% sure · ${Math.round(params.timeoutMs / 100) / 10}s timeout · else ${fallbackLabel}`}
        {changed && <span className="rounded-full bg-accent-50 px-1.5 text-accent-700">changed</span>}
      </button>
      {open && (
        <div className="mt-2 grid gap-3 rounded-lg bg-ink-50/70 p-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="font-medium text-ink-700">Least confidence</span>
            <input
              type="number"
              step={0.01}
              min={minConfidence.min}
              max={minConfidence.max}
              disabled={disabled}
              value={current.minConfidence ?? ""}
              placeholder={String(params.minConfidence)}
              onChange={(event) =>
                set({ minConfidence: clampOrUndefined(event.target.value, minConfidence.min, minConfidence.max) })
              }
              className="mt-1 h-9 w-full rounded-lg border border-ink-200 bg-white px-2 text-xs"
            />
            <span className="mt-1 block text-2xs leading-relaxed text-ink-400">
              Between {minConfidence.min} and {minConfidence.max}. A less sure answer counts as undecided and the
              fallback LLM is asked. Higher is safer and asks the LLM more often.
            </span>
          </label>
          <label className="block text-xs">
            <span className="font-medium text-ink-700">Timeout (ms)</span>
            <input
              type="number"
              step={250}
              min={timeoutMs.min}
              max={timeoutMs.max}
              disabled={disabled}
              value={current.timeoutMs ?? ""}
              placeholder={String(params.timeoutMs)}
              onChange={(event) => set({ timeoutMs: clampOrUndefined(event.target.value, timeoutMs.min, timeoutMs.max) })}
              className="mt-1 h-9 w-full rounded-lg border border-ink-200 bg-white px-2 text-xs"
            />
            <span className="mt-1 block text-2xs leading-relaxed text-ink-400">
              The decision call is abandoned after this long and the fallback LLM answers instead, so the wait can
              add up to both.
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
