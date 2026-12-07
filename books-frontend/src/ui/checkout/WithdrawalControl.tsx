"use client";

/**
 * The § 356a BGB "Withdraw from contract" function on one purchase, in
 * Account → Payments: a button, then a confirmation step ("Confirm
 * withdrawal"), then the receipt. Shown only while the purchase still has a
 * right of withdrawal (`withdrawalEligibility`) and the EU rules apply.
 */
import { useState } from "react";
import Link from "next/link";
import { withdrawalEligibility } from "../../core/config/consumerLaw";
import type { UserPaymentRecord } from "../../platform/payments";
import { withdrawFromPayment } from "../../platform/consumerRights";
import { Button } from "../components/Button";
import { useLegalT } from "../i18n/legalT";
import { useEuConsumerRules } from "./ConsumerLawNotices";

function formatDateTime(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
}

export function WithdrawalControl({ payment }: { payment: UserPaymentRecord }) {
  const { t, locale } = useLegalT();
  const euRules = useEuConsumerRules();
  const [step, setStep] = useState<"idle" | "confirm" | "sending">("idle");
  const [error, setError] = useState<string | null>(null);
  const [receivedAt, setReceivedAt] = useState<number | null>(null);

  const withdrawnAt = receivedAt ?? payment.withdrawal?.requestedAt ?? null;
  if (withdrawnAt != null) {
    return (
      <p className="mt-3 rounded-xl border border-ink-100 bg-ink-50 px-3 py-2 text-xs text-ink-600">
        {receivedAt != null
          ? t("contracts.account.done", { receivedAt: formatDateTime(withdrawnAt, locale) })
          : `${t("contracts.account.withdrawn")} · ${formatDateTime(withdrawnAt, locale)}`}
      </p>
    );
  }
  if (!euRules) return null;
  const verdict = withdrawalEligibility(
    {
      kind: payment.kind,
      status: payment.status,
      amount: payment.amount,
      refundedAmount: payment.refundedAmount,
      createdAt: payment.createdAt,
      testOrder: payment.testOrder,
      digitalWaiver: payment.digitalWaiver,
      withdrawal: payment.withdrawal,
    },
    Date.now(),
  );
  if (!verdict.eligible) return null;

  const submit = async () => {
    setStep("sending");
    setError(null);
    try {
      const receipt = await withdrawFromPayment(payment.id, locale);
      setReceivedAt(receipt.receivedAt);
    } catch {
      setError(t("contracts.account.error"));
      setStep("confirm");
    }
  };

  if (step === "idle") {
    return (
      <div className="mt-3">
        <Button size="sm" variant="ghost" onClick={() => setStep("confirm")}>
          {t("contracts.account.withdraw")}
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-ink-200 bg-ink-50/60 p-3 text-xs text-ink-700">
      <p className="font-semibold text-ink-900">{t("contracts.account.withdrawTitle")}</p>
      <p className="leading-relaxed">
        {t("contracts.account.withdrawBody", {
          description: payment.description || payment.kind,
          deadline: new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(verdict.deadline)),
        })}
      </p>
      {error && (
        <p role="alert" className="text-danger-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={step === "sending"} onClick={() => void submit()}>
          {step === "sending" ? t("contracts.account.sending") : t("contracts.account.confirm")}
        </Button>
        <Button size="sm" variant="ghost" disabled={step === "sending"} onClick={() => setStep("idle")}>
          {t("contracts.account.keep")}
        </Button>
      </div>
    </div>
  );
}

/** Link to the public declaration form, for subscriptions and anything not listed. */
export function OtherContractsLink() {
  const { t } = useLegalT();
  const euRules = useEuConsumerRules();
  if (!euRules) return null;
  return (
    <p className="mt-4 text-center text-xs text-ink-500">
      <Link href="/cancel" className="font-medium underline underline-offset-2 hover:text-ink-800">
        {t("contracts.account.otherContracts")}
      </Link>
    </p>
  );
}
