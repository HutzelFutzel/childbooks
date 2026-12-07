"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, EyeOff, GripVertical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "../../../components/Button";
import { Input, Textarea } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { cn } from "../../../lib/cn";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { offerablePublicProducts } from "../../../../core/config/products";
import {
  PRICING_FAQ_PLACEMENT_LABELS,
  PRICING_FAQ_TOKENS,
  defaultPricingFaq,
  renderPricingFaq,
  unknownPricingFaqTokens,
  type PricingFaqPlacement,
  type PricingFaqTemplate,
  type PricingFaqToken,
} from "../../../../core/config/pricingFaq";
import { pricingFaqValues } from "../../../pricing/faq";
import { Section } from "../products/parts";

/**
 * Editor for the pricing pages' FAQ (`seo.pricingFaq`).
 *
 * Entries are templates: `{fromPrice}`, `{countries}` and the other values in
 * the legend are filled from the live catalog when the page renders, so the
 * admin owns the wording and the numbers stay current. The preview renders the
 * list exactly as `/pricing` will, against the catalog this dashboard is
 * reading, and says which entries a missing value would hide.
 */
export function PricingFaqEditor({
  value,
  onChange,
}: {
  value: PricingFaqTemplate[];
  onChange: (next: PricingFaqTemplate[]) => void;
}) {
  const products = useAppConfigStore((s) => s.products.products);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  const plans = useAppConfigStore((s) => s.plans.plans);

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  // Where a clicked value chip goes: the last answer/question field focused.
  const lastField = useRef<{ idx: number; key: "question" | "answer"; el: HTMLInputElement | HTMLTextAreaElement } | null>(null);

  const setItem = (idx: number, patch: Partial<PricingFaqTemplate>) =>
    onChange(value.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  const add = () => onChange([...value, { question: "", answer: "", showOn: "all" }]);
  const remove = (idx: number) => onChange(value.filter((_, i) => i !== idx));
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = [...value];
    const [moved] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, moved);
    onChange(next);
  };
  const idxAt = (x: number, y: number): number | null => {
    const row = document.elementFromPoint(x, y)?.closest("[data-pfaq-idx]");
    const raw = row?.getAttribute("data-pfaq-idx");
    return raw != null ? Number(raw) : null;
  };

  /** Insert `{token}` at the cursor of the last field the admin was in. */
  const insertToken = (token: PricingFaqToken) => {
    const target = lastField.current;
    if (!target || !value[target.idx]) return;
    const { el, idx, key } = target;
    const text = value[idx][key];
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const snippet = `{${token}}`;
    setItem(idx, { [key]: text.slice(0, start) + snippet + text.slice(end) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };

  const values = useMemo(() => {
    const offerable = offerablePublicProducts(products);
    return pricingFaqValues(offerable, settings, settings.baseCurrency, plans);
  }, [products, settings, plans]);
  const rendered = useMemo(() => renderPricingFaq(value, values, "pricing"), [value, values]);
  // Entries meant for /pricing that a missing value currently hides.
  const hidden = useMemo(
    () =>
      value.filter(
        (t) =>
          t.showOn !== "formats" &&
          t.question.trim() &&
          t.answer.trim() &&
          renderPricingFaq([t], values, "pricing").length === 0,
      ),
    [value, values],
  );

  return (
    <Section
      title="Pricing FAQ"
      hint="Shown on /pricing and the per-format price pages, and emitted as their FAQPage structured data. Write values like {fromPrice} instead of numbers: they're filled from the live catalog, in the reader's currency. A sentence whose value isn't available is left out; if that's the question or the first sentence, the whole entry is hidden."
      action={
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RotateCcw className="size-3.5" />}
            onClick={() => {
              if (window.confirm("Replace the pricing FAQ with the default questions?")) onChange(defaultPricingFaq());
            }}
          >
            Reset to defaults
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={add}>
            Add question
          </Button>
        </div>
      }
    >
      {/* Value legend: click to insert at the cursor */}
      <div className="mb-3 rounded-lg bg-ink-50 p-2.5">
        <p className="mb-2 text-xs font-medium text-ink-600">
          Live values — click one to insert it where you were typing:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(PRICING_FAQ_TOKENS) as PricingFaqToken[]).map((token) => (
            <button
              key={token}
              type="button"
              // Keep focus (and the cursor) in the field being edited.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertToken(token)}
              title={`${PRICING_FAQ_TOKENS[token]}\nNow: ${values[token] || "— (not available, sentence hidden)"}`}
              className="rounded-md bg-white px-2 py-1 font-mono text-[11px] text-brand-700 ring-1 ring-inset ring-ink-200 transition hover:ring-brand-300"
            >
              {`{${token}}`}
              <span className="ml-1.5 font-sans text-ink-400">{values[token] ? truncate(values[token]!, 22) : "—"}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {value.map((item, idx) => {
          const unknown = [...new Set([...unknownPricingFaqTokens(item.question), ...unknownPricingFaqTokens(item.answer)])];
          return (
            <div key={idx} data-pfaq-idx={idx} className="relative">
              {overIdx === idx && dragIdx !== null && dragIdx !== idx && (
                <div className="absolute inset-x-1 -top-1.5 z-10 h-0.5 rounded-full bg-brand-500" />
              )}
              <div
                className={cn(
                  "space-y-2 rounded-lg bg-white p-2.5 ring-1 ring-inset ring-ink-100 transition",
                  dragIdx === idx && "opacity-40",
                )}
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDragIdx(idx);
                    }}
                    onPointerMove={(e) => {
                      if (dragIdx === null) return;
                      const over = idxAt(e.clientX, e.clientY);
                      setOverIdx(over !== null && over !== dragIdx ? over : null);
                    }}
                    onPointerUp={(e) => {
                      if (dragIdx !== null) {
                        const to = idxAt(e.clientX, e.clientY);
                        if (to !== null) move(dragIdx, to);
                      }
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onPointerCancel={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    title="Drag to reorder"
                    className="mt-2.5 flex touch-none cursor-grab items-center text-ink-300 transition hover:text-brand-600 active:cursor-grabbing"
                  >
                    <GripVertical className="size-4" />
                  </button>
                  <Input
                    value={item.question}
                    placeholder="Question"
                    onFocus={(e) => (lastField.current = { idx, key: "question", el: e.currentTarget })}
                    onChange={(e) => setItem(idx, { question: e.target.value })}
                  />
                  <div className="w-52 shrink-0">
                    <Select
                      aria-label="Show on"
                      value={item.showOn}
                      options={(Object.keys(PRICING_FAQ_PLACEMENT_LABELS) as PricingFaqPlacement[]).map((p) => ({
                        value: p,
                        label: PRICING_FAQ_PLACEMENT_LABELS[p],
                      }))}
                      onChange={(e) => setItem(idx, { showOn: e.target.value as PricingFaqPlacement })}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Remove question"
                    leftIcon={<Trash2 className="size-3.5" />}
                    onClick={() => remove(idx)}
                  />
                </div>
                <Textarea
                  rows={3}
                  value={item.answer}
                  placeholder="Answer — e.g. “Printing starts at {fromPrice} per copy.”"
                  onFocus={(e) => (lastField.current = { idx, key: "answer", el: e.currentTarget })}
                  onChange={(e) => setItem(idx, { answer: e.target.value })}
                />
                {unknown.length > 0 && (
                  <p className="flex items-center gap-1.5 text-xs text-danger-700">
                    <AlertTriangle className="size-3.5" />
                    Unknown value{unknown.length > 1 ? "s" : ""} {unknown.map((t) => `{${t}}`).join(", ")} — it will
                    show as typed. Pick from the list above.
                  </p>
                )}
              </div>
            </div>
          );
        })}
        {value.length === 0 && (
          <p className="text-xs text-ink-400">No pricing questions. The pricing pages will show no FAQ.</p>
        )}
      </div>

      {/* Preview, exactly as /pricing will render it today */}
      <div className="mt-4 border-t border-ink-100 pt-3">
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="text-xs font-semibold text-brand-700 hover:underline"
        >
          {showPreview ? "Hide preview" : `Preview on /pricing (${rendered.length} shown${hidden.length ? `, ${hidden.length} hidden` : ""})`}
        </button>
        {showPreview && (
          <div className="mt-3 space-y-3">
            {hidden.length > 0 && (
              <p className="flex items-start gap-1.5 rounded-md bg-accent-50 p-2 text-xs text-accent-800">
                <EyeOff className="mt-0.5 size-3.5 shrink-0" />
                Hidden right now because a value they need isn't available:{" "}
                {hidden.map((h) => `“${h.question}”`).join(", ")}
              </p>
            )}
            {rendered.map((r) => (
              <div key={r.question} className="rounded-lg bg-ink-50/60 p-3">
                <p className="text-sm font-semibold text-ink-900">{r.question}</p>
                <p className="mt-1 text-sm leading-relaxed text-ink-600">{r.answer}</p>
              </div>
            ))}
            <p className="text-[11px] text-ink-400">
              Priced in {settings.baseCurrency}; visitors see their own currency. Entries set to “Format price pages
              only” aren’t in this preview.
            </p>
          </div>
        )}
      </div>
    </Section>
  );
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
