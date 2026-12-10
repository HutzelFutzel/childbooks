"use client";

/**
 * Admin editor for **coupons** (`adminSettings/coupons`; only the master switch
 * is published).
 *
 * A coupon is one mechanic, one issuance channel, and a pile of restrictions.
 * The page follows the shared marketing-editor shape (see
 * `marketing/editorKit.tsx`): the master switch said in words at the top, the
 * coupon list on the left, and the selected coupon on the right. Its Settings
 * pane reads top to bottom as Discount → How customers get it → Customer sees →
 * Limits, with the rarer restrictions folded under "More options" (the fold
 * counts the ones in use). Codes or Holders sit in a second pane for the
 * issuance channel that actually needs a list, because they act on a SAVED
 * coupon rather than edit it.
 *
 * Four deliberate choices:
 *
 *   1. **Issuance changes the form.** A shared code needs a code field; a
 *      generated batch needs a mint button; an auto-grant needs an audience and
 *      has no code at all. Only the fields for the chosen channel are shown,
 *      because showing all of them at once is how an operator ends up with a
 *      "shared code" coupon whose audience they carefully filled in and which
 *      ignores it.
 *   2. **Codes are never listed in full.** The generated strings are shown ONCE,
 *      when they're minted, because that's the only moment they're needed. After
 *      that the list is masked — an operator has no routine reason to read an
 *      unredeemed code back out, and a screen showing ten thousand live codes is
 *      one screenshot from being a leak.
 *   3. **Saving is refused by the server, not silently corrected.** The schema's
 *      refusals (an active public code with no cap, a no-code coupon with no
 *      audience) are written for the person about to publish, so they're
 *      surfaced verbatim rather than replaced with "invalid". The caps the
 *      server requires of an active coupon (a usage cap and a budget) are in the
 *      always-visible Limits section for that reason.
 *   4. **The customer-facing sentence is generated.** The headline is an
 *      optional override; the default comes from the mechanic, so the promise
 *      can't drift from what actually comes off the price.
 *
 * Live results (redemptions, discount given, why codes are bouncing) are a
 * metrics view rather than a setting, so they live in Analysis → Coupons.
 */
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Copy, KeyRound, Plus, ShieldOff, TicketPercent, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { Field, Input, Textarea, fieldMessageId } from "../../components/Input";
import { Select } from "../../components/Select";
import { cn } from "../../lib/cn";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAdminTab } from "../adminTabStore";
import { AdminSaveBar } from "../AdminPageHeader";
import {
  COUPON_ISSUANCE_DESCRIPTIONS,
  COUPON_ISSUANCE_KINDS,
  COUPON_ISSUANCE_LABELS,
  COUPON_ITEM_TYPES,
  COUPON_MECHANIC_KINDS,
  COUPON_MECHANIC_LABELS,
  COUPON_STATUS_LABELS,
  MAX_COUPONS,
  couponSummary,
  createCoupon,
  createMechanic,
  createRestrictions,
  describeRestrictions,
  formatCouponCode,
  issuanceUsesCodes,
  normalizeCouponCode,
  normalizeCouponsConfig,
  type Coupon,
  type CouponCodeRow,
  type CouponGrantRow,
  type CouponIssuanceKind,
  type CouponMechanicKind,
  type CouponStatus,
  type CouponsConfig,
} from "../../../core/config/coupons";
import { DISCOUNT_ITEM_LABELS } from "../../../core/config/discountImpact";
import { couponPolicyIssues, type PolicyIssue } from "../../../core/config/discountPolicy";
import { EditorTabs, Grid, OverflowItem, OverflowMenu, TabIntro, num } from "./products/parts";
import { Chips, DateField, SwitchField } from "./campaigns/parts";
import {
  EmptyPanel,
  FormSection,
  FormStack,
  ListDetail,
  MoreOptions,
  Notice,
  ProgramBar,
  RecordHeader,
  RecordList,
  StatusBadge,
} from "./marketing/editorKit";
import { useReadOnly } from "../../components/ReadOnlyContext";
import { useUnsavedChanges } from "../unsavedChanges";
import { adminConfirm } from "../ConfirmDialog";

const STATUS_OPTIONS = (["draft", "active", "paused", "ended"] as CouponStatus[]).map((value) => ({
  value,
  label: COUPON_STATUS_LABELS[value],
}));

const MECHANIC_OPTIONS = COUPON_MECHANIC_KINDS.map((value) => ({
  value,
  label: COUPON_MECHANIC_LABELS[value],
}));

const ITEM_OPTIONS = COUPON_ITEM_TYPES.map((value) => ({
  value,
  label: DISCOUNT_ITEM_LABELS[value],
}));

const SUBSCRIBER_OPTIONS = [
  { value: "any", label: "Anyone" },
  { value: "subscribers", label: "Members only" },
  { value: "nonSubscribers", label: "Non-members only" },
];

const REFUND_OPTIONS = [
  { value: "restoreOnFullRefund", label: "Give the use back on a full refund" },
  { value: "restoreAlways", label: "Give the use back on any refund" },
  { value: "consume", label: "Keep it spent" },
];

function couponListLine(coupon: Coupon): string {
  const offer =
    coupon.mechanic.kind === "printAtCost"
      ? "Print at cost"
      : `${coupon.mechanic.percentOff}% off`;
  if (coupon.issuance === "sharedCode") {
    return coupon.sharedCode ? `${formatCouponCode(coupon.sharedCode)} · ${offer}` : offer;
  }
  const kind =
    coupon.issuance === "autoGrant"
      ? "Auto"
      : coupon.issuance === "adminGrant"
        ? "Granted"
        : "Single-use";
  return `${kind} · ${offer}`;
}

/**
 * Settings, plus the list pane for the issuance channel that has one. A shared
 * code is just a field, so a shared-code coupon has a single pane (and no tabs).
 */
function editorTabsFor(coupon: Coupon): { id: string; label: string }[] {
  const tabs = [{ id: "settings", label: "Settings" }];
  if (coupon.issuance === "generatedCodes") tabs.push({ id: "codes", label: "Codes" });
  else if (!issuanceUsesCodes(coupon.issuance)) tabs.push({ id: "grants", label: "Holders" });
  return tabs;
}

export function CouponsTab() {
  const readOnly = useReadOnly();
  const load = useAppConfigStore((s) => s.loadCouponsConfig);
  const save = useAppConfigStore((s) => s.saveCouponsConfig);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const openConfigTab = useAdminTab((s) => s.openConfigTab);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);
  const openMarketingTab = useAdminTab((s) => s.openMarketingTab);

  const [draft, setDraft] = useState<CouponsConfig | null>(null);
  const [saved, setSaved] = useState<CouponsConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const [saving, setSaving] = useState(false);
  const [pane, setPane] = useState("settings");

  useEffect(() => {
    let live = true;
    void load()
      .then((cfg) => {
        if (!live) return;
        setDraft(cfg);
        setSaved(cfg);
        setSelectedId((id) => id ?? cfg.coupons[0]?.id ?? null);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Could not load coupons."));
    return () => {
      live = false;
    };
  }, [load]);

  useEffect(() => {
    setPane("settings");
  }, [selectedId]);

  const selected = draft?.coupons.find((c) => c.id === selectedId) ?? null;
  // The same findings the server enforces on save, shown live while typing.
  const policyIssues = useMemo(
    () => (draft ? couponPolicyIssues(draft, settings) : []),
    [draft, settings],
  );
  const tabs = selected ? editorTabsFor(selected) : [];
  const currentPane = tabs.some((t) => t.id === pane) ? pane : "settings";

  if (!draft) return <p className="text-sm text-ink-400">Loading coupons…</p>;

  const setConfig = (patch: Partial<CouponsConfig>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  const setCoupon = (id: string, patch: Partial<Coupon>) => {
    setDraft((d) =>
      d ? { ...d, coupons: d.coupons.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : d,
    );
    setDirty(true);
  };

  const addCoupon = () => {
    const coupon = createCoupon({ name: `Coupon ${draft.coupons.length + 1}` });
    setConfig({ coupons: [...draft.coupons, coupon] });
    setSelectedId(coupon.id);
    setPane("settings");
  };

  const duplicateCoupon = (source: Coupon) => {
    // A fresh id, and the shared code is deliberately NOT copied: two coupons
    // can't answer to one code, and silently clearing it here beats a save that
    // fails on a collision the operator didn't create.
    const { id: _id, createdAt: _createdAt, ...rest } = source;
    const copy = createCoupon({
      ...rest,
      name: `${source.name} (copy)`,
      status: "draft",
      sharedCode: "",
    });
    setConfig({ coupons: [...draft.coupons, copy] });
    setSelectedId(copy.id);
    setPane("settings");
    toast.success("Copied as a new draft. Give it its own code.");
  };

  const removeCoupon = async (coupon: Coupon) => {
    if (
      !(await adminConfirm({ message: coupon.status === "draft"
          ? `Delete "${coupon.name}"?`
          : `Delete "${coupon.name}"? Its codes stop working immediately and anyone holding one gets ` +
              `"that code isn't valid". Redemptions already settled are unaffected. Pausing it instead ` +
              `keeps the record and the report.`, confirmLabel: "Delete", danger: true }))
    ) {
      return;
    }
    const remaining = draft.coupons.filter((c) => c.id !== coupon.id);
    setConfig({ coupons: remaining });
    setSelectedId(remaining[0]?.id ?? null);
  };

  const onSave = async () => {
    setSaving(true);
    try {
      // Normalized once, here: the editor lets a draft be temporarily incoherent
      // while it's being typed, and this is the moment that has to stop.
      const next = await save(normalizeCouponsConfig(draft));
      setDraft(next);
      setSaved(next);
      setDirty(false);
      toast.success("Coupons saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onDiscard = () => {
    if (!saved) return;
    setDraft(saved);
    setDirty(false);
    setSelectedId((id) =>
      id && saved.coupons.some((c) => c.id === id) ? id : (saved.coupons[0]?.id ?? null),
    );
  };

  const engineOffWithActives = !draft.enabled && draft.coupons.some((c) => c.status === "active");
  const atLimit = draft.coupons.length >= MAX_COUPONS;
  const flaggedIds = new Set(policyIssues.map((i) => i.subjectId));

  const newButton = !readOnly && (
    <Button
      type="button"
      size="sm"
      leftIcon={<Plus className="size-4" />}
      disabled={atLimit}
      onClick={addCoupon}
    >
      New coupon
    </Button>
  );

  return (
    <div className="space-y-4">
      <ProgramBar
        name="Coupons"
        enabled={draft.enabled}
        onChange={(v) => setConfig({ enabled: v })}
        onText="Codes are accepted at checkout and automatic coupons apply themselves."
        offText="No code is accepted and nothing is granted automatically, whatever each coupon's status."
        actions={draft.coupons.length > 0 ? newButton : undefined}
      />
      <TabIntro
        links={[
          { label: "Discount planner", onClick: () => openConfigTab("discounts") },
          { label: "QR codes", onClick: () => openMarketingTab("qrCodes") },
          { label: "Analysis → Coupons", onClick: () => openAnalysis("coupons") },
        ]}
      />

      {engineOffWithActives && (
        <Notice tone="warning">
          Coupons are <span className="font-semibold">off</span>, so the active coupons below
          aren&apos;t running. No code validates and nothing auto-grants until it&apos;s switched on.
        </Notice>
      )}

      {draft.coupons.length === 0 ? (
        <EmptyPanel
          icon={TicketPercent}
          title="No coupons yet"
          description="A coupon is a discount customers get by typing a code, or that is granted to them. New coupons start as drafts, so nothing validates until you publish one."
          action={newButton}
        />
      ) : (
        <ListDetail
          list={
            <RecordList
              label="Coupons"
              items={draft.coupons.map((c) => ({
                id: c.id,
                title: c.name,
                subtitle: couponListLine(c),
                status: <StatusBadge status={c.status} label={COUPON_STATUS_LABELS[c.status]} />,
                flag: flaggedIds.has(c.id) ? (
                  <StatusBadge tone="warning" label="Above ceiling" />
                ) : undefined,
                searchText: [
                  c.sharedCode,
                  couponListLine(c),
                  COUPON_ISSUANCE_LABELS[c.issuance],
                  COUPON_STATUS_LABELS[c.status],
                ].join(" "),
              }))}
              selectedId={selectedId}
              onSelect={setSelectedId}
              footer={atLimit ? `${draft.coupons.length} of ${MAX_COUPONS} — the most there can be.` : undefined}
            />
          }
        >
          {selected ? (
            <div className="space-y-6">
              <RecordHeader
                title={selected.name}
                status={
                  <StatusBadge status={selected.status} label={COUPON_STATUS_LABELS[selected.status]} />
                }
                summary={couponListLine(selected)}
                actions={
                  !readOnly && (
                    <>
                      <OverflowMenu>
                        {(close) => (
                          <OverflowItem
                            label="Duplicate"
                            onSelect={() => {
                              close();
                              duplicateCoupon(selected);
                            }}
                          />
                        )}
                      </OverflowMenu>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={<Trash2 className="size-4" />}
                        onClick={() => void removeCoupon(selected)}
                      >
                        Delete
                      </Button>
                    </>
                  )
                }
              />

              {tabs.length > 1 && <EditorTabs items={tabs} value={currentPane} onChange={setPane} />}

              {currentPane === "settings" && (
                <CouponSettings
                  coupon={selected}
                  currency={settings.baseCurrency}
                  maxDiscountPct={settings.maxDiscountPct}
                  issues={policyIssues.filter((i) => i.subjectId === selected.id)}
                  planPerks={plans
                    .filter((p) => p.status === "active" && p.entitlements.printDiscountPct > 0)
                    .map((p) => ({ name: p.name, pct: p.entitlements.printDiscountPct }))}
                  planIds={plans.map((p) => p.id)}
                  onChange={(patch) => setCoupon(selected.id, patch)}
                />
              )}
              {currentPane === "codes" && <CodesPanel coupon={selected} saved={!dirty} />}
              {currentPane === "grants" && <GrantsPanel coupon={selected} saved={!dirty} />}
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-ink-400">Pick a coupon to edit.</p>
          )}
        </ListDetail>
      )}

      <AdminSaveBar
        dirty={dirty}
        saving={saving}
        saveLabel="Save coupons"
        onSave={() => void onSave()}
        onDiscard={onDiscard}
      />
    </div>
  );
}

// ---- Small local fields -----------------------------------------------------

/** A number input inside a `Field`, with an optional unit and an (i) tip. */
function NumField({
  label,
  value,
  onChange,
  step = "1",
  suffix,
  hint,
  tip,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: string;
  suffix?: string;
  hint?: string;
  tip?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} tip={tip} htmlFor={id}>
      <div className="relative">
        <Input
          id={id}
          type="number"
          min={0}
          step={step}
          value={String(value)}
          aria-describedby={hint ? fieldMessageId(id) : undefined}
          onChange={(e) => onChange(num(e.target.value))}
          className={cn(suffix && "pr-12")}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-400">
            {suffix}
          </span>
        )}
      </div>
    </Field>
  );
}

/** A plain sub-heading for a group of fields inside "More options". */
function SubGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <h4 className="text-sm font-semibold text-ink-800">{title}</h4>
      {children}
    </div>
  );
}

/** Issuance as option cards: the choice that shapes the rest of the form. */
function IssuancePicker({
  value,
  onChange,
}: {
  value: CouponIssuanceKind;
  onChange: (kind: CouponIssuanceKind) => void;
}) {
  const readOnly = useReadOnly();
  const name = useId();
  return (
    <div role="radiogroup" aria-label="How customers get it" className="grid gap-2 sm:grid-cols-2">
      {COUPON_ISSUANCE_KINDS.map((kind) => {
        const checked = kind === value;
        return (
          <label
            key={kind}
            className={cn(
              "flex items-start gap-3 rounded-2xl border px-3.5 py-3 transition-colors",
              readOnly ? "cursor-default" : "cursor-pointer",
              checked
                ? "border-brand-300 bg-brand-50/60 ring-1 ring-inset ring-brand-200"
                : "border-ink-100 bg-white hover:border-ink-200",
              readOnly && !checked && "opacity-60",
            )}
          >
            <input
              type="radio"
              name={name}
              value={kind}
              checked={checked}
              disabled={readOnly}
              onChange={() => onChange(kind)}
              className="mt-0.5 size-4 shrink-0 accent-brand-600 pointer-coarse:size-5"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink-900">{COUPON_ISSUANCE_LABELS[kind]}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">
                {COUPON_ISSUANCE_DESCRIPTIONS[kind]}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/**
 * What the coupon adds up to for each member plan on a printed book. Discounts add
 * up on the same sticker price, so the numbers here are simple sums; the books are
 * never taken below free.
 */
function PerkStackNote({
  percentOff,
  capped,
  planPerks,
}: {
  percentOff: number;
  capped: boolean;
  planPerks: { name: string; pct: number }[];
}) {
  return (
    <Notice title="Stacked with a member plan's print discount">
      <ul className="space-y-0.5">
        {planPerks.map((p) => {
          const total = Math.min(100, p.pct + percentOff);
          return (
            <li key={p.name}>
              {p.name}: {p.pct}% + {percentOff}% = <span className="font-semibold">{total}% off the books</span>
              {p.pct + percentOff > 100 ? " (the books can't go below free)" : ""}
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-ink-500">
        Non-members get {percentOff}%.{capped ? " The coupon's own cap still limits what it takes off." : ""}
      </p>
    </Notice>
  );
}

/** How many of the folded "More options" settings differ from a new coupon's defaults. */
function moreOptionsActiveCount(coupon: Coupon): number {
  const r = coupon.restrictions;
  const d = createRestrictions();
  const isAtCost = coupon.mechanic.kind === "printAtCost";
  return [
    // A print-at-cost coupon is pinned to printed books by its mechanic, not by a choice here.
    !isAtCost && r.itemTypes.length > 0,
    r.minSubtotal !== d.minSubtotal,
    r.countries.length > 0,
    r.currencies.length > 0,
    r.productIds.length > 0,
    // Shown in Limits (not folded) for generated codes.
    coupon.issuance !== "generatedCodes" && r.maxPerCode !== d.maxPerCode,
    r.subscriberScope !== d.subscriberScope,
    r.planIds.length > 0,
    r.minAccountAgeDays !== d.minAccountAgeDays,
    r.maxAccountAgeDays !== d.maxAccountAgeDays,
    r.firstPurchaseOnly !== d.firstPurchaseOnly,
    r.requireVerified !== d.requireVerified,
    r.allowGuests !== d.allowGuests,
    !isAtCost && r.stackable !== d.stackable,
    r.priority !== d.priority,
    r.refundPolicy !== d.refundPolicy,
    coupon.notes.trim().length > 0,
  ].filter(Boolean).length;
}

// ---- Settings ---------------------------------------------------------------

function CouponSettings({
  coupon,
  currency,
  maxDiscountPct,
  issues,
  planPerks,
  planIds,
  onChange,
}: {
  coupon: Coupon;
  currency: string;
  maxDiscountPct: number;
  /** What the discount policy says about this coupon (the same findings the server enforces on save). */
  issues: PolicyIssue[];
  /** Active plans with a print discount: what this coupon adds up to for their members. */
  planPerks: { name: string; pct: number }[];
  planIds: string[];
  onChange: (patch: Partial<Coupon>) => void;
}) {
  const notes = useMemo(() => describeRestrictions(coupon.restrictions), [coupon.restrictions]);
  const r = coupon.restrictions;
  const setRestrictions = (patch: Partial<Coupon["restrictions"]>) =>
    onChange({ restrictions: { ...r, ...patch } });
  const isAtCost = coupon.mechanic.kind === "printAtCost";
  const percentOff = coupon.mechanic.kind === "percentOff" ? coupon.mechanic.percentOff : 0;
  // Checkout never clamps a coupon: what is saved is what is applied. So the
  // ceiling is enforced here, at creation, and the admin is told exactly why.
  const aboveCeiling = !isAtCost && percentOff > maxDiscountPct;
  const appliesToPrint = r.itemTypes.length === 0 || r.itemTypes.includes("print");
  const isGenerated = coupon.issuance === "generatedCodes";

  const onChangeMechanicKind = (kind: CouponMechanicKind) => {
    if (kind === coupon.mechanic.kind) return;
    if (kind === "printAtCost") {
      onChange({
        mechanic: createMechanic("printAtCost"),
        restrictions: {
          ...coupon.restrictions,
          itemTypes: ["print"],
          stackable: false,
        },
      });
    } else {
      onChange({ mechanic: createMechanic(kind) });
    }
  };

  const usesPerCode = (
    <NumField
      label="Uses per code"
      value={r.maxPerCode}
      hint="0 = unlimited. 1 = single-use."
      onChange={(maxPerCode) => setRestrictions({ maxPerCode: Math.max(0, Math.round(maxPerCode)) })}
    />
  );

  return (
    <FormStack>
      <div className="space-y-4">
        <Grid cols={2}>
          <Field label="Name" hint="Only admins see this.">
            <Input value={coupon.name} maxLength={120} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
          <Field
            label="Status"
            tip="Draft never validates. Paused refuses new redemptions but keeps existing grants readable. Ended stops it for good."
          >
            <Select
              value={coupon.status}
              options={STATUS_OPTIONS}
              onChange={(e) => onChange({ status: e.target.value as CouponStatus })}
            />
          </Field>
        </Grid>
      </div>

      <FormSection title="Discount">
        <Field
          label="Discount type"
          tip={
            isAtCost
              ? "Removes all retail and shipping markup on printed books so the customer pays the live Lulu cost + Stripe processing fee + tax."
              : "Takes a percentage off the books, exactly as saved. It adds to any plan discount (50% + 20% = 70% off the price)."
          }
        >
          <Select
            value={coupon.mechanic.kind}
            options={MECHANIC_OPTIONS}
            onChange={(e) => onChangeMechanicKind(e.target.value as CouponMechanicKind)}
          />
        </Field>

        {coupon.mechanic.kind === "percentOff" ? (
          <Grid cols={2}>
            <NumField
              label="Percentage off"
              value={percentOff}
              suffix="%"
              tip="Checkout applies exactly what is saved here: nothing is clamped later. The catalog maximum is checked when you save, so a coupon above it needs “Allow above the catalog ceiling” to go live. To remove all markup without a percentage, choose “Print at cost” above."
              onChange={(v) =>
                onChange({
                  mechanic: {
                    kind: "percentOff",
                    maxDiscountAmount:
                      coupon.mechanic.kind === "percentOff" ? coupon.mechanic.maxDiscountAmount : 0,
                    percentOff: Math.max(0, Math.min(100, Math.round(v || 0))),
                  },
                })
              }
            />
            <NumField
              label="Most it can take off"
              value={coupon.mechanic.maxDiscountAmount}
              suffix={currency}
              hint="0 = no cap."
              tip="A cap on the amount is what makes a public percentage safe to print without knowing what people will buy."
              onChange={(v) =>
                onChange({
                  mechanic: {
                    kind: "percentOff",
                    percentOff,
                    maxDiscountAmount: Math.max(0, v),
                  },
                })
              }
            />
          </Grid>
        ) : (
          <Notice>
            <span className="font-semibold">Print at cost</span> prices the order at the live Lulu
            production + shipping cost plus the Stripe payment processing fee (and any applicable tax
            collected at checkout), removing all retail and shipping markup. Applies to printed books
            only and cannot combine with another offer.
          </Notice>
        )}
        {aboveCeiling && !isAtCost && (
          <SwitchField
            checked={r.ignoreCatalogCeiling}
            onChange={(ignoreCatalogCeiling) => setRestrictions({ ignoreCatalogCeiling })}
            label="Allow above the catalog ceiling"
            hint={`The catalog ceiling is ${maxDiscountPct}%. Off, this coupon can't go live above it. Turn it on only if ${percentOff}% is deliberate: an internal order, a give-away, a make-good.`}
          />
        )}
        {/* Empty counts: no selection means "everything", which includes
            memberships — the case an earlier version of this note missed. */}
        {!isAtCost && (r.itemTypes.length === 0 || r.itemTypes.includes("plan")) && (
          <Notice>
            On a membership this comes off the <span className="font-semibold">first invoice only</span>{" "}
            — {percentOff}% off the first month, not {percentOff}% off membership. Renewals bill full
            price.
          </Notice>
        )}
        {!isAtCost && percentOff > 0 && appliesToPrint && planPerks.length > 0 && (
          <PerkStackNote
            percentOff={percentOff}
            capped={coupon.mechanic.kind === "percentOff" && coupon.mechanic.maxDiscountAmount > 0}
            planPerks={planPerks}
          />
        )}
        {issues.map((issue) => (
          <Notice key={issue.code} tone={issue.severity === "error" ? "danger" : "warning"}>
            {issue.message}
          </Notice>
        ))}
      </FormSection>

      <FormSection title="How customers get it">
        <IssuancePicker value={coupon.issuance} onChange={(issuance) => onChange({ issuance })} />

        {coupon.issuance === "sharedCode" && (
          <Field
            label="The code"
            hint="Case and punctuation are ignored."
            tip="Upper-cased and stripped of punctuation, so WELCOME20, welcome-20 and 'welcome 20' are all the same code."
          >
            <Input
              value={coupon.sharedCode}
              maxLength={32}
              placeholder="WELCOME20"
              onChange={(e) => onChange({ sharedCode: normalizeCouponCode(e.target.value) })}
            />
          </Field>
        )}

        {isGenerated && (
          <Notice>Save the coupon, then mint the codes on the Codes tab.</Notice>
        )}

        {!issuanceUsesCodes(coupon.issuance) && (
          <div className="space-y-4">
            <Field
              label="Arrived via"
              hint="Comma-separated, e.g. qr:berlin-window, qr, utm:newsletter. Empty = any arrival."
              tip="Arrival tokens: a QR id as qr:berlin-window, a whole channel as just qr, or a campaign link as utm:newsletter. Empty means any arrival — which for an automatic coupon means everyone."
            >
              <Input
                value={coupon.audience.arrivedVia.join(", ")}
                placeholder="qr:berlin-window, utm:spring-mailer"
                onChange={(e) =>
                  onChange({
                    audience: {
                      ...coupon.audience,
                      arrivedVia: e.target.value
                        .split(",")
                        .map((t) => t.trim().toLowerCase())
                        .filter(Boolean)
                        .slice(0, 100),
                    },
                  })
                }
              />
            </Field>
            <Grid cols={2}>
              <DateField
                label="Signed up after"
                value={coupon.audience.signedUpFrom}
                hint="Empty = any account age."
                onChange={(signedUpFrom) => onChange({ audience: { ...coupon.audience, signedUpFrom } })}
              />
              <DateField
                label="Signed up before"
                value={coupon.audience.signedUpTo}
                hint="Empty = no upper bound."
                onChange={(signedUpTo) => onChange({ audience: { ...coupon.audience, signedUpTo } })}
              />
            </Grid>
            <Field
              label="Only these accounts"
              hint="User ids, comma-separated. Leave empty unless you mean it."
              tip="A second gate on top of the grant, for a pilot you want held to a named list. Anyone granted this coupon who isn't listed here is refused at checkout."
            >
              <Textarea
                value={coupon.audience.allowlistUids.join(", ")}
                rows={2}
                onChange={(e) =>
                  onChange({
                    audience: {
                      ...coupon.audience,
                      allowlistUids: e.target.value
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean)
                        .slice(0, 500),
                    },
                  })
                }
              />
            </Field>
          </div>
        )}
      </FormSection>

      <FormSection title="Customer sees">
        <Grid cols={2}>
          <Field label="Headline" hint="Empty = the generated sentence.">
            <Input
              value={coupon.presentation.headline}
              maxLength={160}
              placeholder={couponSummary({ ...coupon, presentation: { headline: "", subline: "" } })}
              onChange={(e) =>
                onChange({ presentation: { ...coupon.presentation, headline: e.target.value } })
              }
            />
          </Field>
          <Field label="Supporting line" hint="Optional. One sentence of context.">
            <Input
              value={coupon.presentation.subline}
              maxLength={400}
              onChange={(e) =>
                onChange({ presentation: { ...coupon.presentation, subline: e.target.value } })
              }
            />
          </Field>
        </Grid>
        <figure className="rounded-2xl border border-ink-100 bg-ink-50/60 px-4 py-3">
          <figcaption className="text-xs text-ink-500">Preview</figcaption>
          <p className="mt-1 text-sm font-semibold text-ink-900">{couponSummary(coupon)}</p>
          {coupon.presentation.subline && (
            <p className="text-sm text-ink-600">{coupon.presentation.subline}</p>
          )}
          {notes.length > 0 && (
            <p className="mt-1 text-xs leading-relaxed text-ink-500">{notes.join(" · ")}</p>
          )}
        </figure>
      </FormSection>

      <FormSection
        title="Limits"
        description="An active coupon needs a usage cap and a budget, or it won't save."
        help="Usage cap: uses in total, uses per account, or a lifetime budget. Budget: a daily or a lifetime budget."
      >
        <Grid cols={2}>
          <DateField
            label="Starts"
            value={r.startsAt}
            hint="Empty = as soon as it's active."
            onChange={(startsAt) => setRestrictions({ startsAt })}
          />
          <DateField
            label="Ends"
            value={r.endsAt}
            hint="Empty = until someone stops it."
            onChange={(endsAt) => setRestrictions({ endsAt })}
          />
        </Grid>
        <Grid cols={2}>
          <NumField
            label="Uses in total"
            value={r.maxRedemptions}
            hint="0 = unlimited. The “first 100 customers” cap."
            onChange={(maxRedemptions) =>
              setRestrictions({ maxRedemptions: Math.max(0, Math.round(maxRedemptions)) })
            }
          />
          <NumField
            label="Uses per account"
            value={r.maxPerAccount}
            hint="0 = unlimited."
            onChange={(maxPerAccount) =>
              setRestrictions({ maxPerAccount: Math.max(0, Math.round(maxPerAccount)) })
            }
          />
          <NumField
            label="Daily budget"
            value={r.dailyBudget}
            step="10"
            suffix={currency}
            hint="Discount given away per day. 0 = none."
            tip="The circuit breaker between a mispriced coupon and an unbounded bill."
            onChange={(dailyBudget) => setRestrictions({ dailyBudget: Math.max(0, dailyBudget) })}
          />
          <NumField
            label="Lifetime budget"
            value={r.lifetimeBudget}
            step="10"
            suffix={currency}
            hint="Discount given away in total. 0 = unlimited."
            onChange={(lifetimeBudget) => setRestrictions({ lifetimeBudget: Math.max(0, lifetimeBudget) })}
          />
          {isGenerated && usesPerCode}
        </Grid>
      </FormSection>

      <MoreOptions
        description="Products, countries, currencies, membership, account age, guests, stacking, refunds, notes…"
        activeCount={moreOptionsActiveCount(coupon)}
      >
        <SubGroup title="Where it applies">
          {isAtCost ? (
            <Field label="Item types" hint="Print-at-cost coupons apply to printed books only.">
              <Chips
                options={ITEM_OPTIONS.filter((o) => o.value === "print")}
                selected={["print"]}
                onChange={() => setRestrictions({ itemTypes: ["print"] })}
              />
            </Field>
          ) : (
            <Field label="Item types" hint="None selected = everything you sell.">
              <Chips
                options={ITEM_OPTIONS}
                selected={r.itemTypes}
                allowEmpty
                onChange={(itemTypes) => setRestrictions({ itemTypes: itemTypes as typeof r.itemTypes })}
              />
            </Field>
          )}
          <Grid cols={2}>
            <NumField
              label="Minimum order"
              value={r.minSubtotal}
              suffix={currency}
              hint="0 = no minimum."
              onChange={(minSubtotal) => setRestrictions({ minSubtotal: Math.max(0, minSubtotal) })}
            />
            <Field
              label="Countries"
              hint="ISO-2 codes, comma-separated. Empty = anywhere."
              tip="An unknown country FAILS a country-gated coupon."
            >
              <Input
                value={r.countries.join(", ")}
                placeholder="DE, AT, CH"
                onChange={(e) => setRestrictions({ countries: splitCodes(e.target.value, 2) })}
              />
            </Field>
            <Field label="Currencies" hint="ISO-4217 codes, comma-separated. Empty = all.">
              <Input
                value={r.currencies.join(", ")}
                placeholder="EUR, USD"
                onChange={(e) => setRestrictions({ currencies: splitCodes(e.target.value, 3) })}
              />
            </Field>
            <Field
              label="Specific products"
              hint="Catalog ids, comma-separated. Empty = all."
              tip="A book format, a Sparks pack or a plan id."
            >
              <Input
                value={r.productIds.join(", ")}
                onChange={(e) =>
                  setRestrictions({
                    productIds: e.target.value
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean)
                      .slice(0, 200),
                  })
                }
              />
            </Field>
          </Grid>
        </SubGroup>

        <SubGroup title="Uses">
          <Grid cols={2}>
            {!isGenerated && usesPerCode}
          </Grid>
        </SubGroup>

        <SubGroup title="Who can use it">
          <Grid cols={2}>
            <Field label="Membership" hint="Members, non-members, or anyone.">
              <Select
                value={r.subscriberScope}
                options={SUBSCRIBER_OPTIONS}
                onChange={(e) =>
                  setRestrictions({ subscriberScope: e.target.value as typeof r.subscriberScope })
                }
              />
            </Field>
            <Field
              label="Only members on these plans"
              tip="The plan someone is already on — not the one they're buying. To discount one particular membership, name its id under Specific products instead."
            >
              <Chips
                options={planIds.map((id) => ({ value: id, label: id }))}
                selected={r.planIds}
                allowEmpty
                onChange={(ids) => setRestrictions({ planIds: ids })}
              />
            </Field>
            <NumField
              label="Account at least this old"
              value={r.minAccountAgeDays}
              suffix="days"
              hint="0 = no minimum."
              onChange={(minAccountAgeDays) =>
                setRestrictions({ minAccountAgeDays: Math.max(0, Math.round(minAccountAgeDays)) })
              }
            />
            <NumField
              label="Account at most this old"
              value={r.maxAccountAgeDays}
              suffix="days"
              hint="0 = no maximum."
              tip="This is how a 'new customers only' coupon is expressed."
              onChange={(maxAccountAgeDays) =>
                setRestrictions({ maxAccountAgeDays: Math.max(0, Math.round(maxAccountAgeDays)) })
              }
            />
          </Grid>
          <div className="space-y-3">
            <SwitchField
              checked={r.firstPurchaseOnly}
              onChange={(firstPurchaseOnly) => setRestrictions({ firstPurchaseOnly })}
              label="First order only"
              hint="Refused for anyone who has bought before."
            />
            <SwitchField
              checked={r.requireVerified}
              onChange={(requireVerified) => setRestrictions({ requireVerified })}
              label="Require a confirmed email"
              hint="Strongly recommended. An unconfirmed address is an identity anybody can mint on demand."
            />
            <SwitchField
              checked={r.allowGuests}
              onChange={(allowGuests) => setRestrictions({ allowGuests })}
              label="Let guests use it"
              hint="Almost always wrong: a guest session costs nothing to create, so a discount open to guests is open to everyone, repeatedly."
            />
          </div>
        </SubGroup>

        <SubGroup title="When offers collide">
          {!isAtCost && (
            <SwitchField
              checked={r.stackable}
              onChange={(stackable) => setRestrictions({ stackable })}
              label="Can combine with another offer"
              hint="Off: checkout picks the single best of this, a referral reward or a campaign offer. Stacking is how a promotion accidentally sells below cost."
            />
          )}
          <Grid cols={2}>
            <NumField
              label="Priority"
              value={r.priority}
              hint="Breaks ties between offers of equal size."
              tip="It never beats a bigger discount — a customer offered 20% and charged 10% experiences a bug, whatever this says."
              onChange={(priority) => setRestrictions({ priority: Math.round(priority) })}
            />
            <Field
              label="If the order is refunded"
              tip="A make-good coupon usually shouldn't come back when the refund it accompanied lands."
            >
              <Select
                value={r.refundPolicy}
                options={REFUND_OPTIONS}
                onChange={(e) => setRestrictions({ refundPolicy: e.target.value as typeof r.refundPolicy })}
              />
            </Field>
          </Grid>
        </SubGroup>

        <SubGroup title="Notes">
          <Field label="Internal notes" hint="Why this exists, where it's printed, who asked for it.">
            <Textarea
              value={coupon.notes}
              rows={2}
              maxLength={2000}
              onChange={(e) => onChange({ notes: e.target.value })}
            />
          </Field>
        </SubGroup>
      </MoreOptions>
    </FormStack>
  );
}

function splitCodes(value: string, length: number): string[] {
  return Array.from(
    new Set(
      value
        .split(",")
        .map((v) => v.trim().toUpperCase().slice(0, length))
        .filter(Boolean),
    ),
  ).slice(0, 100);
}

const TH = "py-2 pr-3 text-xs font-medium text-ink-500";
const TD = "py-2 pr-3";

// ---- Codes ------------------------------------------------------------------

/**
 * Minting, listing and revoking the actual redeemable strings.
 *
 * Only rendered for `generatedCodes` issuance, because that's the only channel
 * where codes are objects with their own lifecycle. A shared code is a field on
 * the coupon; an auto-grant has no code at all.
 *
 * Requires the coupon to be SAVED before minting. Generating codes against a
 * draft that's still being edited would attach real, un-unmintable strings to an
 * offer whose terms are about to change.
 */
function CodesPanel({ coupon, saved }: { coupon: Coupon; saved: boolean }) {
  const readOnly = useReadOnly();
  const generate = useAppConfigStore((s) => s.generateCouponCodes);
  const loadCodes = useAppConfigStore((s) => s.loadCouponCodes);
  const revoke = useAppConfigStore((s) => s.revokeCouponCodes);

  const [count, setCount] = useState(50);
  const [length, setLength] = useState(10);
  const [prefix, setPrefix] = useState("");
  const [busy, setBusy] = useState(false);
  const [minted, setMinted] = useState<{ batchId: string; codes: string[] } | null>(null);
  const [codes, setCodes] = useState<CouponCodeRow[] | null>(null);

  useEffect(() => {
    // Reset when the selection changes — showing one coupon's codes under
    // another's name is the kind of confusion that gets a batch revoked by
    // mistake.
    setMinted(null);
    setCodes(null);
  }, [coupon.id]);

  if (coupon.issuance !== "generatedCodes") return null;

  const onGenerate = async () => {
    setBusy(true);
    try {
      const result = await generate(coupon.id, { count, length, prefix: prefix || undefined });
      setMinted({ batchId: result.batchId, codes: result.codes });
      toast.success(`Minted ${result.created} codes. Copy them now — they're only shown once.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate codes.");
    } finally {
      setBusy(false);
    }
  };

  const onLoad = async () => {
    setBusy(true);
    try {
      setCodes(await loadCodes(coupon.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load codes.");
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (batchId?: string) => {
    if (
      !(await adminConfirm({ message: batchId
          ? `Revoke every code in batch ${batchId}? They stop working immediately.`
          : `Revoke EVERY code for "${coupon.name}"? Anyone holding one gets "that code isn't valid" from now on. ` +
              `Redemptions already settled are unaffected.`, confirmLabel: "Revoke", danger: true }))
    ) {
      return;
    }
    setBusy(true);
    try {
      const revoked = await revoke(coupon.id, batchId);
      toast.success(`Revoked ${revoked} codes.`);
      setCodes(await loadCodes(coupon.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not revoke these codes.");
    } finally {
      setBusy(false);
    }
  };

  if (!saved) {
    return (
      <Notice title="Save this coupon before minting codes">
        A code attached to a draft that&apos;s still being edited is a real string on someone&apos;s
        voucher pointing at terms that are about to change.
      </Notice>
    );
  }

  return (
    <FormStack>
      {!readOnly && (
        <FormSection title="Mint a batch" description="Unguessable codes for a print run or a mail merge.">
          <Grid cols={3}>
            <NumField
              label="How many"
              value={count}
              step="10"
              hint="Up to 5,000."
              onChange={(v) => setCount(Math.max(1, Math.min(5000, Math.round(v))))}
            />
            <NumField
              label="Length"
              value={length}
              hint="6–24 characters."
              tip="Characters, from an alphabet with 0/O and 1/I removed."
              onChange={(v) => setLength(Math.max(6, Math.min(24, Math.round(v))))}
            />
            <Field label="Prefix" hint="Optional, e.g. XMAS.">
              <Input value={prefix} maxLength={8} onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
            </Field>
          </Grid>
          <Button
            type="button"
            size="sm"
            loading={busy}
            leftIcon={<KeyRound className="size-4" />}
            onClick={() => void onGenerate()}
          >
            Mint {count} codes
          </Button>

          {minted && (
            <div className="space-y-3 rounded-2xl border border-accent-200 bg-accent-50 px-4 py-3">
              <p className="text-sm font-semibold text-accent-900">
                Batch {minted.batchId} — copy these now
              </p>
              <Textarea value={minted.codes.join("\n")} rows={6} readOnly aria-label={`Codes in batch ${minted.batchId}`} />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Copy className="size-4" />}
                  onClick={() => {
                    void navigator.clipboard.writeText(minted.codes.join("\n"));
                    toast.success("Copied.");
                  }}
                >
                  Copy all
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leftIcon={<ShieldOff className="size-4" />}
                  onClick={() => void onRevoke(minted.batchId)}
                >
                  Revoke this batch
                </Button>
              </div>
              <p className="text-xs leading-relaxed text-accent-900">
                This is the only time these are shown in full. They go into a print run or a mail
                merge from here; afterwards the list below shows only the last four of each, because
                a screen full of live codes is one screenshot from being a leak.
              </p>
            </div>
          )}
        </FormSection>
      )}

      <FormSection
        title="Existing codes"
        description="Masked to the last four characters."
        action={
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="xs" variant="secondary" loading={busy} onClick={() => void onLoad()}>
              {codes ? "Refresh" : "Show codes"}
            </Button>
            {!readOnly && (
              <Button
                type="button"
                size="xs"
                variant="danger"
                loading={busy}
                leftIcon={<ShieldOff className="size-4" />}
                onClick={() => void onRevoke()}
              >
                Revoke all
              </Button>
            )}
          </div>
        }
      >
        {codes && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 text-left">
                  <th className={TH}>Code</th>
                  <th className={TH}>Batch</th>
                  <th className={cn(TH, "text-right")}>Used</th>
                  <th className={cn(TH, "text-right")}>Held</th>
                  <th className={cn(TH, "pr-0")}>State</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((row) => (
                  <tr key={`${row.batchId}-${row.code}-${row.createdAt}`} className="border-t border-ink-100">
                    <td className={cn(TD, "font-mono text-ink-700")}>{row.code}</td>
                    <td className={cn(TD, "text-ink-500")}>{row.batchId ?? "—"}</td>
                    <td className={cn(TD, "text-right tabular-nums text-ink-700")}>{row.redeemedCount}</td>
                    <td className={cn(TD, "text-right tabular-nums text-ink-700")}>{row.reservedCount}</td>
                    <td className="py-2">
                      <StatusBadge
                        tone={row.revoked ? "error" : row.redeemedCount > 0 ? "ended" : "live"}
                        label={row.revoked ? "Revoked" : row.redeemedCount > 0 ? "Used" : "Live"}
                      />
                    </td>
                  </tr>
                ))}
                {codes.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 text-ink-400">
                      No codes minted yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </FormSection>
    </FormStack>
  );
}

// ---- Grants -----------------------------------------------------------------

/**
 * Who holds a no-code coupon, and the way to hand one to somebody.
 *
 * The counterpart to `CodesPanel`: for a coupon with no code, a GRANT is the
 * thing that exists, and without one nothing validates — `validateCoupon`
 * refuses an auto/admin-granted coupon outright unless the account holds a live
 * grant. So this panel is the entire issuance channel for `adminGrant`, and the
 * make-good path for `autoGrant` (somebody who walked past the poster and
 * didn't scan it).
 *
 * Two decisions worth naming:
 *
 *   1. **Email or uid, one field.** An operator arrives here from a support
 *      ticket holding an email address. Resolution happens server-side against
 *      the auth directory, so a typo comes back as "nobody has signed up with
 *      that" rather than a grant quietly attached to a uid that doesn't exist.
 *   2. **Revoked grants stay listed.** A revocation an operator can't see is a
 *      revocation they perform twice, and the second one looks like it failed.
 */
function GrantsPanel({ coupon, saved }: { coupon: Coupon; saved: boolean }) {
  const readOnly = useReadOnly();
  const grant = useAppConfigStore((s) => s.grantCoupon);
  const loadGrants = useAppConfigStore((s) => s.loadCouponGrants);
  const revoke = useAppConfigStore((s) => s.revokeCouponGrant);

  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [grants, setGrants] = useState<CouponGrantRow[] | null>(null);

  const refresh = useCallback(async () => {
    try {
      setGrants(await loadGrants(coupon.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load who holds this.");
    }
  }, [coupon.id, loadGrants]);

  useEffect(() => {
    setAccount("");
    setGrants(null);
  }, [coupon.id]);

  if (issuanceUsesCodes(coupon.issuance)) return null;

  const onGrant = async () => {
    const value = account.trim();
    if (!value) return;
    setBusy(true);
    try {
      const result = await grant(coupon.id, value.includes("@") ? { email: value } : { uid: value });
      if (result.granted) {
        toast.success(`Granted. They've been emailed: ${result.summary ?? couponSummary(coupon)}`);
        setAccount("");
      } else {
        // Not an error — the grant id is `{uid}__{couponId}` and creation is a
        // `create`, so a second attempt is a no-op rather than a duplicate.
        toast.info(result.message ?? "That account already has this coupon.");
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not grant this coupon.");
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (row: CouponGrantRow) => {
    const who = row.email ?? row.uid;
    if (
      !(await adminConfirm({ message: row.redeemedCount > 0
          ? `Take this coupon back off ${who}? They've already used it ${row.redeemedCount} time(s) — those ` +
              `redemptions stand; this only stops further use.`
          : `Take this coupon back off ${who}? It disappears from their wallet and stops validating.`, confirmLabel: "Take it back", danger: true }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await revoke(coupon.id, row.uid);
      toast.success("Grant revoked.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not revoke this grant.");
    } finally {
      setBusy(false);
    }
  };

  const intro =
    coupon.issuance === "adminGrant"
      ? "This coupon reaches people only by being granted here — there's no code to type and nothing grants it automatically."
      : "Granted automatically to everyone matching the audience in Settings. Add somebody by hand when they should have had it and didn't.";

  const notices = (
    <>
      {coupon.status !== "active" && (
        <Notice tone="warning">
          This coupon is <span className="font-semibold">{COUPON_STATUS_LABELS[coupon.status].toLowerCase()}</span>,
          so anything granted now is refused at checkout — and the grant email promises a discount
          that doesn&apos;t work yet. Set it to active first, or warn whoever you&apos;re granting
          it to.
        </Notice>
      )}

      {coupon.audience.allowlistUids.length > 0 && (
        <Notice tone="warning">
          This coupon also has an <span className="font-semibold">Only these accounts</span> list
          in Settings, which is checked on top of the grant. Anyone granted it who isn&apos;t on
          that list is refused at checkout — either add them there too, or clear the list and let
          the grant decide.
        </Notice>
      )}
    </>
  );

  if (!saved) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-500">{intro}</p>
        <Notice title="Save this coupon first">
          A grant freezes the terms it was made under, so granting from a draft that&apos;s still
          being edited promises somebody something you&apos;re about to change.
        </Notice>
      </div>
    );
  }

  return (
    <FormStack>
      {!readOnly && (
        <FormSection title="Grant to an account" description={intro}>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Account" hint="An email address or a user id." className="min-w-[16rem] flex-1">
              <Input
                value={account}
                maxLength={320}
                placeholder="someone@example.com"
                onChange={(e) => setAccount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void onGrant();
                }}
              />
            </Field>
            {/* Lines the button up with the input, not the hint below it. */}
            <div className="pb-6">
              <Button
                type="button"
                size="md"
                loading={busy}
                disabled={!account.trim()}
                leftIcon={<UserPlus className="size-4" />}
                onClick={() => void onGrant()}
              >
                Grant
              </Button>
            </div>
          </div>

          {notices}
        </FormSection>
      )}

      <FormSection
        title="Holders"
        description={readOnly ? intro : undefined}
        action={
          <Button type="button" size="xs" variant="secondary" loading={busy} onClick={() => void refresh()}>
            {grants ? "Refresh" : "Show holders"}
          </Button>
        }
      >
        {readOnly && notices}
        {grants && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 text-left">
                  <th className={TH}>Account</th>
                  <th className={TH}>Granted</th>
                  <th className={TH}>How</th>
                  <th className={cn(TH, "text-right")}>Used</th>
                  <th className={TH}>State</th>
                  {!readOnly && (
                    <th className={cn(TH, "pr-0")}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {grants.map((row) => (
                  <tr key={row.id} className="border-t border-ink-100">
                    <td className={cn(TD, "text-ink-700")}>
                      <span className="block max-w-[18rem] truncate">{row.email ?? row.uid}</span>
                      {row.email && (
                        <span className="block truncate font-mono text-xs text-ink-400">{row.uid}</span>
                      )}
                    </td>
                    <td className={cn(TD, "tabular-nums text-ink-500")}>
                      {row.grantedAt > 0 ? new Date(row.grantedAt).toLocaleDateString() : "—"}
                    </td>
                    <td className={cn(TD, "text-ink-500")}>
                      <span className="block max-w-48 truncate">{row.source || "—"}</span>
                    </td>
                    <td className={cn(TD, "text-right tabular-nums text-ink-700")}>{row.redeemedCount}</td>
                    <td className={TD}>
                      <StatusBadge tone={row.revoked ? "error" : "live"} label={row.revoked ? "Revoked" : "Live"} />
                    </td>
                    {!readOnly && (
                      <td className="py-2 text-right">
                        {!row.revoked && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={busy}
                            leftIcon={<ShieldOff className="size-4" />}
                            onClick={() => void onRevoke(row)}
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {grants.length === 0 && (
                  <tr>
                    <td colSpan={readOnly ? 5 : 6} className="py-3 text-ink-400">
                      {coupon.issuance === "adminGrant"
                        ? "Nobody holds this yet, so nobody can use it."
                        : "Nobody holds this yet — nobody matching the audience has arrived."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </FormSection>
    </FormStack>
  );
}
