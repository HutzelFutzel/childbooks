"use client";

import { useEffect, useState } from "react";
import {
  PRINT_ORDER_STATE_LABEL,
  RESOLUTION_HINT,
  RESOLUTION_KINDS,
  RESOLUTION_LABEL,
  type PrintOrderRecord,
  type PrintOrderState,
  type ResolutionKind,
} from "../../../../core/orders/lifecycle";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { Field, Textarea } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { cn } from "../../../lib/cn";
import { fmtUsd } from "../format";

type BadgeTone = "brand" | "accent" | "neutral" | "success" | "danger" | "magic";

/** One color per meaning: waiting (accent), moving (brand), done (success), broken (danger), over (neutral). */
const STATE_TONE: Record<PrintOrderState, BadgeTone> = {
  paid: "accent",
  preparing_files: "magic",
  placing: "accent",
  retrying: "accent",
  placed: "brand",
  in_production: "brand",
  on_hold: "accent",
  shipped: "success",
  failed: "danger",
  rejected: "danger",
  cancelled: "neutral",
  refunded: "neutral",
  simulated: "neutral",
};

export function StateBadge({ state }: { state: PrintOrderState }) {
  return <Badge tone={STATE_TONE[state]}>{PRINT_ORDER_STATE_LABEL[state]}</Badge>;
}

/** A rehearsal (sandbox printer, or an admin's test order) is labelled so it is never mistaken for a real one. */
export function RehearsalTag({ order }: { order: Pick<PrintOrderRecord, "env" | "testOrder"> }) {
  if (order.testOrder) return <Badge tone="accent">Test order</Badge>;
  if (order.env !== "sandbox") return null;
  return <Badge>Sandbox</Badge>;
}

export function isRehearsal(order: Pick<PrintOrderRecord, "env" | "testOrder">): boolean {
  return order.testOrder === true || order.env === "sandbox";
}

/** Upscaling costs fractions of a cent per picture; two decimals would show $0.00 everywhere. */
export function fmtSmallUsd(n: number): string {
  if (n === 0) return "$0";
  return n < 1 ? `$${n.toFixed(4)}` : fmtUsd(n);
}

export const TIER_LABEL: Record<string, string> = {
  esrgan: "AI",
  lanczos: "Lanczos",
  "esrgan:cached": "AI (reused)",
  "lanczos:cached": "Lanczos (reused)",
};

export function tierLine(tiers: Record<string, number>): string {
  const parts = Object.entries(tiers)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${TIER_LABEL[t] ?? t} ${n}`);
  return parts.length ? parts.join(" · ") : "—";
}

/**
 * "How was this resolved?" — for one order or many. A note is asked for unless
 * the orders aren't real, so the next person knows what happened.
 */
export function ResolveDialog({
  open,
  onClose,
  onConfirm,
  count,
  defaultKind,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (kind: ResolutionKind, note: string) => void;
  count: number;
  defaultKind: ResolutionKind;
  busy: boolean;
  error?: string | null;
}) {
  const [kind, setKind] = useState<ResolutionKind>(defaultKind);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) {
      setKind(defaultKind);
      setNote("");
    }
  }, [open, defaultKind]);
  const needsNote = kind !== "not_real";
  const ready = !needsNote || note.trim().length > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={count === 1 ? "Mark this order resolved" : `Mark ${count} orders resolved`}
      size="max-w-lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} loading={busy} onClick={() => onConfirm(kind, note.trim())}>
            Mark resolved
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-600">
        {count === 1 ? "It leaves" : "They leave"} the “Needs you” list and stop alerting. Nothing is changed at the printer
        or in Stripe. If the printer reports something new, {count === 1 ? "it reopens" : "each reopens"} by itself.
      </p>
      <fieldset className="mt-4 space-y-2">
        <legend className="mb-1.5 text-sm font-medium text-ink-700">What happened?</legend>
        {RESOLUTION_KINDS.map((k) => (
          <label
            key={k}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 ring-1 ring-inset transition",
              kind === k ? "bg-brand-50 ring-brand-300" : "ring-ink-200 hover:bg-ink-50",
            )}
          >
            <input
              type="radio"
              name="resolution-kind"
              value={k}
              checked={kind === k}
              onChange={() => setKind(k)}
              className="mt-0.5 size-4 accent-brand-500"
            />
            <span>
              <span className="block text-sm font-medium text-ink-800">{RESOLUTION_LABEL[k]}</span>
              <span className="block text-xs text-ink-500">{RESOLUTION_HINT[k]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        className="mt-4"
        label={needsNote ? "What did you do?" : "Note (optional)"}
        required={needsNote}
        hint="Shown on the order's timeline."
      >
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
      {error && <p className="mt-3 rounded-lg bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}
    </Modal>
  );
}
