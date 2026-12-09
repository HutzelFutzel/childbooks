"use client";

/**
 * Admin editor for the **referral program** (`appConfig/referral`).
 *
 * One program, not a list, so the page reads top to bottom in the order an
 * admin thinks about it:
 *   1. ProgramBar — the master switch said in words, plus a count of held
 *      payouts waiting on a human (jumps to the queue).
 *   2. Rewards — the rule ladder. Each step reads "When [trigger]: the inviter
 *      gets …, their friend gets …, only if …".
 *   3. Who's eligible — sender gates.
 *   4. Limits & budget — the money caps up front, the rarely-touched invite
 *      rate limits and expiry clocks folded with a count of what's changed.
 *   5. What people see — copy plus a live preview of the invite teaser.
 *   6. Business impact — worst-case cost of the whole ladder, using the same
 *      engines as the rest of the admin (grantLiabilityUsd + discountImpact).
 *   7. Held payouts — rewards a limit or a failed delivery stopped, waiting on
 *      a human. Live funnel stats (invites → accept → purchase) moved to
 *      Analysis → Referrals, since they're a metrics view, not a setting.
 *
 * Saving is refused when the impact engine raises a `block` warning (e.g. a
 * Spark reward on a pre-payment trigger, or a free-month rule without the
 * subscriber gate). Soft warnings still save, but they're loud. Blocking ones
 * are repeated at the top and in the save bar, so the reason a save is refused
 * is never below the fold.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { Field, Input, Textarea } from "../../components/Input";
import { InfoHint } from "../../components/InfoHint";
import { Select } from "../../components/Select";
import { Toggle } from "../../components/Toggle";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAdminTab } from "../adminTabStore";
import { useReadOnly } from "../../components/ReadOnlyContext";
import { useAdminAccess } from "../../../state/adminAccessStore";
import {
  MAX_REWARD_RULES,
  TRIGGERS,
  TRIGGER_META,
  createDefaultReferralConfig,
  createRewardRule,
  describeReward,
  freezeTerms,
  inviteTeaser,
  rewardAllowedForSide,
  rewardAllowedForTrigger,
  type DiscountReward,
  type FreeMonthsReward,
  type HeldRewardView,
  type ReferralConfig,
  type ReferralStatsSummary,
  type Reward,
  type RewardKind,
  type RewardRule,
  type RewardSide,
  type RewardTrigger,
  type SparksReward,
} from "../../../core/config/referral";
import { impactBlocks, referralImpact } from "../../../core/config/referralImpact";
import type { DiscountItemType } from "../../../core/config/discountImpact";
import type { ProductDefinition } from "../../../core/config/products";
import { Grid, NumberField, OverflowItem, OverflowMenu, TabIntro, fmtMoney } from "./products/parts";
import { Chips, SwitchField } from "./campaigns/parts";
import { FormSection, FormStack, Metric, MoreOptions, Notice, ProgramBar } from "./marketing/editorKit";
import { AdminSaveBar } from "../AdminPageHeader";
import { adminConfirm } from "../ConfirmDialog";
import { cn } from "../../lib/cn";

const KIND_OPTIONS: { value: RewardKind | "none"; label: string }[] = [
  { value: "none", label: "Nothing" },
  { value: "sparks", label: "Sparks" },
  { value: "discount", label: "Discount %" },
  { value: "freeMonths", label: "Free months" },
];

const ITEM_OPTIONS: { value: DiscountItemType; label: string }[] = [
  { value: "print", label: "Printed books" },
  { value: "ebook", label: "Digital edition" },
  { value: "pack", label: "Spark packs" },
  { value: "plan", label: "Membership" },
];

/** What "changed from the default" means for the folded invite limits. */
const DEFAULT_LIMITS = createDefaultReferralConfig().limits;

const HELD_ANCHOR = "referral-held-payouts";

function defaultReward(kind: RewardKind): Reward {
  switch (kind) {
    case "sparks":
      return { kind: "sparks", sparks: 50 };
    case "discount":
      return { kind: "discount", percentOff: 15, appliesTo: ["print", "ebook", "pack", "plan"], expiresInDays: 60 };
    case "freeMonths":
      return { kind: "freeMonths", months: 1 };
  }
}

export function ReferralsTab() {
  const readOnly = useReadOnly();
  const canDangerous = useAdminAccess((s) => s.can("dangerous"));
  const stored = useAppConfigStore((s) => s.referral);
  const loadReferralConfig = useAppConfigStore((s) => s.loadReferralConfig);
  const save = useAppConfigStore((s) => s.saveReferralConfig);
  const loadStats = useAppConfigStore((s) => s.loadReferralStats);
  const voidUnaccepted = useAppConfigStore((s) => s.voidUnacceptedInvitations);
  const sparks = useAppConfigStore((s) => s.sparks);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  const shipping = useAppConfigStore((s) => s.shippingSettings);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const loadAdminProducts = useAppConfigStore((s) => s.loadAdminProducts);
  const openConfigTab = useAdminTab((s) => s.openConfigTab);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);

  const [draft, setDraft] = useState<ReferralConfig>(stored);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductDefinition[]>([]);
  // Only held.length matters here — the full funnel view lives in Analysis → Referrals.
  const [stats, setStats] = useState<ReferralStatsSummary | null>(null);
  const [voiding, setVoiding] = useState(false);

  useEffect(() => {
    let live = true;
    void loadReferralConfig()
      .then((cfg) => {
        if (!live) return;
        if (!dirty) setDraft(cfg);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Could not load referral config."))
      .finally(() => live && setLoading(false));
    void loadAdminProducts()
      .then((cfg) => live && setProducts(cfg.products))
      .catch(() => {
        /* impact panel skips print rows */
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount
  }, [loadReferralConfig, loadAdminProducts]);

  useEffect(() => {
    if (!dirty) setDraft(stored);
  }, [stored, dirty]);

  useEffect(() => {
    void loadStats()
      .then(setStats)
      .catch(() => setStats(null));
  }, [loadStats]);

  const set = (patch: Partial<ReferralConfig>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const setRule = (id: string, patch: Partial<RewardRule>) => {
    setDraft((d) => ({
      ...d,
      rules: d.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
    setDirty(true);
  };

  const impact = useMemo(
    () =>
      referralImpact({
        referral: draft,
        sparks,
        settings,
        products,
        plans,
        shipping,
      }),
    [draft, sparks, settings, products, plans, shipping],
  );
  const blockers = impactBlocks(impact);
  const terms = freezeTerms(draft);
  const held = stats?.held ?? [];
  const currency = settings.baseCurrency;

  const onSave = async () => {
    if (blockers.length > 0) {
      toast.error(blockers[0].message);
      return;
    }
    setSaving(true);
    try {
      await save(draft);
      setDirty(false);
      toast.success("Referral program saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  // Going back to the stored config is just "not dirty": the effect above
  // re-syncs the draft from the store.
  const onDiscard = () => {
    setDraft(stored);
    setDirty(false);
  };

  const onVoidUnaccepted = async () => {
    if (
      !(await adminConfirm({ message: "Void every still-unaccepted invitation? Accepted invitations stay honored. This cannot be undone.", confirmLabel: "Void", danger: true }))
    ) {
      return;
    }
    setVoiding(true);
    try {
      const n = await voidUnaccepted("voided by admin from Referrals tab");
      toast.success(n === 0 ? "No pending invitations to void." : `Voided ${n} invitation${n === 1 ? "" : "s"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not void invitations.");
    } finally {
      setVoiding(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-ink-400">Loading referral program…</p>;
  }

  const limits = draft.limits;
  const setLimit = (patch: Partial<ReferralConfig["limits"]>) => set({ limits: { ...limits, ...patch } });
  const limitsChanged = (
    ["invitesPerUserPerDay", "invitesPerUserPerMonth", "invitationExpiryDays", "linkExpiryDays"] as const
  ).filter((k) => limits[k] !== DEFAULT_LIMITS[k]).length;

  return (
    <div className="space-y-4">
      <TabIntro
        links={[
          { label: "Sparks economy", onClick: () => openConfigTab("sparks") },
          { label: "Discount planner", onClick: () => openConfigTab("discounts") },
          { label: "Invite funnel → Analysis", onClick: () => openAnalysis("referrals") },
        ]}
      />

      <ProgramBar
        name="Referrals"
        enabled={draft.enabled}
        onChange={(v) => set({ enabled: v })}
        onText="Customers can invite friends. Terms freeze onto each invitation when it's sent."
        offText="No new invitations. Invitations already accepted still pay out under their frozen terms."
        actions={
          held.length > 0 || (canDangerous && !readOnly) ? (
            <>
              {held.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    document.getElementById(HELD_ANCHOR)?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                >
                  {held.length === 1 ? "1 held payout" : `${held.length} held payouts`}
                </Button>
              )}
              {canDangerous && !readOnly && (
                <OverflowMenu>
                  {(close) => (
                    <OverflowItem
                      label="Void all unaccepted invitations…"
                      busy={voiding}
                      onSelect={() => {
                        close();
                        void onVoidUnaccepted();
                      }}
                    />
                  )}
                </OverflowMenu>
              )}
            </>
          ) : undefined
        }
      />

      {!sparks.enabled && draft.enabled && (
        <Notice
          tone="warning"
          action={
            <Button type="button" variant="secondary" size="xs" onClick={() => openConfigTab("sparks")}>
              Sparks economy
            </Button>
          }
        >
          The Sparks economy is disabled, so Spark rewards can&apos;t be granted — they&apos;ll pile up under Held
          payouts until it&apos;s back on. Turn it on before enabling referrals that grant Sparks.
        </Notice>
      )}

      {blockers.length > 0 && (
        <Notice
          tone="danger"
          title={blockers.length === 1 ? "1 issue blocks saving" : `${blockers.length} issues block saving`}
        >
          <ul className="list-inside list-disc space-y-0.5">
            {blockers.map((b, i) => (
              <li key={i}>{b.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="pt-2">
        <FormStack>
          <FormSection
            title="Rewards"
            description="Each step pays once per invitation, when its moment happens."
            help="Pre-payment moments (accepted, verified, first book) can only award discounts — otherwise throwaway accounts farm the program. Free months are inviter-only and require an active membership."
            action={
              readOnly ? undefined : (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus aria-hidden className="size-4" />}
                  disabled={draft.rules.length >= MAX_REWARD_RULES}
                  onClick={() => set({ rules: [...draft.rules, createRewardRule()] })}
                >
                  Add step
                </Button>
              )
            }
          >
            {draft.rules.map((rule, i) => (
              <RuleEditor
                key={rule.id}
                index={i}
                rule={rule}
                currency={currency}
                onChange={(patch) => setRule(rule.id, patch)}
                onRemove={() => {
                  set({ rules: draft.rules.filter((r) => r.id !== rule.id) });
                }}
              />
            ))}
            {draft.rules.length === 0 && (
              <Notice tone="warning">No rules yet — add one to define what both sides earn.</Notice>
            )}
          </FormSection>

          <FormSection
            title="Who's eligible"
            help="The strongest anti-farming switch is requiring the sender to have paid at least once."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <SwitchField
                checked={draft.eligibility.senderMustBeVerified}
                onChange={(v) => set({ eligibility: { ...draft.eligibility, senderMustBeVerified: v } })}
                label="Sender must verify email"
                hint="Unverified accounts can't send invitations — their personal link still works."
              />
              <SwitchField
                checked={draft.eligibility.senderMustHavePurchased}
                onChange={(v) => set({ eligibility: { ...draft.eligibility, senderMustHavePurchased: v } })}
                label="Sender must have purchased"
                hint="Only paying customers may invite. The strongest anti-farming gate, at the cost of reach."
              />
            </div>
          </FormSection>

          <FormSection
            title="Limits & budget"
            help="Caps and clocks that keep the liability bounded. The daily budget pauses payouts and alerts when crossed."
          >
            <Grid cols={2}>
              <NumberField
                label={`Daily payout budget (${currency})`}
                value={limits.dailyBudgetAmount}
                step="10"
                suffix={currency}
                hint="Past it, payouts wait for a human."
                onChange={(n) => setLimit({ dailyBudgetAmount: Math.max(0, n) })}
              />
              <NumberField
                label="Max rewarded referrals per person"
                value={limits.maxRewardedReferralsPerUser}
                step="1"
                hint="Past it, rewards are held for review."
                onChange={(n) => setLimit({ maxRewardedReferralsPerUser: Math.max(1, n) })}
              />
            </Grid>
            <MoreOptions
              label="Invite limits & expiry"
              description="Invites per day and month, how long invites and share links stay valid"
              activeCount={limitsChanged}
            >
              <Grid cols={2}>
                <NumberField
                  label="Invites per person per day"
                  value={limits.invitesPerUserPerDay}
                  step="1"
                  onChange={(n) => setLimit({ invitesPerUserPerDay: Math.max(1, n) })}
                />
                <NumberField
                  label="Invites per person per month"
                  value={limits.invitesPerUserPerMonth}
                  step="1"
                  onChange={(n) => setLimit({ invitesPerUserPerMonth: Math.max(1, n) })}
                />
                <NumberField
                  label="Email invite expires after (days)"
                  value={limits.invitationExpiryDays}
                  step="1"
                  onChange={(n) => setLimit({ invitationExpiryDays: Math.max(1, n) })}
                />
                <NumberField
                  label="Share link expires after (days)"
                  value={limits.linkExpiryDays}
                  step="1"
                  onChange={(n) => setLimit({ linkExpiryDays: Math.max(1, n) })}
                />
              </Grid>
            </MoreOptions>
          </FormSection>

          <FormSection
            title="What people see"
            help="Headline and subline on the invite screen. The benefit line itself is derived from the rules above so the promise can't drift from the payout."
          >
            <Field label="Headline">
              <Input
                value={draft.presentation.headline}
                maxLength={120}
                onChange={(e) => set({ presentation: { ...draft.presentation, headline: e.target.value } })}
              />
            </Field>
            <Field label="Subline">
              <Textarea
                value={draft.presentation.subline}
                maxLength={300}
                rows={2}
                onChange={(e) => set({ presentation: { ...draft.presentation, subline: e.target.value } })}
              />
            </Field>
            <div className="rounded-2xl border border-brand-100 bg-brand-50/40 px-4 py-3">
              <p className="text-xs font-medium text-brand-700">Customer sees</p>
              <p className="mt-1 text-sm font-medium text-ink-900">{inviteTeaser(terms)}</p>
              {(terms.referrerSummary || terms.referredSummary) && (
                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-ink-500">Their friend gets</dt>
                    <dd className="text-ink-800">{terms.referredSummary || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-500">They get</dt>
                    <dd className="text-ink-800">{terms.referrerSummary || "—"}</dd>
                  </div>
                </dl>
              )}
            </div>
          </FormSection>

          <ImpactPanel impact={impact} baseCurrency={currency} />

          {held.length > 0 && (
            <HeldRewardsPanel
              id={HELD_ANCHOR}
              held={held}
              baseCurrency={currency}
              onResolved={() => void loadStats().then(setStats).catch(() => {})}
            />
          )}
        </FormStack>
      </div>

      <AdminSaveBar
        dirty={dirty}
        saving={saving}
        saveLabel="Save referral program"
        saveDisabled={blockers.length > 0}
        saveTitle={blockers[0]?.message}
        status={
          blockers.length > 0
            ? `Can't save: ${blockers.length === 1 ? "1 blocking issue" : `${blockers.length} blocking issues`} (see top of page)`
            : undefined
        }
        onSave={() => void onSave()}
        onDiscard={onDiscard}
      />
    </div>
  );
}

// ---- Rule editor ------------------------------------------------------------

/** One step of the ladder, read as a sentence: When …, the inviter gets …, their friend gets …, only if …. */
function RuleEditor({
  rule,
  index,
  currency,
  onChange,
  onRemove,
}: {
  rule: RewardRule;
  index: number;
  currency: string;
  onChange: (patch: Partial<RewardRule>) => void;
  onRemove: () => void;
}) {
  const readOnly = useReadOnly();
  const meta = TRIGGER_META[rule.trigger];
  const title = `Step ${index + 1}`;
  const purchaseLike =
    rule.trigger === "first_purchase" ||
    rule.trigger === "subscription_started" ||
    rule.trigger === "subscription_renewed";
  return (
    <article
      aria-label={title}
      className={cn("rounded-2xl border border-ink-100 bg-white p-4 shadow-2xs", !rule.enabled && "bg-ink-50/40")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <h4 className="text-sm font-semibold text-ink-900">{title}</h4>
          <Toggle checked={rule.enabled} onChange={(v) => onChange({ enabled: v })} label={`${title} enabled`} />
          <span className="text-xs text-ink-500">{rule.enabled ? "On" : "Paused — never pays"}</span>
        </div>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`Remove ${title.toLowerCase()}`}
            title="Remove rule"
            className="w-8 px-0 pointer-coarse:w-11 pointer-coarse:px-0"
            onClick={onRemove}
          >
            <Trash2 aria-hidden className="size-4" />
          </Button>
        )}
      </div>

      <div className="mt-4 space-y-5">
        <Clause word="When">
          <Select
            aria-label="When this happens"
            value={rule.trigger}
            options={TRIGGERS.map((t) => ({ value: t.id, label: t.label }))}
            onChange={(e) => {
              const trigger = e.target.value as RewardTrigger;
              // Drop rewards the new trigger can't issue.
              const scrub = (reward: Reward | null, side: RewardSide): Reward | null => {
                if (!reward) return null;
                if (!rewardAllowedForTrigger(trigger, reward.kind)) return null;
                if (!rewardAllowedForSide(side, reward.kind)) return null;
                return reward;
              };
              onChange({
                trigger,
                referrer: scrub(rule.referrer, "referrer"),
                referred: scrub(rule.referred, "referred"),
              });
            }}
            className="min-w-56"
          />
          <p className="text-xs leading-relaxed text-ink-500">{meta.description}</p>
          {meta.prePayment && (
            <Notice tone="warning">
              Pre-payment trigger — only discounts are allowed (no Sparks or free months).
            </Notice>
          )}
        </Clause>

        <Clause word="Then">
          <Grid cols={2}>
            <SideRewardEditor
              label="The inviter gets"
              side="referrer"
              trigger={rule.trigger}
              reward={rule.referrer}
              onChange={(reward) =>
                onChange({
                  referrer: reward,
                  // Free months are only ever safe for someone already paying us, and
                  // the impact engine refuses to save without that gate — so picking
                  // the reward turns it on rather than leaving an unsavable rule.
                  ...(reward?.kind === "freeMonths"
                    ? { conditions: { ...rule.conditions, referrerMustBeSubscriber: true } }
                    : {}),
                })
              }
            />
            <SideRewardEditor
              label="Their friend gets"
              side="referred"
              trigger={rule.trigger}
              reward={rule.referred}
              onChange={(reward) => onChange({ referred: reward })}
            />
          </Grid>
        </Clause>

        <Clause word="Only if">
          {(purchaseLike || rule.trigger === "subscription_renewed") && (
            <div className="flex flex-wrap gap-3">
              {purchaseLike && (
                <NumberField
                  label={`Min purchase amount (${currency})`}
                  value={rule.conditions.minPurchaseAmount}
                  step="1"
                  className="w-56"
                  onChange={(n) =>
                    onChange({ conditions: { ...rule.conditions, minPurchaseAmount: Math.max(0, n) } })
                  }
                />
              )}
              {rule.trigger === "subscription_renewed" && (
                <NumberField
                  label="Which invoice #"
                  value={rule.conditions.nthInvoice}
                  step="1"
                  className="w-40"
                  onChange={(n) =>
                    onChange({ conditions: { ...rule.conditions, nthInvoice: Math.max(2, Math.round(n)) } })
                  }
                />
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <SwitchField
              checked={rule.conditions.referredMustBeVerified}
              onChange={(v) => onChange({ conditions: { ...rule.conditions, referredMustBeVerified: v } })}
              label="Friend has verified their email"
              hint="Hold this rule's payout until the invited person has confirmed their email."
            />
            <SwitchField
              checked={rule.conditions.referrerMustBeSubscriber}
              onChange={(v) => onChange({ conditions: { ...rule.conditions, referrerMustBeSubscriber: v } })}
              label="Inviter is a member"
              disabled={rule.referrer?.kind === "freeMonths"}
              hint={
                rule.referrer?.kind === "freeMonths"
                  ? "Required for free months — there's no invoice to discount otherwise."
                  : "Only pay the inviter while they have an active membership."
              }
            />
          </div>
        </Clause>
      </div>
    </article>
  );
}

/** One clause of the step sentence: the keyword in a gutter, its settings beside it. */
function Clause({ word, children }: { word: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-2 sm:grid-cols-[3.5rem_minmax(0,1fr)]">
      <p className="pt-2.5 text-sm font-semibold text-brand-700">{word}</p>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

function SideRewardEditor({
  label,
  side,
  trigger,
  reward,
  onChange,
}: {
  label: string;
  side: RewardSide;
  trigger: RewardTrigger;
  reward: Reward | null;
  onChange: (reward: Reward | null) => void;
}) {
  const kind = (reward?.kind ?? "none") as RewardKind | "none";
  const allowed = KIND_OPTIONS.filter(
    (o) =>
      o.value === "none" ||
      (rewardAllowedForTrigger(trigger, o.value) && rewardAllowedForSide(side, o.value)),
  );

  return (
    <div className="space-y-3">
      <Field label={label}>
        <Select
          value={kind}
          options={allowed}
          onChange={(e) => {
            const next = e.target.value as RewardKind | "none";
            onChange(next === "none" ? null : defaultReward(next));
          }}
        />
      </Field>
      {reward?.kind === "sparks" && (
        <NumberField
          label="Sparks"
          value={(reward as SparksReward).sparks}
          step="10"
          suffix="✦"
          onChange={(n) => onChange({ kind: "sparks", sparks: Math.max(0, n) })}
        />
      )}
      {reward?.kind === "discount" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Percent off"
              value={(reward as DiscountReward).percentOff}
              step="1"
              suffix="%"
              onChange={(n) =>
                onChange({
                  ...(reward as DiscountReward),
                  percentOff: Math.min(100, Math.max(1, n)),
                })
              }
            />
            <NumberField
              label="Expires in (days)"
              value={(reward as DiscountReward).expiresInDays}
              step="1"
              onChange={(n) =>
                onChange({
                  ...(reward as DiscountReward),
                  expiresInDays: Math.max(1, Math.round(n)),
                })
              }
            />
          </div>
          <Field label="Redeemable against">
            {/* Chips refuses to empty, which is what a discount target needs. */}
            <Chips
              options={ITEM_OPTIONS}
              selected={(reward as DiscountReward).appliesTo}
              onChange={(appliesTo) =>
                onChange({ ...(reward as DiscountReward), appliesTo: appliesTo as DiscountItemType[] })
              }
            />
          </Field>
        </>
      )}
      {reward?.kind === "freeMonths" && (
        <NumberField
          label="Months"
          value={(reward as FreeMonthsReward).months}
          step="1"
          onChange={(n) => onChange({ kind: "freeMonths", months: Math.min(12, Math.max(1, Math.round(n))) })}
        />
      )}
      {reward && <p className="text-xs text-ink-500">{describeReward(reward, { plain: true })}</p>}
    </div>
  );
}

// ---- Impact -----------------------------------------------------------------

function ImpactPanel({
  impact,
  baseCurrency,
}: {
  impact: ReturnType<typeof referralImpact>;
  baseCurrency: string;
}) {
  // Blocking issues first: they're the ones that stop the save.
  const warnings = [...impact.warnings].sort(
    (a, b) => Number(b.severity === "block") - Number(a.severity === "block"),
  );
  return (
    <FormSection
      title="Business impact"
      description="Worst-case cost of one fully completed referral — every enabled step, both sides."
      help="Uses the same economics engines as plans and the discount planner. It updates as you edit."
    >
      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w, i) => (
            <Notice
              key={`${w.severity}-${i}`}
              tone={w.severity === "block" ? "danger" : "warning"}
              title={w.severity === "block" ? "Blocks saving" : undefined}
            >
              {w.message}
            </Notice>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Per completed referral" value={fmtMoney(impact.perReferralCost, baseCurrency)} />
        <Metric label="Inviter side" value={fmtMoney(impact.referrerCost, baseCurrency)} />
        <Metric label="Friend side" value={fmtMoney(impact.referredCost, baseCurrency)} />
        <Metric
          label="Max per person (lifetime)"
          value={fmtMoney(impact.maxPerUserCost, baseCurrency)}
          hint={
            impact.referralsPerDailyBudget > 0
              ? `${impact.referralsPerDailyBudget} fit in today's budget`
              : undefined
          }
        />
      </div>

      {impact.payback && (
        <p className="text-sm text-ink-600">
          Payback: a referred customer must buy ~{impact.payback.salesPerReferral}× of your best sale (
          {impact.payback.itemLabel}, {fmtMoney(impact.payback.netProfit, baseCurrency)} net) before the referral
          pays for itself.
        </p>
      )}

      {impact.rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-ink-100">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Worst-case cost per step and side</caption>
            <thead className="bg-ink-50 text-xs text-ink-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Trigger</th>
                <th scope="col" className="px-3 py-2 font-medium">Side</th>
                <th scope="col" className="px-3 py-2 font-medium">Reward</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Worst-case cost</th>
                <th scope="col" className="px-3 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {impact.rows.map((row) => (
                <tr key={`${row.ruleId}-${row.side}`} className="border-t border-ink-100 align-top">
                  <td className="px-3 py-2 text-ink-700">{row.triggerLabel}</td>
                  <td className="px-3 py-2 text-ink-600">{row.side === "referrer" ? "Inviter" : "Friend"}</td>
                  <td className="px-3 py-2 text-ink-700">{row.description}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-800">
                    {fmtMoney(row.cost, baseCurrency)}
                  </td>
                  <td className="px-3 py-2 text-xs text-ink-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </FormSection>
  );
}

// ---- Held payouts -----------------------------------------------------------

/**
 * The decision queue. A reward the lifetime cap or the daily budget stopped is
 * waiting on a human, and so is one that couldn't be delivered (a free month for
 * a membership that has since been cancelled) — this is where both get resolved.
 */
function HeldRewardsPanel({
  id,
  held,
  baseCurrency,
  onResolved,
}: {
  id?: string;
  held: HeldRewardView[];
  baseCurrency: string;
  onResolved: () => void;
}) {
  const resolveHeld = useAppConfigStore((s) => s.resolveHeldReward);
  const canDangerous = useAdminAccess((s) => s.can("dangerous"));
  const [busy, setBusy] = useState<string | null>(null);

  if (held.length === 0) return null;

  const act = async (rowId: string, verdict: "release" | "decline") => {
    if (
      verdict === "decline" &&
      !(await adminConfirm({ message: "Decline this reward? It will never be paid. This cannot be undone.", confirmLabel: "Decline", danger: true }))
    ) {
      return;
    }
    setBusy(rowId);
    try {
      await resolveHeld(rowId, verdict);
      toast.success(verdict === "release" ? "Reward paid out." : "Reward declined.");
      onResolved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update this reward.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      id={id}
      aria-labelledby={id ? `${id}-title` : undefined}
      className="scroll-mt-4 space-y-3 rounded-2xl border border-accent-200 bg-accent-50/50 p-4"
    >
      <div className="flex items-center gap-1.5">
        <h3 id={id ? `${id}-title` : undefined} className="text-sm font-semibold text-ink-900">
          {held.length === 1 ? "1 held payout is waiting for you" : `${held.length} held payouts are waiting for you`}
        </h3>
        <InfoHint title="Held payouts">
          Rewards stopped by the lifetime cap, the daily budget, or a failed delivery. Releasing pays regardless of
          the limit that held it — the limits exist to make you look, not to decide for you.
        </InfoHint>
      </div>
      <ul className="divide-y divide-accent-100 overflow-hidden rounded-xl border border-accent-100 bg-white">
        {held.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink-800">
                <span className="font-semibold">{row.summary}</span> to the {row.side}{" "}
                <span className="text-ink-500">({row.email ?? row.uid.slice(0, 8)})</span>
              </p>
              <p className="text-xs text-ink-500">
                {row.unlocks} · <span className="tabular-nums">{fmtMoney(row.cost, baseCurrency)}</span> ·{" "}
                {new Date(row.at).toLocaleDateString()}
              </p>
              {row.note && <p className="mt-0.5 text-xs text-accent-900">{row.note}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canDangerous ? (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="dark"
                    loading={busy === row.id}
                    onClick={() => void act(row.id, "release")}
                  >
                    Pay out
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busy === row.id}
                    onClick={() => void act(row.id, "decline")}
                  >
                    Decline
                  </Button>
                </>
              ) : (
                <span className="text-xs text-ink-500">Owner action</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
