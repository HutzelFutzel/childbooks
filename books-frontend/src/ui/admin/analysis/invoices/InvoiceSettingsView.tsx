"use client";

/**
 * Invoices → Design & content. Every setting of the invoices we issue, next to
 * a live preview rendered by the same code that renders real invoices.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Eye, Loader2, RotateCcw } from "lucide-react";
import {
  INVOICE_LABEL_HINTS,
  INVOICE_LABEL_KEYS,
  INVOICE_LANGUAGES,
  INVOICE_LANGUAGE_LABELS,
  defaultInvoiceTexts,
  missingSellerFields,
  type InvoiceLanguage,
  type InvoiceSeller,
  type InvoiceSettings,
  type InvoiceTexts,
} from "../../../../core/invoices/settings";
import { formatInvoiceNumber } from "../../../../core/invoices/document";
import {
  fetchInvoiceSettings,
  previewInvoice,
  saveInvoiceSettings,
  setInvoiceCounter,
  type CounterState,
} from "../../../../platform/invoices";
import { Button } from "../../../components/Button";
import { Callout } from "../../../components/Callout";
import { Field, Input, Textarea } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { EditorTabs, Grid, Section, TextField } from "../../tabs/products/parts";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";

type Patch<T> = (patch: Partial<T>) => void;

function ToggleRow({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start gap-3 text-sm text-ink-700">
      <Toggle checked={checked} onChange={onChange} label={label} disabled={disabled} className="mt-0.5" />
      <span>
        <span className="font-medium text-ink-800">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{hint}</span>}
      </span>
    </label>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-12 cursor-pointer rounded-lg border border-ink-200 bg-white p-1"
          aria-label={label}
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="font-mono" />
      </div>
    </Field>
  );
}

export function InvoiceSettingsView() {
  const readOnly = useReadOnly();
  const [stored, setStored] = useState<InvoiceSettings | null>(null);
  const [draft, setDraft] = useState<InvoiceSettings | null>(null);
  const [counters, setCounters] = useState<CounterState[]>([]);
  const [kinds, setKinds] = useState<{ id: string; label: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [lang, setLang] = useState<InvoiceLanguage>("en");
  const [section, setSection] = useState("business");

  useEffect(() => {
    void fetchInvoiceSettings()
      .then((r) => {
        setStored(r.settings);
        setDraft(r.settings);
        setCounters(r.counters);
        setKinds(r.kinds ?? []);
        setLang(r.settings.defaultLanguage);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Couldn't load the settings."));
  }, []);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(stored), [draft, stored]);
  useUnsavedChanges(dirty, { save: () => onSave() });

  if (!draft || !stored) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-ink-500">
        <Loader2 className="size-4 animate-spin" /> Loading invoice settings…
      </div>
    );
  }

  const set = (patch: Partial<InvoiceSettings>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setSeller: Patch<InvoiceSeller> = (patch) => set({ seller: { ...draft.seller, ...patch } });
  const setTexts = (patch: Partial<InvoiceTexts>) =>
    set({ texts: { ...draft.texts, [lang]: { ...draft.texts[lang], ...patch } } });
  const missing = missingSellerFields(draft);

  const onSave = async () => {
    setSaving(true);
    try {
      const r = await saveInvoiceSettings(draft);
      setStored(r.settings);
      setDraft(r.settings);
      setCounters(r.counters);
      toast.success("Invoice settings saved. New invoices use them right away.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <EditorTabs
            items={[
              { id: "business", label: "Business" },
              { id: "numbering", label: "Numbers & tax" },
              { id: "texts", label: "Texts & labels" },
              { id: "design", label: "Design" },
              { id: "automation", label: "Automation" },
            ]}
            value={section}
            onChange={setSection}
          />
          <div className="flex gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={() => setDraft(stored)}>
                Discard
              </Button>
            )}
            <Button size="sm" onClick={() => void onSave()} loading={saving} disabled={!dirty || readOnly}>
              Save settings
            </Button>
          </div>
        </div>

        {missing.length > 0 && (
          <Callout tone="warning" title="An invoice without these details isn't valid">
            Fill in: {missing.join(", ")}. Until then, new invoices are still issued, but they miss legally required details.
          </Callout>
        )}

        {section === "business" && <BusinessSection seller={draft.seller} onChange={setSeller} />}
        {section === "numbering" && (
          <NumberingSection draft={draft} set={set} counters={counters} onCounters={setCounters} readOnly={readOnly} />
        )}
        {section === "texts" && (
          <TextsSection draft={draft} lang={lang} setLang={setLang} texts={draft.texts[lang]} setTexts={setTexts} set={set} />
        )}
        {section === "design" && <DesignSection draft={draft} set={set} />}
        {section === "automation" && <AutomationSection draft={draft} set={set} kinds={kinds} />}
      </div>

      <PreviewPane settings={draft} lang={lang} setLang={setLang} />
    </div>
  );
}

// ---- Sections ----------------------------------------------------------------

function BusinessSection({ seller, onChange }: { seller: InvoiceSeller; onChange: Patch<InvoiceSeller> }) {
  return (
    <>
      <Section title="Your business" hint="Printed in the From block and the footer of every invoice, exactly as entered.">
        <Grid cols={2}>
          <TextField label="Legal name *" value={seller.legalName} placeholder="Childbook Studio GmbH" onChange={(v) => onChange({ legalName: v })} />
          <TextField label="Brand name (header)" value={seller.tradingName} placeholder="Defaults to the brand name" onChange={(v) => onChange({ tradingName: v })} />
        </Grid>
        <Grid cols={2}>
          <TextField label="Street and number *" value={seller.street} onChange={(v) => onChange({ street: v })} />
          <TextField label="Address line 2" value={seller.addressLine2} onChange={(v) => onChange({ addressLine2: v })} />
        </Grid>
        <Grid cols={4}>
          <TextField label="Postal code *" value={seller.postalCode} onChange={(v) => onChange({ postalCode: v })} />
          <TextField label="City *" value={seller.city} onChange={(v) => onChange({ city: v })} />
          <TextField label="Region" value={seller.region} onChange={(v) => onChange({ region: v })} />
          <TextField label="Country (ISO, e.g. DE) *" value={seller.country} onChange={(v) => onChange({ country: v.toUpperCase().slice(0, 2) })} />
        </Grid>
      </Section>
      <Section title="Tax ids" hint="At least one is required. The VAT id is required for cross-border EU sales and reverse charge.">
        <Grid cols={2}>
          <TextField label="VAT ID" value={seller.vatId} placeholder="DE123456789" onChange={(v) => onChange({ vatId: v })} />
          <TextField label="Tax number" value={seller.taxNumber} placeholder="143/123/45678" onChange={(v) => onChange({ taxNumber: v })} />
        </Grid>
      </Section>
      <Section title="Contact and company register" hint="Shown in the footer. A GmbH or UG must show its register and managing directors.">
        <Grid cols={3}>
          <TextField label="Email" value={seller.email} onChange={(v) => onChange({ email: v })} />
          <TextField label="Phone" value={seller.phone} onChange={(v) => onChange({ phone: v })} />
          <TextField label="Website" value={seller.website} onChange={(v) => onChange({ website: v })} />
        </Grid>
        <Grid cols={3}>
          <TextField label="Register court" value={seller.registerCourt} placeholder="Amtsgericht München" onChange={(v) => onChange({ registerCourt: v })} />
          <TextField label="Register number" value={seller.registerNumber} placeholder="HRB 123456" onChange={(v) => onChange({ registerNumber: v })} />
          <TextField label="Managing directors" value={seller.managingDirectors} onChange={(v) => onChange({ managingDirectors: v })} />
        </Grid>
      </Section>
    </>
  );
}

function NumberingSection({
  draft,
  set,
  counters,
  onCounters,
  readOnly,
}: {
  draft: InvoiceSettings;
  set: (p: Partial<InvoiceSettings>) => void;
  counters: CounterState[];
  onCounters: (c: CounterState[]) => void;
  readOnly: boolean;
}) {
  const n = draft.numbering;
  const setN = (patch: Partial<InvoiceSettings["numbering"]>) => set({ numbering: { ...n, ...patch } });
  const year = new Date().getFullYear();
  return (
    <>
      <Section
        title="Invoice numbers"
        hint="Every number is used exactly once, in order, with no gaps. Changing the format only affects invoices issued from now on."
      >
        <Grid cols={3}>
          <TextField label="Invoice prefix" value={n.invoicePrefix} onChange={(v) => setN({ invoicePrefix: v })} />
          <TextField label="Credit-note prefix" value={n.creditNotePrefix} onChange={(v) => setN({ creditNotePrefix: v })} />
          <Field label="Running number digits">
            <Input type="number" min={1} max={10} value={String(n.digits)} onChange={(e) => setN({ digits: Number(e.target.value) || 1 })} />
          </Field>
        </Grid>
        <div className="flex flex-col gap-3">
          <ToggleRow checked={n.includeYear} onChange={(v) => setN({ includeYear: v, resetYearly: v ? n.resetYearly : false })} label="Year in the number" />
          <ToggleRow
            checked={n.resetYearly}
            disabled={!n.includeYear}
            onChange={(v) => setN({ resetYearly: v })}
            label="Start again at 1 every year"
            hint="Only with the year in the number, so a number can never repeat."
          />
        </div>
        <p className="text-xs text-ink-500">
          Looks like <span className="font-mono text-ink-800">{formatInvoiceNumber("invoice", n, year, 1)}</span> and{" "}
          <span className="font-mono text-ink-800">{formatInvoiceNumber("creditNote", n, year, 1)}</span>.
        </p>
      </Section>
      <Section title="Where the numbers continue" hint="Moving over from another invoicing tool? Set the next number here. It can only move forward.">
        <div className="space-y-2">
          {counters.map((c) => (
            <CounterRow key={c.series} counter={c} onCounters={onCounters} readOnly={readOnly} />
          ))}
        </div>
      </Section>
      <Section title="VAT" hint="VAT itself is calculated by Stripe Tax at checkout; the invoice shows exactly what Stripe charged.">
        <div className="flex flex-col gap-3">
          <ToggleRow
            checked={draft.tax.smallBusiness}
            onChange={(v) => set({ tax: { ...draft.tax, smallBusiness: v } })}
            label="Small-business exemption (e.g. § 19 UStG)"
            hint="No VAT column, prices shown as final, and the exemption note printed. Only correct when Stripe charges no VAT."
          />
          <ToggleRow
            checked={draft.tax.collectTaxIds}
            onChange={(v) => set({ tax: { ...draft.tax, collectTaxIds: v } })}
            label="Let business buyers enter their VAT ID at checkout"
            hint="Adds “I'm purchasing as a business” to Stripe Checkout. Their company and VAT ID go on the invoice, and Stripe Tax applies the reverse charge where due."
          />
        </div>
        <Field label="Time zone of the issue date" hint="Your business's calendar, e.g. Europe/Berlin.">
          <Input value={draft.timeZone} onChange={(e) => set({ timeZone: e.target.value })} />
        </Field>
      </Section>
    </>
  );
}

function CounterRow({ counter, onCounters, readOnly }: { counter: CounterState; onCounters: (c: CounterState[]) => void; readOnly: boolean }) {
  const [value, setValue] = useState(String(counter.next));
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(String(counter.next)), [counter.next]);
  const label = counter.series.startsWith("invoice") ? "Next invoice" : "Next credit note";
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl bg-ink-50/60 p-3">
      <div className="min-w-40">
        <p className="text-xs font-medium text-ink-700">{label}</p>
        <p className="font-mono text-sm text-ink-900">{counter.preview}</p>
      </div>
      <Field label="Next running number" className="w-44">
        <Input type="number" min={counter.next} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        disabled={readOnly || Number(value) === counter.next}
        onClick={async () => {
          if (!(await adminConfirm({ message: `Continue ${counter.series} at ${value}? This can't be moved back.`, confirmLabel: "Set counter" }))) return;
          setBusy(true);
          try {
            onCounters(await setInvoiceCounter(counter.series, Number(value)));
            toast.success("Numbering updated.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Couldn't change the number.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Set
      </Button>
    </div>
  );
}

function TextsSection({
  draft,
  lang,
  setLang,
  texts,
  setTexts,
  set,
}: {
  draft: InvoiceSettings;
  lang: InvoiceLanguage;
  setLang: (l: InvoiceLanguage) => void;
  texts: InvoiceTexts;
  setTexts: (p: Partial<InvoiceTexts>) => void;
  set: (p: Partial<InvoiceSettings>) => void;
}) {
  const area = (key: keyof Omit<InvoiceTexts, "labels">, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Textarea rows={2} value={texts[key]} onChange={(e) => setTexts({ [key]: e.target.value } as Partial<InvoiceTexts>)} />
    </Field>
  );
  const countryList = Object.entries(draft.countryLanguages)
    .map(([c, l]) => `${c}=${l}`)
    .join(", ");
  return (
    <>
      <Section title="Languages" hint="Each invoice is written in one language, chosen by the buyer's billing country.">
        <Grid cols={2}>
          <Field label="Default language">
            <Select
              value={draft.defaultLanguage}
              options={INVOICE_LANGUAGES.map((l) => ({ value: l, label: INVOICE_LANGUAGE_LABELS[l] }))}
              onChange={(e) => set({ defaultLanguage: e.target.value as InvoiceLanguage })}
            />
          </Field>
          <Field label="Countries with their own language" hint="Country code = language, comma separated. E.g. DE=de, AT=de">
            <Input
              defaultValue={countryList}
              onBlur={(e) => {
                const map: Record<string, InvoiceLanguage> = {};
                for (const pair of e.target.value.split(",")) {
                  const [c, l] = pair.split("=").map((x) => x.trim());
                  if (c && (INVOICE_LANGUAGES as readonly string[]).includes(l)) map[c.toUpperCase()] = l as InvoiceLanguage;
                }
                set({ countryLanguages: map });
              }}
            />
          </Field>
        </Grid>
      </Section>
      <Section
        title="Texts"
        hint="Placeholders: {customerName}, {brand}, {number}, {date}, {method}, {originalNumber}, {reason}."
        action={
          <div className="flex items-center gap-2">
            <EditorTabs
              items={INVOICE_LANGUAGES.map((l) => ({ id: l, label: INVOICE_LANGUAGE_LABELS[l] }))}
              value={lang}
              onChange={(id) => setLang(id as InvoiceLanguage)}
            />
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<RotateCcw className="size-3.5" />}
              onClick={async () => {
                if ((await adminConfirm({ message: `Reset all ${INVOICE_LANGUAGE_LABELS[lang]} texts and labels to the defaults?`, confirmLabel: "Reset" }))) {
                  setTexts(defaultInvoiceTexts(lang));
                }
              }}
            >
              Reset
            </Button>
          </div>
        }
      >
        <Grid cols={2}>
          <TextField label="Invoice title" value={texts.invoiceTitle} onChange={(v) => setTexts({ invoiceTitle: v })} />
          <TextField label="Credit-note title" value={texts.creditNoteTitle} onChange={(v) => setTexts({ creditNoteTitle: v })} />
        </Grid>
        {area("intro", "Intro (invoices)")}
        {area("creditNoteIntro", "Intro (credit notes)")}
        {area("closing", "Closing line", "Set in the italic display face under the totals.")}
        {area("paymentNote", "Payment note")}
        {area("printSupplyNote", "Supply note for print books", "Printed while a book hasn't shipped yet, instead of a supply date.")}
        {area("smallBusinessNote", "Small-business note")}
        {area("reverseChargeNote", "Reverse-charge note")}
        {area("notTaxedNote", "Not-taxed note")}
        {area("footerNote", "Extra footer line", "Optional: bank details, a motto, anything.")}
      </Section>
      <Section title="Labels" hint="Every fixed word on the invoice." collapsible defaultOpen={false} summary={`${INVOICE_LABEL_KEYS.length} labels`}>
        <div className="grid gap-3 sm:grid-cols-2">
          {INVOICE_LABEL_KEYS.map((key) => (
            <Field key={key} label={INVOICE_LABEL_HINTS[key]}>
              <Input
                value={texts.labels[key]}
                onChange={(e) => setTexts({ labels: { ...texts.labels, [key]: e.target.value } })}
              />
            </Field>
          ))}
        </div>
      </Section>
    </>
  );
}

function DesignSection({ draft, set }: { draft: InvoiceSettings; set: (p: Partial<InvoiceSettings>) => void }) {
  const d = draft.design;
  const setD = (patch: Partial<InvoiceSettings["design"]>) => set({ design: { ...d, ...patch } });
  return (
    <>
      <Section title="Look" hint="The logo comes from Marketing → Branding.">
        <Grid cols={2}>
          <ColorField label="Accent color" value={d.accentColor} onChange={(v) => setD({ accentColor: v })} />
          <ColorField label="Text color" value={d.inkColor} onChange={(v) => setD({ inkColor: v })} />
        </Grid>
        <Grid cols={2}>
          <Field label="Headings">
            <Select
              value={d.headingFont}
              options={[
                { value: "serif", label: "Fraunces (editorial serif)" },
                { value: "sans", label: "Inter (clean sans)" },
              ]}
              onChange={(e) => setD({ headingFont: e.target.value === "sans" ? "sans" : "serif" })}
            />
          </Field>
          <Field label="Paper">
            <Select
              value={d.paper}
              options={[
                { value: "A4", label: "A4 (Europe)" },
                { value: "Letter", label: "US Letter" },
              ]}
              onChange={(e) => setD({ paper: e.target.value === "Letter" ? "Letter" : "A4" })}
            />
          </Field>
        </Grid>
        <div className="grid gap-3 sm:grid-cols-2">
          <ToggleRow checked={d.showLogo} onChange={(v) => setD({ showLogo: v })} label="Logo in the header" />
          <ToggleRow checked={d.showPaidStamp} onChange={(v) => setD({ showPaidStamp: v })} label="“Paid” stamp" />
          <ToggleRow checked={d.showDecorations} onChange={(v) => setD({ showDecorations: v })} label="Soft shapes in the corner" />
          <ToggleRow checked={d.stripedRows} onChange={(v) => setD({ stripedRows: v })} label="Striped line items" />
        </div>
      </Section>
      <Callout tone="info">
        Issued invoices keep their numbers, amounts and addresses forever. A design change applies to new invoices, and
        “Re-render PDF” applies it to an issued one that hasn&apos;t been delivered yet. Once a PDF has been downloaded by
        the customer, downloaded by an admin or exported, it is locked and kept exactly as sent.
      </Callout>
    </>
  );
}

function AutomationSection({
  draft,
  set,
  kinds,
}: {
  draft: InvoiceSettings;
  set: (p: Partial<InvoiceSettings>) => void;
  kinds: { id: string; label: string }[];
}) {
  const a = draft.automation;
  const setA = (patch: Partial<InvoiceSettings["automation"]>) => set({ automation: { ...a, ...patch } });
  return (
    <>
      <Section title="Issuing" hint="Invoices are free to issue: no Stripe invoicing fee.">
        <div className="flex flex-col gap-3">
          <ToggleRow
            checked={a.enabled}
            onChange={(v) => setA({ enabled: v })}
            label="Issue our own invoices"
            hint="Off: buyers get no invoice download (only payments that already have one keep it)."
          />
          <ToggleRow
            checked={a.issueAtPayment}
            onChange={(v) => setA({ issueAtPayment: v })}
            label="Issue every invoice at payment"
            hint="Off (default): an invoice is issued the first time the buyer or an admin downloads it. Consumers don't have to receive one unless they ask. Memberships are always invoiced at payment and emailed to the member (Admin → Email → Membership invoice)."
          />
          <ToggleRow
            checked={a.issueAtPaymentForBusiness}
            onChange={(v) => setA({ issueAtPaymentForBusiness: v })}
            label="Always issue at payment for business buyers"
            hint="When the buyer entered a VAT ID. Businesses are owed an invoice (Germany: within 6 months)."
          />
          <ToggleRow
            checked={a.autoCreditNotes}
            onChange={(v) => setA({ autoCreditNotes: v })}
            label="Credit note on every refund"
            hint="Issued automatically for the refunded amount when an invoiced purchase is refunded in Stripe."
          />
        </div>
      </Section>
      <Section
        title="What gets an invoice"
        hint="Everything sold through Stripe Checkout is invoiced by default, including products added in the future. Switch off what shouldn't be."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {kinds.map((k) => (
            <ToggleRow
              key={k.id}
              checked={!a.excludedKinds.includes(k.id)}
              onChange={(on) =>
                setA({
                  excludedKinds: on ? a.excludedKinds.filter((x) => x !== k.id) : [...a.excludedKinds, k.id],
                })
              }
              label={k.label}
            />
          ))}
        </div>
      </Section>
    </>
  );
}

// ---- Preview ------------------------------------------------------------------

function PreviewPane({
  settings,
  lang,
  setLang,
}: {
  settings: InvoiceSettings;
  lang: InvoiceLanguage;
  setLang: (l: InvoiceLanguage) => void;
}) {
  const [type, setType] = useState<"invoice" | "creditNote">("invoice");
  const [paymentId, setPaymentId] = useState("");
  const [appliedPaymentId, setAppliedPaymentId] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify({ settings, type, lang, appliedPaymentId });
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      previewInvoice({ settings, type, language: lang, paymentId: appliedPaymentId || undefined, signal: ctrl.signal })
        .then((blob) => {
          const next = URL.createObjectURL(blob);
          if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
          lastUrl.current = next;
          setUrl(next);
        })
        .catch((err) => {
          if ((err as Error)?.name !== "AbortError") setError(err instanceof Error ? err.message : "Preview failed.");
        })
        .finally(() => setLoading(false));
    }, 600);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // `key` captures every input of the preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => {
    if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
  }, []);

  return (
    <div className="min-w-0 xl:sticky xl:top-4 xl:self-start">
      <div className="rounded-2xl border border-ink-100 bg-ink-50/60 p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Eye className="size-4 text-ink-400" />
          <EditorTabs
            items={[
              { id: "invoice", label: "Invoice" },
              { id: "creditNote", label: "Credit note" },
            ]}
            value={type}
            onChange={(id) => setType(id === "creditNote" ? "creditNote" : "invoice")}
          />
          <EditorTabs
            items={INVOICE_LANGUAGES.map((l) => ({ id: l, label: INVOICE_LANGUAGE_LABELS[l] }))}
            value={lang}
            onChange={(id) => setLang(id as InvoiceLanguage)}
          />
          {loading && <Loader2 className="size-4 animate-spin text-ink-400" />}
        </div>
        <div className="mb-3 flex gap-2">
          <Input
            value={paymentId}
            placeholder="Optional: preview a real payment (payment id)"
            onChange={(e) => setPaymentId(e.target.value.trim())}
            className="text-xs"
          />
          <Button size="sm" variant="secondary" onClick={() => setAppliedPaymentId(paymentId)}>
            {paymentId && paymentId !== appliedPaymentId ? "Show" : appliedPaymentId ? "Shown" : "Sample"}
          </Button>
        </div>
        {error ? (
          <div className="flex items-center gap-2 rounded-xl bg-white p-6 text-sm text-danger-700">
            <AlertTriangle className="size-4" /> {error}
          </div>
        ) : url ? (
          <iframe
            title="Invoice preview"
            src={`${url}#toolbar=0&navpanes=0&view=FitH`}
            className="h-[78vh] w-full rounded-xl bg-white shadow-sm ring-1 ring-ink-100"
          />
        ) : (
          <div className="flex h-[60vh] items-center justify-center rounded-xl bg-white text-sm text-ink-400">
            <Loader2 className="mr-2 size-4 animate-spin" /> Rendering preview…
          </div>
        )}
        <p className="mt-2 text-2xs leading-relaxed text-ink-500">
          Rendered by the same code as real invoices, with your unsaved changes. Nothing is issued and no number is used.
        </p>
      </div>
    </div>
  );
}
