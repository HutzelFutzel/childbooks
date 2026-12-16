"use client";

/**
 * Admin → Layouts → New book defaults.
 *
 * The format and page layout a new book starts with, which is exactly what the
 * chat's book-setup card suggests before the reader finalizes the book ("Looks
 * good"). Stored in `appConfig/layouts` (`newBook`), applied when a book is
 * created (`newBookSetup`), so books already started keep theirs.
 */
import { useMemo } from "react";
import {
  layoutAvailability,
  newBookSetup,
  resolveLayoutById,
  resolvedLayouts,
} from "../../../core/book/layoutCatalog";
import { COMPOSITION_MODE_LABELS, NEW_BOOK_LAYOUT_ID, type CompositionMode } from "../../../core/book/layouts";
import type { LayoutsConfig, NewBookDefaults } from "../../../core/config/layouts";
import { offerablePublicProducts } from "../../../core/config/products";
import { BOOK_PRODUCTS } from "../../../core/fulfillment";
import { NEW_BOOK_PRODUCT_SKU } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { Field } from "../../components/Input";
import { Select } from "../../components/Select";
import { Section } from "./products/parts";

const SHIPPED = "";

export function NewBookDefaultsSection({
  draft,
  onChange,
}: {
  draft: LayoutsConfig;
  onChange: (next: NewBookDefaults | undefined) => void;
}) {
  const publicProducts = useAppConfigStore((s) => s.products.products);
  const catalogLoaded = publicProducts.length > 0;
  const onSale = useMemo(
    () => new Set(offerablePublicProducts(publicProducts).map((p) => p.sku)),
    [publicProducts],
  );

  const wanted = draft.newBook ?? {};
  const applied = useMemo(() => newBookSetup(draft, BOOK_PRODUCTS, NEW_BOOK_PRODUCT_SKU), [draft]);
  const product = BOOK_PRODUCTS.find((p) => p.sku === applied.productSku) ?? BOOK_PRODUCTS[0];
  const layouts = useMemo(() => resolvedLayouts(draft, applied.bookSize), [draft, applied.bookSize]);
  const layout = resolveLayoutById(applied.layoutId, draft, applied.bookSize);
  const shippedProduct = BOOK_PRODUCTS.find((p) => p.sku === NEW_BOOK_PRODUCT_SKU);
  const shippedLayout = resolveLayoutById(NEW_BOOK_LAYOUT_ID, draft, applied.bookSize);

  const set = (patch: Partial<NewBookDefaults>) => {
    const next: NewBookDefaults = { ...wanted, ...patch };
    // A mode belongs to a layout; changing the layout drops it.
    if ("layoutId" in patch && patch.layoutId !== wanted.layoutId) delete next.compositionMode;
    for (const key of Object.keys(next) as (keyof NewBookDefaults)[]) {
      if (!next[key]) delete next[key];
    }
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };

  const warnings: string[] = [];
  if (wanted.productSku && wanted.productSku !== applied.productSku) {
    warnings.push("The chosen format is no longer in the print catalog, so new books start with the shipped format.");
  }
  if (catalogLoaded && !onSale.has(applied.productSku)) {
    warnings.push(
      "This format is not on sale (Products tab). Readers are asked to pick another size before they can go on.",
    );
  }
  if (wanted.layoutId && wanted.layoutId !== applied.layoutId) {
    const reason = layoutAvailability(resolveLayoutById(wanted.layoutId, draft, applied.bookSize), {
      product,
      config: draft,
    });
    warnings.push(
      `The chosen layout can't be used at this format${reason.ok ? "" : ` (${reason.reason})`}, so new books start with “${shippedLayout.label}”.`,
    );
  }
  if (wanted.compositionMode && !applied.compositionMode && wanted.layoutId === applied.layoutId) {
    warnings.push("The chosen art placement isn't allowed for this layout, so its own default is used.");
  }

  const modeOptions = layout.supportedModes.map((mode: CompositionMode) => ({
    value: mode,
    label: COMPOSITION_MODE_LABELS[mode],
  }));

  return (
    <Section
      title="New book defaults"
      hint="What a new book starts with, and so what the chat suggests in the book setup before the reader finalizes it. Books already started keep theirs."
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Book format" hint="Sets the page shape every picture is drawn at, and the binding.">
          <Select
            value={wanted.productSku ?? SHIPPED}
            onChange={(e) => set({ productSku: e.target.value || undefined })}
            options={[
              { value: SHIPPED, label: `Shipped default (${shippedProduct?.label ?? NEW_BOOK_PRODUCT_SKU})` },
              ...BOOK_PRODUCTS.map((p) => ({
                value: p.sku,
                label: catalogLoaded && !onSale.has(p.sku) ? `${p.label} (not on sale)` : p.label,
              })),
              ...(wanted.productSku && !BOOK_PRODUCTS.some((p) => p.sku === wanted.productSku)
                ? [{ value: wanted.productSku, label: `${wanted.productSku} (retired)`, disabled: true }]
                : []),
            ]}
          />
        </Field>
        <Field label="Page layout" hint="Only layouts offered at that format can be chosen.">
          <Select
            value={wanted.layoutId ?? SHIPPED}
            onChange={(e) => set({ layoutId: e.target.value || undefined })}
            options={[
              { value: SHIPPED, label: `Shipped default (${shippedLayout.label})` },
              ...layouts.map((l) => {
                const check = layoutAvailability(l, { product, config: draft });
                return {
                  value: l.id,
                  label: check.ok ? l.label : `${l.label} (${check.reason})`,
                  disabled: !check.ok && l.id !== wanted.layoutId,
                };
              }),
            ]}
          />
        </Field>
        <Field label="Art placement" hint="Unset uses the layout's own default.">
          <Select
            value={applied.compositionMode ?? SHIPPED}
            onChange={(e) => set({ compositionMode: (e.target.value || undefined) as CompositionMode | undefined })}
            options={[
              { value: SHIPPED, label: `Layout's default (${COMPOSITION_MODE_LABELS[layout.defaultMode]})` },
              ...modeOptions,
            ]}
          />
        </Field>
      </div>
      <p className="mt-2 max-w-2xl text-2xs leading-relaxed text-ink-500">
        New books start as <span className="font-medium text-ink-700">{product.label}</span> with the{" "}
        <span className="font-medium text-ink-700">{layout.label}</span> layout (
        {COMPOSITION_MODE_LABELS[applied.compositionMode ?? layout.defaultMode].toLowerCase()}).
      </p>
      {warnings.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-2xl bg-accent-50 px-3 py-2 text-2xs leading-relaxed text-accent-800 ring-1 ring-accent-200">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </Section>
  );
}
