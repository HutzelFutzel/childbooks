"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Layers, Minus, Pencil, Plus, TriangleAlert, X } from "lucide-react";
import { cn } from "../lib/cn";
import { spring } from "../lib/motion";
import { AnimatedSwap, Collapse } from "./CheckoutKit";

export interface VersionRow {
  id: string;
  /** "Hardcover · Matte", in the customer's words. */
  label: string;
  copies: number;
  /** The one the pickers above are editing. */
  active: boolean;
  /** Most copies this row may go up to with the rest of the order as it is. */
  maxCopies: number;
  /** Why this version can't be ordered as it stands. */
  problem?: string | null;
  /** Something worth knowing that isn't a problem. */
  note?: string | null;
  /** False when it can't be loaded into the pickers (its binding isn't offered here). */
  editable: boolean;
}

/**
 * The versions on one order — a hardcover for the shelf and a paperback for the
 * bag — as a short list under the pickers. One order, one shipping charge;
 * the printer may still send the versions in separate boxes.
 *
 * The pickers above always edit ONE version; this list is the rest of the order.
 * With a single version it is just a quiet offer to add another, so the common
 * order looks exactly as it did.
 */
export function OrderVersions({
  rows,
  canAdd,
  addBlockedReason,
  onAdd,
  onEdit,
  onRemove,
  onCopies,
}: {
  rows: VersionRow[];
  canAdd: boolean;
  /** Shown instead of the add button's hint when it's disabled. */
  addBlockedReason: string | null;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onCopies: (id: string, copies: number) => void;
}) {
  const several = rows.length > 1;
  return (
    <div className="space-y-2.5">
      {several && (
        <div>
          <p className="text-[13px] font-semibold text-ink-800" id="order-versions-label">
            In this order
          </p>
          <p className="text-xs text-ink-500">
            One order, one shipping charge, all to the same address. Pick a version to change it above.
          </p>
        </div>
      )}
      <AnimatePresence initial={false}>
        {several && (
          <Collapse key="versions">
            <ul aria-labelledby="order-versions-label" className="space-y-2">
              <AnimatePresence initial={false}>
                {rows.map((row, i) => (
                  <motion.li
                    key={row.id}
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={spring}
                    className={cn(
                      "rounded-2xl bg-white px-3 py-2.5 ring-1 ring-inset transition-colors motion-reduce:transition-none",
                      row.active ? "bg-brand-50/60 ring-brand-300" : row.problem ? "ring-danger-200" : "ring-ink-200",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                          row.active ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-600",
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium capitalize text-ink-800">{row.label}</span>
                        <span className="block text-xs text-ink-500">
                          {row.active ? (
                            <>
                              Editing above ·{" "}
                              <AnimatedSwap value={`${row.copies} ${row.copies === 1 ? "copy" : "copies"}`} />
                            </>
                          ) : (
                            `${row.copies} ${row.copies === 1 ? "copy" : "copies"}`
                          )}
                        </span>
                      </span>
                      {!row.active && (
                        <span
                          role="group"
                          aria-label={`Copies of ${row.label}`}
                          className="inline-flex items-center rounded-xl bg-white ring-1 ring-inset ring-ink-200"
                        >
                          <button
                            type="button"
                            aria-label={`One fewer copy of ${row.label}`}
                            disabled={row.copies <= 1}
                            onClick={() => onCopies(row.id, row.copies - 1)}
                            className="flex size-7 items-center justify-center rounded-lg text-ink-600 transition hover:bg-ink-100 disabled:opacity-30 disabled:hover:bg-transparent"
                          >
                            <Minus className="size-3.5" />
                          </button>
                          <output className="w-7 text-center text-sm font-semibold tabular-nums text-ink-900">
                            {row.copies}
                          </output>
                          <button
                            type="button"
                            aria-label={`One more copy of ${row.label}`}
                            disabled={row.copies >= row.maxCopies}
                            onClick={() => onCopies(row.id, row.copies + 1)}
                            className="flex size-7 items-center justify-center rounded-lg text-ink-600 transition hover:bg-ink-100 disabled:opacity-30 disabled:hover:bg-transparent"
                          >
                            <Plus className="size-3.5" />
                          </button>
                        </span>
                      )}
                      {!row.active && row.editable && (
                        <button
                          type="button"
                          onClick={() => onEdit(row.id)}
                          aria-label={`Change ${row.label}`}
                          className="flex size-8 items-center justify-center rounded-xl text-ink-500 transition hover:bg-ink-100 hover:text-ink-800"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemove(row.id)}
                        aria-label={`Remove ${row.label} from the order`}
                        className="flex size-8 items-center justify-center rounded-xl text-ink-400 transition hover:bg-danger-50 hover:text-danger-600"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    {(row.problem || row.note) && (
                      <p
                        className={cn(
                          "mt-1.5 flex items-start gap-1.5 pl-10 text-xs leading-relaxed",
                          row.problem ? "text-danger-600" : "text-ink-500",
                        )}
                      >
                        {row.problem && <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />}
                        {row.problem ?? row.note}
                      </p>
                    )}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </Collapse>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={onAdd}
        disabled={!canAdd}
        className={cn(
          "group/add flex w-full items-center gap-3 rounded-2xl border border-dashed border-ink-300 bg-white/60 px-3 py-2.5 text-left transition",
          "hover:border-brand-400 hover:bg-brand-50/40 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-ink-300 disabled:hover:bg-white/60",
        )}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink-600 transition group-hover/add:bg-brand-500 group-hover/add:text-white group-disabled/add:bg-ink-100 group-disabled/add:text-ink-600">
          {several ? <Plus className="size-4" /> : <Layers className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink-800">Add another version</span>
          <span className="block text-xs text-ink-500">
            {addBlockedReason ??
              (several
                ? "Another binding or finish of the same book, with no extra shipping charge."
                : "A hardcover and a paperback? Order both together and pay shipping once.")}
          </span>
        </span>
      </button>
    </div>
  );
}
