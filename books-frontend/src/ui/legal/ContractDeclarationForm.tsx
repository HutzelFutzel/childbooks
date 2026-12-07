"use client";

/**
 * The public "Cancel contracts here" (§ 312k BGB) / "Withdraw from contract"
 * (§ 356a BGB) form at `/cancel`. Reachable from the footer without a login.
 * The declaration takes effect when we receive it. The confirmation shows (and
 * the email repeats) when that was, and its reference.
 */
import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { ContractDeclarationType } from "../../core/config/consumerLaw";
import { submitContractDeclaration, type DeclarationReceipt } from "../../platform/consumerRights";
import { Button } from "../components/Button";
import { Field, Input, Textarea } from "../components/Input";
import { useLegalT } from "../i18n/legalT";

export function ContractDeclarationForm({ initialType = "cancel" }: { initialType?: ContractDeclarationType }) {
  const { t, locale } = useLegalT();
  const openedAt = useMemo(() => Date.now(), []);
  const [type, setType] = useState<ContractDeclarationType>(initialType);
  const [mode, setMode] = useState<"ordinary" | "extraordinary">("ordinary");
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [contract, setContract] = useState("");
  const [endKind, setEndKind] = useState<"earliest" | "date">("earliest");
  const [endDate, setEndDate] = useState("");
  const [company, setCompany] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DeclarationReceipt | null>(null);

  const cancel = type === "cancel";
  const valid =
    name.trim() &&
    /.+@.+\..+/.test(email.trim()) &&
    contract.trim() &&
    (!cancel || mode === "ordinary" || reason.trim()) &&
    (!cancel || endKind === "earliest" || /^\d{4}-\d{2}-\d{2}$/.test(endDate));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || sending) return;
    setSending(true);
    setError(null);
    try {
      const result = await submitContractDeclaration({
        type,
        name: name.trim(),
        email: email.trim(),
        contract: contract.trim(),
        mode: cancel ? mode : undefined,
        reason: cancel && mode === "extraordinary" ? reason.trim() : undefined,
        endDate: cancel ? (endKind === "earliest" ? "earliest" : endDate) : undefined,
        locale,
        company,
        elapsedMs: Date.now() - openedAt,
      });
      setReceipt(result);
    } catch {
      setError(t("contracts.error"));
    } finally {
      setSending(false);
    }
  };

  if (receipt) {
    return (
      <div role="status" className="rounded-3xl border border-success-200 bg-success-50 p-6 text-success-900">
        <p className="flex items-center gap-2 font-semibold">
          <CheckCircle2 className="size-5" /> {t("contracts.doneTitle")}
        </p>
        <p className="mt-2 text-sm leading-relaxed">
          {t("contracts.doneBody", {
            receivedAt: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(
              new Date(receipt.receivedAt),
            ),
            ref: receipt.ref,
            email: email.trim(),
          })}
        </p>
      </div>
    );
  }

  const radio = "size-4 accent-ink-900";
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5 rounded-3xl border border-ink-100 bg-white p-6 shadow-soft">
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-ink-800">{t("contracts.typeLabel")}</legend>
        {(["cancel", "withdraw"] as const).map((v) => (
          <label key={v} className="flex items-center gap-2 text-sm text-ink-700">
            <input type="radio" name="type" className={radio} checked={type === v} onChange={() => setType(v)} />
            {v === "cancel" ? t("contracts.typeCancel") : t("contracts.typeWithdraw")}
          </label>
        ))}
      </fieldset>

      {cancel && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink-800">{t("contracts.modeLabel")}</legend>
          {(["ordinary", "extraordinary"] as const).map((v) => (
            <label key={v} className="flex items-center gap-2 text-sm text-ink-700">
              <input type="radio" name="mode" className={radio} checked={mode === v} onChange={() => setMode(v)} />
              {v === "ordinary" ? t("contracts.modeOrdinary") : t("contracts.modeExtraordinary")}
            </label>
          ))}
          {mode === "extraordinary" && (
            <Field label={t("contracts.reasonLabel")} htmlFor="decl-reason" required>
              <Textarea id="decl-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </Field>
          )}
        </fieldset>
      )}

      <Field label={t("contracts.nameLabel")} htmlFor="decl-name" required>
        <Input id="decl-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
      </Field>
      <Field label={t("contracts.emailLabel")} htmlFor="decl-email" required>
        <Input
          id="decl-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </Field>
      <Field label={t("contracts.contractLabel")} hint={t("contracts.contractHint")} htmlFor="decl-contract" required>
        <Input id="decl-contract" value={contract} onChange={(e) => setContract(e.target.value)} required />
      </Field>

      {cancel && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink-800">{t("contracts.endDateLabel")}</legend>
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input
              type="radio"
              name="end"
              className={radio}
              checked={endKind === "earliest"}
              onChange={() => setEndKind("earliest")}
            />
            {t("contracts.endDateEarliest")}
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm text-ink-700">
            <input type="radio" name="end" className={radio} checked={endKind === "date"} onChange={() => setEndKind("date")} />
            {t("contracts.endDateOn")}
            {endKind === "date" && (
              <Input
                type="date"
                aria-label={t("contracts.endDateOn")}
                className="h-9 w-auto"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
            )}
          </label>
        </fieldset>
      )}

      {/* Honeypot: hidden from people, filled in by naive bots. */}
      <input
        type="text"
        name="company"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
      />

      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" loading={sending} disabled={!valid}>
        {sending ? t("contracts.sending") : cancel ? t("contracts.submitCancel") : t("contracts.submitWithdraw")}
      </Button>
    </form>
  );
}
