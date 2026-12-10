"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CreditCard } from "lucide-react";
import { backendFetch } from "../../../platform/backend";
import { Toggle } from "../../components/Toggle";
import { cn } from "../../lib/cn";

interface CheckoutUiStatus {
  /** The admin switch. */
  inApp: boolean;
  /** A publishable key of the same mode as the secret key is set for this environment. */
  publishableKeyConfigured: boolean;
  /** Both: buyers actually pay in the app. */
  active: boolean;
  env: "sandbox" | "live";
}

async function readError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    return json.error?.message ?? "Request failed.";
  } catch {
    return "Request failed.";
  }
}

/**
 * "Where buyers pay": in the app (Stripe Elements inside our checkout) or on
 * Stripe's hosted page. The checkout sessions, prices, tax, webhook and invoices
 * are the same either way; only the payment screen changes. The server refuses
 * to switch on without a publishable key, because the storefront's first button
 * says "Continue to payment" while this is on.
 */
export function CheckoutUiCard() {
  const [status, setStatus] = useState<CheckoutUiStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await backendFetch("/admin/stripe/checkout-ui");
      if (!res.ok) throw new Error(await readError(res));
      setStatus((await res.json()) as CheckoutUiStatus);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the payment setting.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flip = async (inApp: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const res = await backendFetch("/admin/stripe/checkout-ui", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inApp }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setStatus((await res.json()) as CheckoutUiStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const keyName = status?.env === "live" ? "STRIPE_LIVE_PUBLISHABLE_KEY" : "STRIPE_SANDBOX_PUBLISHABLE_KEY";

  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex size-9 items-center justify-center rounded-xl",
              status?.active ? "bg-success-50 text-success-600" : "bg-ink-50 text-ink-500",
            )}
          >
            <CreditCard className="size-4.5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink-800">Where buyers pay</p>
            <p className="text-xs text-ink-500">
              {!status
                ? "Loading…"
                : status.active
                  ? `In the app · ${status.env}`
                  : `Stripe's hosted page · ${status.env}`}
            </p>
          </div>
        </div>
        <Toggle
          checked={status?.inApp ?? false}
          onChange={(next) => void flip(next)}
          disabled={!status || saving}
          label="Pay in the app"
        />
      </div>

      <p className="mt-3 text-xs leading-relaxed text-ink-500">
        On: every checkout (print orders, ebook, Sparks, gifts, memberships) shows its payment step on our
        own page with Stripe&apos;s secure fields, wallets and saved cards. Off: buyers are sent to
        Stripe&apos;s page as before. Prices, tax, invoices and the webhook are the same either way.
      </p>

      {status && !status.publishableKeyConfigured && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-accent-50 px-3 py-2 text-xs text-accent-800 ring-1 ring-accent-100">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            No Stripe {status.env} publishable key, so in-app payment can&apos;t be switched on. Add it in
            Admin → System → Secrets → Integration settings (or <code className="font-mono">{keyName}</code> in the
            functions env). It must be the same mode as the secret key.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-700 ring-1 ring-danger-100"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}
    </div>
  );
}
