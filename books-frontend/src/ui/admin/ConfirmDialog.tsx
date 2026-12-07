"use client";

/**
 * One confirmation dialog for the whole admin, opened from anywhere with
 * `await adminConfirm({...})` — the drop-in, styled replacement for
 * `window.confirm()`. It names the consequence, can mark the action as
 * dangerous, and for the riskiest actions asks the admin to type a word first.
 *
 * `<AdminConfirmHost />` is mounted once by the admin shell. Outside the admin
 * (no host mounted) it falls back to the browser's own dialog, so a call never
 * silently resolves "yes".
 */
import { useEffect, useState } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { create } from "zustand";
import { Modal } from "../components/Modal";
import { Button } from "../components/Button";

export interface ConfirmOptions {
  title?: string;
  /** What happens if the admin says yes. Plain text or JSX. */
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button and a warning icon. */
  danger?: boolean;
  /** When set, the confirm button stays disabled until this exact text is typed. */
  requireText?: string;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

interface ConfirmStore {
  hostMounted: number;
  pending: PendingConfirm | null;
  open: (opts: ConfirmOptions) => Promise<boolean>;
  settle: (ok: boolean) => void;
}

const useConfirmStore = create<ConfirmStore>((set, get) => ({
  hostMounted: 0,
  pending: null,
  open: (opts) =>
    new Promise<boolean>((resolve) => {
      // A second confirm while one is open answers the first with "no".
      get().pending?.resolve(false);
      set({ pending: { ...opts, resolve } });
    }),
  settle: (ok) => {
    const pending = get().pending;
    set({ pending: null });
    pending?.resolve(ok);
  },
}));

function plainText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return "";
}

/**
 * Ask the admin to confirm. Accepts either an options object or, as a drop-in
 * for `window.confirm(message)`, a plain string.
 */
export function adminConfirm(opts: ConfirmOptions | string): Promise<boolean> {
  const options: ConfirmOptions = typeof opts === "string" ? { message: opts } : opts;
  const store = useConfirmStore.getState();
  if (store.hostMounted === 0) {
    const text = [options.title, plainText(options.message)].filter(Boolean).join("\n\n");
    return Promise.resolve(typeof window !== "undefined" && window.confirm(text || "Are you sure?"));
  }
  return store.open(options);
}

export function AdminConfirmHost() {
  const pending = useConfirmStore((s) => s.pending);
  const settle = useConfirmStore((s) => s.settle);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    useConfirmStore.setState((s) => ({ hostMounted: s.hostMounted + 1 }));
    return () => {
      useConfirmStore.setState((s) => ({ hostMounted: s.hostMounted - 1 }));
      useConfirmStore.getState().settle(false);
    };
  }, []);

  useEffect(() => setTyped(""), [pending]);

  const open = pending !== null;
  const danger = pending?.danger ?? false;
  const blocked = Boolean(pending?.requireText) && typed.trim() !== pending?.requireText;

  return (
    <Modal
      open={open}
      onClose={() => settle(false)}
      title={pending?.title ?? "Are you sure?"}
      size="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => settle(false)}>
            {pending?.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            size="sm"
            disabled={blocked}
            onClick={() => settle(true)}
            autoFocus={!pending?.requireText}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      }
    >
      <div className="flex gap-3">
        <span
          className={
            danger
              ? "flex size-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600"
              : "flex size-9 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-600"
          }
        >
          {danger ? <AlertTriangle className="size-4.5" /> : <HelpCircle className="size-4.5" />}
        </span>
        <div className="min-w-0 flex-1 space-y-3 text-sm text-ink-700">
          {pending?.message ? <div className="whitespace-pre-line">{pending.message}</div> : null}
          {pending?.requireText ? (
            <label className="block space-y-1.5">
              <span className="text-xs text-ink-500">
                Type <strong className="font-mono text-ink-900">{pending.requireText}</strong> to confirm
              </span>
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !blocked) settle(true);
                }}
                className="h-9 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-inset ring-ink-200 focus:outline-none focus:ring-brand-400"
              />
            </label>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
