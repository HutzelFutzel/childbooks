"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy } from "lucide-react";
import { Callout } from "../../../components/Callout";
import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import {
  DERIVED_LEGAL_FACTS,
  LEGAL_FACTS,
  LEGAL_FACT_GROUPS,
  isLegalFactRequired,
  missingLegalFacts,
  type LegalFactDef,
  type LegalFacts,
} from "../../../../core/config/legalFacts";

/** `{{key}}` as a small chip that copies itself. */
export function PlaceholderChip({ factKey, className }: { factKey: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const token = `{{${factKey}}}`;
  return (
    <button
      type="button"
      title={`Copy ${token}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(token);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        } catch {
          toast.error("Could not copy.");
        }
      }}
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-ink-50 px-2 py-0.5 font-mono text-xs text-ink-500 ring-1 ring-inset ring-ink-100 transition-colors hover:bg-ink-100 hover:text-ink-700 pointer-coarse:py-1.5",
        className,
      )}
    >
      {token}
      {copied ? <Check aria-hidden className="size-3 text-success-600" /> : <Copy aria-hidden className="size-3" />}
    </button>
  );
}

function FactField({
  def,
  facts,
  onChange,
}: {
  def: LegalFactDef;
  facts: LegalFacts;
  onChange: (key: string, value: string) => void;
}) {
  const value = facts[def.key] ?? "";
  const required = isLegalFactRequired(def, facts);
  return (
    <div className="space-y-1.5">
      <Field label={def.label} required={required} hint={def.hint}>
        {def.type === "select" ? (
          <Select
            value={value}
            options={[{ value: "", label: "Choose…" }, ...(def.options ?? [])]}
            onChange={(e) => onChange(def.key, e.target.value)}
          />
        ) : (
          <Input
            type={def.type ?? "text"}
            value={value}
            placeholder={def.placeholder}
            aria-invalid={required && !value.trim() ? true : undefined}
            onChange={(e) => onChange(def.key, e.target.value)}
          />
        )}
      </Field>
      <PlaceholderChip factKey={def.key} />
    </div>
  );
}

/**
 * Business details: every fact the legal texts repeat, entered once. Texts use
 * them as `{{placeholders}}`, filled in when a page is rendered.
 */
export function LegalFactsPanel({
  facts,
  onChange,
}: {
  facts: LegalFacts;
  onChange: (key: string, value: string) => void;
}) {
  const readOnly = useReadOnly();
  const missing = missingLegalFacts(facts);
  // Facts that don't apply to the chosen legal form stay out of the way.
  const form = facts["business.legalForm"];
  const applies = (def: LegalFactDef) =>
    def.need === "required" ||
    def.need === "optional" ||
    isLegalFactRequired(def, facts) ||
    !form ||
    !!facts[def.key];

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold text-ink-900">Business details</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-500">
          Entered once, used in every document and language. Write a placeholder like{" "}
          <code className="rounded bg-ink-100 px-1 font-mono text-xs">{"{{contact.email}}"}</code> in any
          text and the page shows the current value. Change it here and every document follows.
        </p>
      </header>

      {missing.length > 0 ? (
        <Callout tone="warning" title={`${missing.length} required detail${missing.length === 1 ? "" : "s"} missing`}>
          {missing.map((f) => f.label).join(", ")}. Texts that use them show nothing in that place.
        </Callout>
      ) : (
        <Callout tone="success" title="All required details are filled in" />
      )}

      {LEGAL_FACT_GROUPS.map((group) => {
        const defs = LEGAL_FACTS.filter((f) => f.group === group.id && applies(f));
        if (defs.length === 0) return null;
        return (
          <section key={group.id} className="space-y-4 rounded-2xl border border-ink-100 bg-white p-5">
            <div>
              <h3 className="text-sm font-semibold text-ink-900">{group.label}</h3>
              <p className="text-xs text-ink-500">{group.hint}</p>
            </div>
            <fieldset disabled={readOnly} className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              {defs.map((def) => (
                <FactField key={def.key} def={def} facts={facts} onChange={onChange} />
              ))}
            </fieldset>
          </section>
        );
      })}

      <section className="space-y-3 rounded-2xl border border-dashed border-ink-200 p-5">
        <div>
          <h3 className="text-sm font-semibold text-ink-900">Combined placeholders</h3>
          <p className="text-xs text-ink-500">Built from the details above.</p>
        </div>
        <ul className="space-y-2">
          {DERIVED_LEGAL_FACTS.map((d) => (
            <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <PlaceholderChip factKey={d.key} />
              <span className="text-sm text-ink-600">{d.hint}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
