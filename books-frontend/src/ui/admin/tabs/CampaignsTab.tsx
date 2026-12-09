"use client";

/**
 * Admin editor for **marketing campaigns** (`adminSettings/campaigns`, projected
 * to `appConfig/campaigns` for the client).
 *
 * A campaign is a list of rules, and a rule is one moment + a flat AND-list of
 * conditions + one thing that happens. That's the whole model, and this screen is
 * arranged to make it readable in that order: each rule reads as a sentence
 * ("When …, if …, then …"), then the sentence a customer will see, who's in,
 * the limits, and finally the number it costs.
 *
 * Layout follows the shared marketing editor kit: the master switch said in
 * words at the top (ProgramBar), held payouts as an action queue under it, then
 * the campaign list on the left and the selected campaign on the right. Rare
 * settings (audience narrowing, holdout, priority, stacking, notes) are folded
 * with a count of what's in use.
 *
 * Three deliberate choices:
 *
 *   1. **One campaign at a time.** The list on the left picks; the editor on the
 *      right edits. Campaigns don't interact except through stacking, so showing
 *      them all at once would only make each one harder to read.
 *   2. **Saving is refused on a `block`.** The impact engine's blocking warnings
 *      are the ones that lose money on every redemption (a refund with no
 *      ceiling, a discount past break-even, Sparks for guests). They're not
 *      advice — so they're shown at the top of the editor and in the save bar,
 *      not only in the cost panel.
 *   3. **The customer-facing sentence is generated, never typed.** The headline
 *      field is an optional override; the default is derived from the rules, so
 *      the promise cannot drift from the payout. The preview shows exactly what
 *      will be displayed.
 *
 * Live numbers (enrollments, cost, measured lift against the holdout) are a
 * metrics view rather than a setting, so they live in Analysis → Campaigns.
 */
import { useEffect, useMemo, useState } from "react";
import { Megaphone, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { Field, Input, Textarea } from "../../components/Input";
import { Select } from "../../components/Select";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAdminTab } from "../adminTabStore";
import {
  CAMPAIGN_STATUS_LABELS,
  MAX_CAMPAIGNS,
  MAX_RULES_PER_CAMPAIGN,
  campaignTeaser,
  createCampaign,
  createRule,
  freezeTerms,
  normalizeCampaignsConfig,
  summarizeRules,
  type Campaign,
  type CampaignStatus,
  type CampaignsConfig,
} from "../../../core/config/campaigns";
import { campaignBlocks, campaignImpact } from "../../../core/config/campaignImpact";
import type { ProductDefinition } from "../../../core/config/products";
import { Grid, NumberField, OverflowItem, OverflowMenu, TabIntro } from "./products/parts";
import { CampaignRuleEditor, AddRuleButton } from "./campaigns/CampaignRuleEditor";
import { CampaignImpactPanel, CampaignSimulatorPanel } from "./campaigns/CampaignImpactPanel";
import { HeldPayoutsPanel } from "./campaigns/HeldPayoutsPanel";
import { DateField, SwitchField } from "./campaigns/parts";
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
import { AdminSaveBar } from "../AdminPageHeader";
import { adminConfirm } from "../ConfirmDialog";

const STATUS_OPTIONS = (["draft", "active", "paused", "ended"] as CampaignStatus[]).map((value) => ({
  value,
  label: CAMPAIGN_STATUS_LABELS[value],
}));

export function CampaignsTab() {
  const readOnly = useReadOnly();
  const load = useAppConfigStore((s) => s.loadCampaignsConfig);
  const save = useAppConfigStore((s) => s.saveCampaignsConfig);
  const loadAdminProducts = useAppConfigStore((s) => s.loadAdminProducts);
  const sparks = useAppConfigStore((s) => s.sparks);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  const shipping = useAppConfigStore((s) => s.shippingSettings);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const openConfigTab = useAdminTab((s) => s.openConfigTab);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);

  const [draft, setDraft] = useState<CampaignsConfig | null>(null);
  // The last loaded/saved config, so Discard has something to go back to.
  const [saved, setSaved] = useState<CampaignsConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<ProductDefinition[]>([]);

  useEffect(() => {
    let live = true;
    void load()
      .then((cfg) => {
        if (!live) return;
        setDraft(cfg);
        setSaved(cfg);
        setSelectedId((id) => id ?? cfg.campaigns[0]?.id ?? null);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Could not load campaigns."));
    void loadAdminProducts()
      .then((cfg) => live && setProducts(cfg.products))
      .catch(() => {
        /* the impact panel reports discounts as unmodelable */
      });
    return () => {
      live = false;
    };
  }, [load, loadAdminProducts]);

  const selected = draft?.campaigns.find((c) => c.id === selectedId) ?? null;

  const impact = useMemo(
    () =>
      selected
        ? campaignImpact({ campaign: selected, sparks, settings, products, plans, shipping })
        : null,
    [selected, sparks, settings, products, plans, shipping],
  );
  const blockers = impact ? campaignBlocks(impact) : [];

  if (!draft) return <p className="text-sm text-ink-400">Loading campaigns…</p>;

  const setConfig = (patch: Partial<CampaignsConfig>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  const setCampaign = (id: string, patch: Partial<Campaign>) => {
    setDraft((d) =>
      d ? { ...d, campaigns: d.campaigns.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : d,
    );
    setDirty(true);
  };

  const addCampaign = () => {
    const campaign = createCampaign({ name: `Campaign ${draft.campaigns.length + 1}` });
    setConfig({ campaigns: [...draft.campaigns, campaign] });
    setSelectedId(campaign.id);
  };

  const duplicateCampaign = (source: Campaign) => {
    // A fresh id on the campaign AND on every rule: ids form the payout key, so
    // reusing them would make the copy's payouts collide with the original's.
    const copy = createCampaign({
      ...source,
      id: undefined,
      name: `${source.name} (copy)`,
      status: "draft",
      rules: source.rules.map((r) => createRule({ ...r, id: undefined })),
    });
    setConfig({ campaigns: [...draft.campaigns, copy] });
    setSelectedId(copy.id);
    toast.success("Copied as a new draft.");
  };

  const removeCampaign = async (campaign: Campaign) => {
    if (
      !(await adminConfirm({ message: campaign.status === "draft"
          ? `Delete "${campaign.name}"?`
          : `Delete "${campaign.name}"? Anyone already enrolled keeps the terms they were promised — those are frozen ` +
              `on the enrollment — but nobody new can earn anything. Ending it instead keeps the record.`, confirmLabel: "Delete", danger: true }))
    ) {
      return;
    }
    const remaining = draft.campaigns.filter((c) => c.id !== campaign.id);
    setConfig({ campaigns: remaining });
    setSelectedId(remaining[0]?.id ?? null);
  };

  const onSave = async () => {
    if (blockers.length > 0) {
      toast.error(blockers[0].message);
      return;
    }
    setSaving(true);
    try {
      // Normalized once, here: the editor lets a draft be temporarily incoherent
      // while it's being typed, and this is the moment that has to stop.
      const next = await save(normalizeCampaignsConfig(draft));
      setDraft(next);
      setSaved(next);
      setDirty(false);
      toast.success("Campaigns saved.");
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
      id && saved.campaigns.some((c) => c.id === id) ? id : (saved.campaigns[0]?.id ?? null),
    );
  };

  const newButton = readOnly ? null : (
    <Button
      type="button"
      size="sm"
      leftIcon={<Plus aria-hidden className="size-4" />}
      disabled={draft.campaigns.length >= MAX_CAMPAIGNS}
      onClick={addCampaign}
    >
      New campaign
    </Button>
  );

  return (
    <div className="space-y-4">
      <TabIntro
        links={[
          { label: "Sparks economy", onClick: () => openConfigTab("sparks") },
          { label: "Discount planner", onClick: () => openConfigTab("discounts") },
          { label: "Analysis → Campaigns", onClick: () => openAnalysis("campaigns") },
        ]}
      />

      <ProgramBar
        name="Campaigns"
        enabled={draft.enabled}
        onChange={(v) => setConfig({ enabled: v })}
        onText="Active campaigns enroll customers and pay out."
        offText="The master switch is off — nothing enrolls and nothing pays, whatever each campaign says."
        actions={draft.campaigns.length > 0 ? newButton : undefined}
      />

      {!draft.enabled && draft.campaigns.some((c) => c.status === "active") && (
        <Notice tone="warning">
          The engine is <span className="font-semibold">off</span>, so the active campaigns below aren&apos;t running.
          Nothing enrolls and nothing pays until it&apos;s switched on.
        </Notice>
      )}

      {!sparks.enabled && (
        <Notice
          tone="warning"
          action={
            <Button type="button" variant="secondary" size="xs" onClick={() => openConfigTab("sparks")}>
              Sparks economy
            </Button>
          }
        >
          The Sparks economy is disabled, so Spark grants and refunds can&apos;t be delivered — they&apos;ll pile up
          under Held payouts until it&apos;s back on.
        </Notice>
      )}

      <HeldPayoutsPanel currency={settings.baseCurrency} />

      {draft.campaigns.length === 0 ? (
        <EmptyPanel
          icon={Megaphone}
          title="No campaigns yet"
          description="A campaign rewards customers for something they do — Sparks back, a gift, a cheaper action or a discount. New ones start as drafts, which never evaluate and never pay, so there's no risk in building one out first."
          action={newButton}
        />
      ) : (
        <ListDetail
          list={
            <RecordList
              label="Campaigns"
              items={draft.campaigns.map((c) => ({
                id: c.id,
                title: c.name,
                subtitle: campaignTeaser(c),
                status: <StatusBadge status={c.status} label={CAMPAIGN_STATUS_LABELS[c.status]} />,
                searchText: campaignTeaser(c),
              }))}
              selectedId={selectedId}
              onSelect={setSelectedId}
              footer={`${draft.campaigns.length} of ${MAX_CAMPAIGNS} campaigns`}
            />
          }
        >
          {selected && impact ? (
            <div className="space-y-6">
              <RecordHeader
                title={selected.name}
                status={<StatusBadge status={selected.status} label={CAMPAIGN_STATUS_LABELS[selected.status]} />}
                summary={summarizeRules(selected.rules) || "No rules yet — this campaign does nothing."}
                actions={
                  readOnly ? undefined : (
                    <>
                      <OverflowMenu>
                        {(close) => (
                          <OverflowItem
                            label="Duplicate as a new draft"
                            onSelect={() => {
                              close();
                              duplicateCampaign(selected);
                            }}
                          />
                        )}
                      </OverflowMenu>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={<Trash2 aria-hidden className="size-4" />}
                        onClick={() => void removeCampaign(selected)}
                      >
                        Delete
                      </Button>
                    </>
                  )
                }
              />

              {blockers.length > 0 && (
                <Notice
                  tone="danger"
                  title={
                    blockers.length === 1
                      ? "1 issue blocks saving"
                      : `${blockers.length} issues block saving`
                  }
                >
                  <ul className="list-inside list-disc space-y-0.5">
                    {blockers.map((b, i) => (
                      <li key={`${b.ruleId ?? "campaign"}-${i}`}>{b.message}</li>
                    ))}
                  </ul>
                </Notice>
              )}

              <FormStack>
                <CampaignEditor
                  campaign={selected}
                  currency={settings.baseCurrency}
                  onChange={(patch) => setCampaign(selected.id, patch)}
                />
                <CampaignImpactPanel impact={impact} currency={settings.baseCurrency} />
                <CampaignSimulatorPanel campaign={selected} currency={settings.baseCurrency} />
              </FormStack>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-ink-400">Pick a campaign to edit.</p>
          )}
        </ListDetail>
      )}

      <AdminSaveBar
        dirty={dirty}
        saving={saving}
        saveLabel="Save campaigns"
        saveDisabled={blockers.length > 0}
        saveTitle={blockers[0]?.message}
        status={
          blockers.length > 0
            ? `Can't save: ${blockers.length === 1 ? "1 blocking issue" : `${blockers.length} blocking issues`} in “${selected?.name ?? "this campaign"}”`
            : undefined
        }
        onSave={() => void onSave()}
        onDiscard={onDiscard}
      />
    </div>
  );
}

// ---- Editor -----------------------------------------------------------------

/**
 * The selected campaign's settings, as a run of flat sections. Returned as a
 * fragment so each section is a direct child of the parent's FormStack.
 */
function CampaignEditor({
  campaign,
  currency,
  onChange,
}: {
  campaign: Campaign;
  currency: string;
  onChange: (patch: Partial<Campaign>) => void;
}) {
  const terms = freezeTerms(campaign);
  const generated = summarizeRules(campaign.rules);
  const { audience } = campaign;
  const narrowed = [
    audience.signedUpFrom > 0,
    audience.signedUpTo > 0,
    audience.countries.length > 0,
    audience.allowlistUids.length > 0,
  ].filter(Boolean).length;
  const expert = [
    campaign.holdoutPct > 0,
    campaign.priority !== 0,
    campaign.stackable,
    campaign.notes.trim().length > 0,
  ].filter(Boolean).length;

  return (
    <>
      <FormSection title="Basics">
        <Grid cols={2}>
          <Field label="Name" hint="Only admins see this.">
            <Input
              value={campaign.name}
              maxLength={120}
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </Field>
          <Field
            label="Status"
            tip="Draft never evaluates. Paused stops new enrollments but honors the ones already made. Ended is the archive state."
          >
            <Select
              value={campaign.status}
              options={STATUS_OPTIONS}
              onChange={(e) => onChange({ status: e.target.value as CampaignStatus })}
            />
          </Field>
          <DateField
            label="Starts"
            value={campaign.window.startsAt}
            hint="Empty means as soon as it goes active."
            onChange={(startsAt) => onChange({ window: { ...campaign.window, startsAt } })}
          />
          <DateField
            label="Ends"
            value={campaign.window.endsAt}
            hint="Empty means it runs until someone stops it."
            onChange={(endsAt) => onChange({ window: { ...campaign.window, endsAt } })}
          />
        </Grid>
      </FormSection>

      <FormSection
        title="Rules"
        description="Each rule fires on its own. Conditions in a rule must all hold — for “or”, add another rule."
        action={
          <AddRuleButton
            disabled={campaign.rules.length >= MAX_RULES_PER_CAMPAIGN}
            onAdd={() => onChange({ rules: [...campaign.rules, createRule()] })}
          />
        }
      >
        {campaign.rules.map((rule, i) => (
          <CampaignRuleEditor
            key={rule.id}
            index={i}
            rule={rule}
            currency={currency}
            onChange={(next) => onChange({ rules: campaign.rules.map((r) => (r.id === rule.id ? next : r)) })}
            onRemove={() => onChange({ rules: campaign.rules.filter((r) => r.id !== rule.id) })}
          />
        ))}
        {campaign.rules.length === 0 && (
          <Notice tone="warning">No rules — this campaign does nothing. Add one.</Notice>
        )}
      </FormSection>

      <FormSection
        title="What customers see"
        description="Generated from the rules, so the promise can't drift from what pays out."
        help="The headline is an optional override. Leave it empty and it's generated from the rules, which is the version that can't drift out of sync with what actually pays out. The footnotes are generated from the rules' own conditions and caps, and they're shown wherever the offer is. A cap the customer can't see is how “get your Sparks back” turns into a chargeback."
      >
        <Field label="Headline override" hint={generated ? `Leave empty to use: ${generated}` : "Add a rule to generate one."}>
          <Input
            value={campaign.presentation.headline}
            maxLength={160}
            placeholder={generated}
            onChange={(e) => onChange({ presentation: { ...campaign.presentation, headline: e.target.value } })}
          />
        </Field>
        <Field label="Subline">
          <Textarea
            value={campaign.presentation.subline}
            rows={2}
            maxLength={400}
            onChange={(e) => onChange({ presentation: { ...campaign.presentation, subline: e.target.value } })}
          />
        </Field>
        <div className="rounded-2xl border border-brand-100 bg-brand-50/40 px-4 py-3">
          <p className="text-xs font-medium text-brand-700">Customer sees</p>
          <p className="mt-1 text-sm font-medium text-ink-900">{terms.summary || "— nothing to show yet."}</p>
          {campaign.presentation.subline && (
            <p className="text-sm text-ink-600">{campaign.presentation.subline}</p>
          )}
          {terms.notes.length > 0 && (
            <ul className="mt-1.5 list-inside list-disc text-xs text-ink-500">
              {terms.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      </FormSection>

      <FormSection
        title="Who can take part"
        help="Evaluated once, when someone first meets the campaign, and frozen onto their enrollment."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SwitchField
            checked={audience.requireVerified}
            onChange={(requireVerified) => onChange({ audience: { ...audience, requireVerified } })}
            label="Require a verified email"
            hint="The cheapest anti-farming gate: without it, one person can take the offer once per address."
          />
          <SwitchField
            checked={audience.allowGuests}
            onChange={(allowGuests) => onChange({ audience: { ...audience, allowGuests } })}
            label="Let guest sessions take part"
            hint="Almost always wrong: a guest costs nothing to create and has no payment relationship."
          />
        </div>
        <MoreOptions
          label="Narrow the audience"
          description="Signup dates, countries, specific accounts"
          activeCount={narrowed}
        >
          <Grid cols={2}>
            <DateField
              label="Only accounts created after"
              value={audience.signedUpFrom}
              hint="“Everyone who joins from today.”"
              onChange={(signedUpFrom) => onChange({ audience: { ...audience, signedUpFrom } })}
            />
            <DateField
              label="…and before"
              value={audience.signedUpTo}
              hint="“Everyone who joined before the launch.”"
              onChange={(signedUpTo) => onChange({ audience: { ...audience, signedUpTo } })}
            />
          </Grid>
          <Field label="Countries (ISO-2)" hint="Comma-separated. Empty means anywhere.">
            <Input
              value={audience.countries.join(", ")}
              placeholder="US, GB, DE"
              onChange={(e) =>
                onChange({
                  audience: {
                    ...audience,
                    countries: e.target.value
                      .split(",")
                      .map((s) => s.trim().toUpperCase().slice(0, 2))
                      .filter(Boolean),
                  },
                })
              }
            />
          </Field>
          <Field
            label="Only these accounts"
            hint="Comma-separated uids. Empty means everyone eligible."
            tip="The escape hatch for make-goods and pilots."
          >
            <Textarea
              value={audience.allowlistUids.join(", ")}
              rows={2}
              onChange={(e) =>
                onChange({
                  audience: {
                    ...audience,
                    allowlistUids: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
            />
          </Field>
        </MoreOptions>
      </FormSection>

      <FormSection
        title="Limits & budget"
        help="The caps that keep the liability bounded. Past the daily budget, payouts are held for review and an alert fires."
      >
        <Grid cols={2}>
          <NumberField
            label="Redemptions per account"
            value={campaign.limits.maxPerAccount}
            step="1"
            hint={campaign.limits.maxPerAccount === 0 ? "0 means unlimited." : undefined}
            onChange={(n) => onChange({ limits: { ...campaign.limits, maxPerAccount: Math.max(0, Math.round(n)) } })}
          />
          <NumberField
            label="Redemptions in total"
            value={campaign.limits.maxTotal}
            step="10"
            hint="The “first 100 customers” cap. 0 means unlimited."
            onChange={(n) => onChange({ limits: { ...campaign.limits, maxTotal: Math.max(0, Math.round(n)) } })}
          />
          <NumberField
            label={`Daily budget (${currency})`}
            value={campaign.limits.dailyBudget}
            step="25"
            suffix={currency}
            hint="The circuit breaker. Past it, payouts wait for a human."
            onChange={(n) => onChange({ limits: { ...campaign.limits, dailyBudget: Math.max(0, n) } })}
          />
          <NumberField
            label={`Lifetime budget (${currency})`}
            value={campaign.limits.lifetimeBudget}
            step="100"
            suffix={currency}
            hint="0 means unlimited."
            onChange={(n) => onChange({ limits: { ...campaign.limits, lifetimeBudget: Math.max(0, n) } })}
          />
        </Grid>
      </FormSection>

      <MoreOptions
        label="Measurement, stacking & notes"
        description="Holdout group, priority, stacking with other offers, internal notes"
        activeCount={expert}
      >
        <Grid cols={2}>
          <NumberField
            label="Holdout"
            value={campaign.holdoutPct}
            step="5"
            suffix="%"
            hint="Held back as the control group, so you can measure what this caused."
            onChange={(n) => onChange({ holdoutPct: Math.min(100, Math.max(0, Math.round(n))) })}
          />
          <NumberField
            label="Priority"
            value={campaign.priority}
            step="1"
            min={-100}
            hint="Higher wins when two non-stackable offers collide."
            onChange={(n) => onChange({ priority: Math.round(n) })}
          />
        </Grid>
        {campaign.holdoutPct > 0 && (
          <Notice>
            {campaign.holdoutPct}% of the eligible audience will be held back. They see the same &quot;this offer
            isn&apos;t running&quot; message as everyone outside the campaign — a holdout that knows it&apos;s a holdout
            isn&apos;t a control group.
          </Notice>
        )}
        <SwitchField
          checked={campaign.stackable}
          onChange={(stackable) => onChange({ stackable })}
          label="Can stack with other offers"
          hint="Off means the single best offer wins at checkout."
        />
        <Field label="Notes" hint="Why this exists and what it's testing. Only admins see this.">
          <Textarea
            value={campaign.notes}
            rows={2}
            maxLength={2000}
            onChange={(e) => onChange({ notes: e.target.value })}
          />
        </Field>
      </MoreOptions>
    </>
  );
}
