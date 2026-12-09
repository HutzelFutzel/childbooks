"use client";

/**
 * The rule editor: one trigger, an AND-list of conditions, one effect.
 *
 * The shape of this UI is the shape of the data model, on purpose. A rule is
 * disjunctive normal form — one moment, a flat list of gates, one thing that
 * happens — so it renders as a sentence read top to bottom ("When … If … and …
 * Then … Limit …"), and "OR" is a second rule rather than a nested widget. An admin who can read the sentence
 * under the rule understands the rule; there's nowhere for a contradiction to
 * hide.
 *
 * Two behaviours are worth knowing about:
 *
 *   - Changing the trigger SCRUBS whatever the new trigger can't carry (an item
 *     type on a signup, a price break on a purchase). The alternative — leaving
 *     an ignored condition visible — reads as a restriction that silently doesn't
 *     apply, which is how a campaign pays out more widely than its author thinks.
 *   - The approval switch is forced on wherever `ruleNeedsApproval` says so and
 *     rendered disabled with the reason, rather than being hidden. An operator
 *     needs to know the payout will wait for them.
 */
import type { ReactNode } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "../../../components/Button";
import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import {
  CONDITION_KINDS,
  CONDITION_LABELS,
  EFFECT_KINDS,
  EFFECT_LABELS,
  TRIGGERS,
  TRIGGER_META,
  conditionAllowedForTrigger,
  createCondition,
  createEffect,
  describeCondition,
  effectAllowedForTrigger,
  ruleNeedsApproval,
  summarizeRule,
  type ActionPricingEffect,
  type CampaignEffect,
  type CampaignRule,
  type CampaignTrigger,
  type EffectKind,
  type PurchaseDiscountEffect,
  type RuleCondition,
  type RuleConditionKind,
  type SparksEffect,
  type SpendRefundEffect,
} from "../../../../core/config/campaigns";
import {
  BUYER_ROLES,
  BUYER_ROLE_LABELS,
  type BuyerRole,
} from "../../../../core/config/buyerRoles";
import { DISCOUNT_ITEM_LABELS, type DiscountItemType } from "../../../../core/config/discountImpact";
import {
  DEFAULT_IMAGE_TIER_LABELS,
  IMAGE_TIERS,
  type ImageTier,
} from "../../../../core/config/modelConfig";
import { IMAGE_ACTIONS } from "../../../../core/ai/actions";
import { cn } from "../../../lib/cn";
import { Grid, NumberField } from "../products/parts";
import { MoreOptions, Notice } from "../marketing/editorKit";
import { Chips, SwitchField } from "./parts";

const ITEM_OPTIONS = (["print", "ebook", "pack", "plan"] as DiscountItemType[]).map((value) => ({
  value,
  label: DISCOUNT_ITEM_LABELS[value],
}));

const IMAGE_ACTION_OPTIONS = IMAGE_ACTIONS.map((a) => ({ value: a.id as string, label: a.label }));

function useImageTierOptions() {
  return IMAGE_TIERS.map((value) => ({ value, label: DEFAULT_IMAGE_TIER_LABELS[value] }));
}

export function CampaignRuleEditor({
  rule,
  onChange,
  onRemove,
  currency,
  index,
}: {
  rule: CampaignRule;
  onChange: (rule: CampaignRule) => void;
  onRemove: () => void;
  currency: string;
  /** 0-based position, for the "Rule 1" heading. */
  index?: number;
}) {
  const readOnly = useReadOnly();
  const meta = TRIGGER_META[rule.trigger];
  const approvalForced = ruleNeedsApproval(rule.trigger, rule.effect.kind);
  const effectOptions = EFFECT_KINDS.filter((kind) => effectAllowedForTrigger(rule.trigger, kind)).map(
    (kind) => ({ value: kind, label: EFFECT_LABELS[kind] }),
  );
  const availableConditions = CONDITION_KINDS.filter(
    (kind) => conditionAllowedForTrigger(rule.trigger, kind) && !rule.conditions.some((c) => c.kind === kind),
  );
  const title = index === undefined ? "Rule" : `Rule ${index + 1}`;

  /**
   * Edits are applied verbatim, deliberately. Running the config normalizer on
   * every keystroke would rewrite a half-typed value — clearing a percentage to
   * type a new one would drop the whole effect — so the draft is allowed to be
   * temporarily incoherent and the impact panel says what's wrong. Normalization
   * happens once, on save.
   *
   * Approval is the exception: it's re-derived on every edit, because whether a
   * payout can be automatic depends on the trigger and effect the admin just
   * picked, and a stale `false` there is the one mistake that costs money.
   */
  const patch = (next: Partial<CampaignRule>) => {
    const merged = { ...rule, ...next };
    return onChange({
      ...merged,
      requiresApproval: merged.requiresApproval || ruleNeedsApproval(merged.trigger, merged.effect.kind),
    });
  };

  return (
    <article
      aria-label={title}
      className={cn(
        "rounded-2xl border border-ink-100 bg-white p-4 shadow-2xs",
        !rule.enabled && "bg-ink-50/40",
      )}
    >
      {/* ---- Header: name, on/off, remove ---- */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <h4 className="text-sm font-semibold text-ink-900">{title}</h4>
          <Toggle checked={rule.enabled} onChange={(v) => patch({ enabled: v })} label={`${title} enabled`} />
          <span className="text-xs text-ink-500">{rule.enabled ? "On" : "Paused — never fires"}</span>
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

      {/* ---- The sentence: When … If … Then … ---- */}
      <div className="mt-4 space-y-5">
        <Clause word="When">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              aria-label="When this happens"
              value={rule.trigger}
              options={TRIGGERS.map((t) => ({ value: t.id, label: t.label }))}
              onChange={(e) => {
                const trigger = e.target.value as CampaignTrigger;
                patch({
                  trigger,
                  // Drop what the new trigger can't evaluate or can't deliver.
                  conditions: rule.conditions.filter((c) => conditionAllowedForTrigger(trigger, c.kind)),
                  effect: effectAllowedForTrigger(trigger, rule.effect.kind)
                    ? rule.effect
                    : createEffect(
                        EFFECT_KINDS.find((k) => effectAllowedForTrigger(trigger, k)) ?? "purchaseDiscount",
                      ),
                });
              }}
              className="min-w-56"
            />
            {meta.scheduled && (
              <NumberField
                label="Days after the event"
                value={rule.afterDays}
                step="1"
                min={1}
                className="w-40"
                onChange={(n) => patch({ afterDays: Math.max(1, Math.round(n)) })}
              />
            )}
          </div>
          <p className="text-xs leading-relaxed text-ink-500">{meta.description}</p>
        </Clause>

        {/* Conditions are ANDed. OR is a second rule. */}
        <Clause word="If">
          {rule.conditions.length === 0 && (
            <p className="text-sm text-ink-500">Always — no extra conditions.</p>
          )}
          {rule.conditions.map((condition, i) => (
            <div key={`${condition.kind}-${i}`} className="space-y-3">
              {i > 0 && <p className="text-xs font-semibold text-ink-400">and</p>}
              <ConditionRow
                condition={condition}
                currency={currency}
                onChange={(next) => patch({ conditions: rule.conditions.map((c, j) => (j === i ? next : c)) })}
                onRemove={() => patch({ conditions: rule.conditions.filter((_, j) => j !== i) })}
              />
            </div>
          ))}
          {availableConditions.length > 0 && !readOnly && (
            <Select
              aria-label="Add a condition"
              value=""
              options={[
                { value: "", label: rule.conditions.length === 0 ? "+ Add a condition…" : "+ And…" },
                ...availableConditions.map((kind) => ({ value: kind, label: CONDITION_LABELS[kind] })),
              ]}
              onChange={(e) => {
                const kind = e.target.value as RuleConditionKind;
                if (!kind) return;
                patch({ conditions: [...rule.conditions, createCondition(kind)] });
              }}
              className="w-56"
            />
          )}
        </Clause>

        <Clause word="Then">
          <Select
            aria-label="What they get"
            value={rule.effect.kind}
            options={effectOptions}
            onChange={(e) => patch({ effect: createEffect(e.target.value as EffectKind) })}
            className="w-64"
          />
          <EffectEditor effect={rule.effect} onChange={(effect) => patch({ effect })} currency={currency} />
        </Clause>

        <Clause word="Limit">
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField
              label="Times per account"
              value={rule.maxPerAccount}
              step="1"
              onChange={(n) => patch({ maxPerAccount: Math.max(0, Math.round(n)) })}
              hint={rule.maxPerAccount === 0 ? "0 means unlimited — the exposure has no ceiling." : undefined}
            />
            <SwitchField
              checked={rule.requiresApproval}
              onChange={(v) => patch({ requiresApproval: v })}
              disabled={approvalForced}
              label="Hold for approval"
              hint={
                approvalForced
                  ? rule.trigger === "feedback_submitted"
                    ? "Required: nothing can judge whether feedback was useful."
                    : `Required: "${meta.label}" happens before any money has moved, so an automatic payout can be farmed.`
                  : "Queue each payout for a human instead of delivering it."
              }
            />
          </div>
        </Clause>
      </div>

      {/* ---- Read back ---- */}
      <p className="mt-4 rounded-xl bg-ink-50 px-3 py-2 text-sm leading-relaxed text-ink-700">
        <span className="font-medium text-ink-500">In short: </span>
        {summarizeRule(rule)}
        {rule.conditions.length > 0 && (
          <>
            {" — "}
            {rule.conditions.map(describeCondition).filter(Boolean).join(", ")}
          </>
        )}
        .
      </p>
    </article>
  );
}

/** One clause of the rule sentence: the keyword in a gutter, its settings beside it. */
function Clause({ word, children }: { word: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-2 sm:grid-cols-[3.5rem_minmax(0,1fr)]">
      <p className="pt-2.5 text-sm font-semibold text-brand-700">{word}</p>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

// ---- Conditions -------------------------------------------------------------

function ConditionRow({
  condition,
  onChange,
  onRemove,
  currency,
}: {
  condition: RuleCondition;
  onChange: (condition: RuleCondition) => void;
  onRemove: () => void;
  currency: string;
}) {
  const readOnly = useReadOnly();
  const label = CONDITION_LABELS[condition.kind];
  return (
    <div className="flex items-start gap-2 border-l-2 border-brand-100 pl-3">
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium text-ink-800">{label}</p>
        <ConditionFields condition={condition} onChange={onChange} currency={currency} />
      </div>
      {!readOnly && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`Remove condition: ${label}`}
          title="Remove condition"
          className="w-8 px-0 pointer-coarse:w-11 pointer-coarse:px-0"
          onClick={onRemove}
        >
          <X aria-hidden className="size-4" />
        </Button>
      )}
    </div>
  );
}

function ConditionFields({
  condition,
  onChange,
  currency,
}: {
  condition: RuleCondition;
  onChange: (condition: RuleCondition) => void;
  currency: string;
}) {
  switch (condition.kind) {
    case "itemType":
      return (
        <Chips
          options={ITEM_OPTIONS}
          selected={condition.items}
          onChange={(items) => onChange({ ...condition, items: items as DiscountItemType[] })}
          emptyHint="Nothing selected — this rule can never fire."
        />
      );
    case "firstPurchase":
    case "isSubscriber":
      return (
        <Select
          value={condition.value ? "yes" : "no"}
          options={
            condition.kind === "firstPurchase"
              ? [
                  { value: "yes", label: "Only their first purchase" },
                  { value: "no", label: "Only a repeat purchase" },
                ]
              : [
                  { value: "yes", label: "Only active members" },
                  { value: "no", label: "Only non-members" },
                ]
          }
          onChange={(e) => onChange({ ...condition, value: e.target.value === "yes" })}
          aria-label={CONDITION_LABELS[condition.kind]}
          className="w-56"
        />
      );
    case "minAmount":
      return (
        <NumberField
          label={`Minimum order (${currency})`}
          value={condition.amount}
          step="1"
          className="w-48"
          onChange={(amount) => onChange({ ...condition, amount: Math.max(0, amount) })}
        />
      );
    case "emailVerified":
      return <p className="text-xs text-ink-500">No settings — the account&apos;s email must be confirmed.</p>;
    case "accountAge":
      return (
        <Grid cols={2}>
          <NumberField
            label="At least (days old)"
            value={condition.minDays}
            step="1"
            onChange={(minDays) => onChange({ ...condition, minDays: Math.max(0, Math.round(minDays)) })}
          />
          <NumberField
            label="At most (days old)"
            value={condition.maxDays}
            step="1"
            hint="0 means no upper bound."
            onChange={(maxDays) => onChange({ ...condition, maxDays: Math.max(0, Math.round(maxDays)) })}
          />
        </Grid>
      );
    case "hasPlan":
      return (
        <CommaList
          label="Plan ids"
          value={condition.planIds}
          placeholder="studio, family"
          onChange={(planIds) => onChange({ ...condition, planIds })}
        />
      );
    case "country":
      return (
        <CommaList
          label="Countries (ISO-2)"
          value={condition.countries}
          placeholder="US, GB, DE"
          onChange={(countries) =>
            onChange({ ...condition, countries: countries.map((c) => c.toUpperCase().slice(0, 2)) })
          }
        />
      );
    case "arrivedVia":
      return (
        <CommaList
          label="Arrived via"
          value={condition.tokens}
          placeholder="qr:berlin-window, qr"
          hint="A full source (qr:berlin-window) or a whole kind (qr). Comma-separated; empty means no restriction."
          onChange={(tokens) => onChange({ ...condition, tokens })}
        />
      );
    case "productId":
      return (
        <CommaList
          label="Product ids"
          value={condition.productIds}
          placeholder="square-hardcover-8x8"
          onChange={(productIds) => onChange({ ...condition, productIds })}
        />
      );
    case "nthInvoice":
      return (
        <NumberField
          label="From invoice number"
          value={condition.min}
          step="1"
          min={2}
          className="w-48"
          hint="2 is the first renewal."
          onChange={(min) => onChange({ ...condition, min: Math.max(2, Math.round(min)) })}
        />
      );
    case "surveyId":
      return (
        <Field label="Survey id" className="w-64">
          <Input
            value={condition.surveyId}
            placeholder="onboarding"
            onChange={(e) => onChange({ ...condition, surveyId: e.target.value.slice(0, 64) })}
          />
        </Field>
      );
    case "minSparksSpent":
      return (
        <NumberField
          label="Sparks already spent"
          value={condition.sparks}
          step="10"
          suffix="✦"
          className="w-48"
          onChange={(sparks) => onChange({ ...condition, sparks: Math.max(0, Math.round(sparks)) })}
        />
      );
    case "buyerRole":
      return (
        <div className="space-y-2">
          <Chips
            options={BUYER_ROLES.map((value) => ({ value, label: BUYER_ROLE_LABELS[value] }))}
            selected={condition.roles}
            onChange={(roles) => onChange({ ...condition, roles: roles as BuyerRole[] })}
            emptyHint="Nothing selected — this condition does nothing."
          />
          <Select
            value={condition.mode}
            options={[
              { value: "latest", label: "Who they're buying for now" },
              { value: "ever", label: "Anyone who has ever bought for them" },
            ]}
            onChange={(e) =>
              onChange({ ...condition, mode: e.target.value as "latest" | "ever" })
            }
            aria-label="Which answer counts"
            className="w-72"
          />
          {/* The distinction that makes the survey series worth collecting: "now"
              targets the order in front of them, "ever" targets a durable fact about
              the person. "Ever a parent" is what makes "a parent buying a gift"
              addressable at all. */}
          <p className="text-xs leading-relaxed text-ink-500">
            {condition.mode === "ever"
              ? "Sticky: someone who once bought for their own child still matches three orders later, when the book is a gift."
              : "Their most recent answer only. Nobody matches until they've answered a question that identifies a buyer."}
          </p>
        </div>
      );
    case "surveyAnswer":
      return (
        <div className="space-y-2">
          <Grid cols={2}>
            <Field label="Survey id">
              <Input
                value={condition.surveyId}
                placeholder="profile"
                onChange={(e) => onChange({ ...condition, surveyId: e.target.value.slice(0, 64) })}
              />
            </Field>
            <Field label="Question id">
              <Input
                value={condition.questionId}
                placeholder="occasion"
                onChange={(e) => onChange({ ...condition, questionId: e.target.value.slice(0, 64) })}
              />
            </Field>
          </Grid>
          <CommaList
            label="Any of these option ids"
            value={condition.optionIds}
            placeholder="birthday, new_baby"
            onChange={(optionIds) => onChange({ ...condition, optionIds })}
          />
          {/* Ids, not labels, and the copy says so: rewording an option is routine,
              and if this matched on labels a live campaign's audience would silently
              empty out the moment somebody fixed a typo. */}
          <p className="text-xs leading-relaxed text-ink-500">
            Ids as configured under Marketing → Surveys, not the wording the
            customer reads. Matches anyone who has ever given one of these answers.
          </p>
        </div>
      );
  }
}

/** A comma-separated list field, for the id/country lists that have no picker. */
function CommaList({
  label,
  value,
  placeholder,
  hint = "Comma-separated. Empty means no restriction.",
  onChange,
}: {
  label: string;
  value: string[];
  placeholder?: string;
  hint?: string;
  onChange: (value: string[]) => void;
}) {
  return (
    <Field label={label} hint={hint}>
      <Input
        value={value.join(", ")}
        placeholder={placeholder}
        onChange={(e) =>
          onChange(
            e.target.value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          )
        }
      />
    </Field>
  );
}

// ---- Effects ----------------------------------------------------------------

function EffectEditor({
  effect,
  onChange,
  currency,
}: {
  effect: CampaignEffect;
  onChange: (effect: CampaignEffect) => void;
  currency: string;
}) {
  switch (effect.kind) {
    case "sparks":
      return <SparksEffectEditor effect={effect} onChange={onChange} />;
    case "spendRefund":
      return <RefundEffectEditor effect={effect} onChange={onChange} currency={currency} />;
    case "actionPricing":
      return <PricingEffectEditor effect={effect} onChange={onChange} />;
    case "purchaseDiscount":
      return <DiscountEffectEditor effect={effect} onChange={onChange} />;
  }
}

function SparksEffectEditor({
  effect,
  onChange,
}: {
  effect: SparksEffect;
  onChange: (effect: CampaignEffect) => void;
}) {
  return (
    <Grid cols={2}>
      <NumberField
        label="Sparks"
        value={effect.sparks}
        step="10"
        suffix="✦"
        onChange={(sparks) => onChange({ ...effect, sparks: Math.max(0, Math.round(sparks)) })}
      />
      <NumberField
        label="Valid for (days)"
        value={effect.expiresInDays}
        step="30"
        hint={
          effect.expiresInDays === 0
            ? "0 means they never expire — an open-ended liability."
            : "Promotional Sparks expire so the exposure ends with the campaign."
        }
        onChange={(expiresInDays) => onChange({ ...effect, expiresInDays: Math.max(0, Math.round(expiresInDays)) })}
      />
    </Grid>
  );
}

function RefundEffectEditor({
  effect,
  onChange,
  currency,
}: {
  effect: SpendRefundEffect;
  onChange: (effect: CampaignEffect) => void;
  currency: string;
}) {
  const tierOptions = useImageTierOptions();
  const scope = (patch: Partial<SpendRefundEffect["scope"]>) =>
    onChange({ ...effect, scope: { ...effect.scope, ...patch } });

  // Everything past the share and its two ceilings is fine-tuning. It's folded,
  // and the fold counts what differs from a new refund rule's defaults, so a
  // widened scope ("every Spark they spent") is never invisible.
  const tuned = [
    effect.minRefundSparks > 0,
    effect.minRefundMode !== "skip",
    effect.scope.funding !== "purchased",
    effect.scope.projects !== "purchasedProject",
    effect.scope.actions.length > 0,
    effect.scope.tiers.length > 0,
    effect.scope.sinceEnrollment,
  ].filter(Boolean).length;

  return (
    <div className="space-y-4">
      <Grid cols={3}>
        <NumberField
          label="Share to return"
          value={effect.percent}
          step="5"
          suffix="%"
          onChange={(percent) => onChange({ ...effect, percent: Math.min(100, Math.max(0, percent)) })}
        />
        <NumberField
          label="Ceiling (Sparks)"
          value={effect.maxRefundSparks}
          step="50"
          suffix="✦"
          hint="0 removes this ceiling."
          onChange={(n) => onChange({ ...effect, maxRefundSparks: Math.max(0, Math.round(n)) })}
        />
        <NumberField
          label="Ceiling (% of the order)"
          value={effect.maxPctOfPurchase}
          step="5"
          suffix="%"
          hint={`The cap that keeps this safe. Order size in ${currency}, converted through the Spark peg.`}
          onChange={(n) => onChange({ ...effect, maxPctOfPurchase: Math.min(100, Math.max(0, n)) })}
        />
      </Grid>

      {effect.maxRefundSparks === 0 && effect.maxPctOfPurchase === 0 && (
        <Notice tone="danger">
          With no ceiling at all, a customer can burn Sparks deliberately and claim them back against your cheapest
          product. Set at least one cap.
        </Notice>
      )}

      <MoreOptions
        label="What counts as spend"
        description="Which Sparks and books, actions, image bindings, minimum payout"
        activeCount={tuned}
      >
        <Grid cols={2}>
          <Field label="Which Sparks" hint="Refunding given-away Sparks hands back capacity you were never paid for.">
            <Select
              value={effect.scope.funding}
              options={[
                { value: "purchased", label: "Only Sparks they paid for" },
                { value: "all", label: "Every Spark they spent" },
              ]}
              onChange={(e) => scope({ funding: e.target.value as SpendRefundEffect["scope"]["funding"] })}
            />
          </Field>
          <Field label="Which books" hint="Per-book scales with the sale; whole-account does not.">
            <Select
              value={effect.scope.projects}
              options={[
                { value: "purchasedProject", label: "Only the book they bought" },
                { value: "any", label: "Anything on the account" },
              ]}
              onChange={(e) => scope({ projects: e.target.value as SpendRefundEffect["scope"]["projects"] })}
            />
          </Field>
        </Grid>
        <Field label="Only these actions" hint="Empty means every action.">
          <Chips
            options={IMAGE_ACTION_OPTIONS}
            selected={effect.scope.actions}
            onChange={(actions) => scope({ actions })}
            allowEmpty
          />
        </Field>
        <Field
          label="Only these image bindings"
          hint="Empty means every recorded binding, including unused economy jobs."
        >
          <Chips
            options={tierOptions}
            selected={effect.scope.tiers}
            onChange={(tiers) => scope({ tiers: tiers as ImageTier[] })}
            allowEmpty
          />
        </Field>
        <SwitchField
          checked={effect.scope.sinceEnrollment}
          onChange={(sinceEnrollment) => scope({ sinceEnrollment })}
          label="Only spend since the offer started"
          hint="Off means a long-standing customer qualifies on day one for spend that predates the offer."
        />
        <Grid cols={2}>
          <NumberField
            label="Minimum worth paying"
            value={effect.minRefundSparks}
            step="10"
            suffix="✦"
            onChange={(n) => onChange({ ...effect, minRefundSparks: Math.max(0, Math.round(n)) })}
          />
          <Field label="Below that minimum" hint="Top up rounds small refunds up; skip pays nothing.">
            <Select
              value={effect.minRefundMode}
              options={[
                { value: "skip", label: "Pay nothing" },
                { value: "topUp", label: "Top up to the minimum" },
              ]}
              onChange={(e) =>
                onChange({ ...effect, minRefundMode: e.target.value as SpendRefundEffect["minRefundMode"] })
              }
            />
          </Field>
        </Grid>
      </MoreOptions>
    </div>
  );
}

function PricingEffectEditor({
  effect,
  onChange,
}: {
  effect: ActionPricingEffect;
  onChange: (effect: CampaignEffect) => void;
}) {
  const tierOptions = useImageTierOptions();
  return (
    <div className="space-y-4">
      <Grid cols={2}>
        <Field label="How">
          <Select
            value={effect.mode}
            options={[
              { value: "free", label: "Free" },
              { value: "multiplier", label: "Cheaper by a multiplier" },
            ]}
            onChange={(e) => onChange({ ...effect, mode: e.target.value as ActionPricingEffect["mode"] })}
          />
        </Field>
        {effect.mode === "multiplier" && (
          <NumberField
            label="Multiplier"
            value={effect.multiplier}
            step="0.05"
            hint="0.5 is half price. Must be under 1 — an override can never raise a price."
            onChange={(multiplier) => onChange({ ...effect, multiplier: Math.min(0.99, Math.max(0, multiplier)) })}
          />
        )}
      </Grid>
      <Field label="Which actions" hint="Empty means every image action.">
        <Chips
          options={IMAGE_ACTION_OPTIONS}
          selected={effect.actions}
          onChange={(actions) => onChange({ ...effect, actions })}
          allowEmpty
        />
      </Field>
      <Field
        label="Which image bindings"
        hint="Empty means every recorded binding, including unused economy jobs."
      >
        <Chips
          options={tierOptions}
          selected={effect.tiers}
          onChange={(tiers) => onChange({ ...effect, tiers: tiers as ImageTier[] })}
          allowEmpty
        />
      </Field>
      <Notice tone="warning">
        A price break costs you on every render, so its total is set by usage rather than by a redemption cap — the
        daily budget can&apos;t hold it back. Keep it short and watch Analysis → Costs while it runs.
      </Notice>
    </div>
  );
}

function DiscountEffectEditor({
  effect,
  onChange,
}: {
  effect: PurchaseDiscountEffect;
  onChange: (effect: CampaignEffect) => void;
}) {
  return (
    <div className="space-y-4">
      <Grid cols={2}>
        <NumberField
          label="Percent off"
          value={effect.percentOff}
          step="5"
          suffix="%"
          onChange={(percentOff) => onChange({ ...effect, percentOff: Math.min(100, Math.max(0, percentOff)) })}
        />
        <NumberField
          label="Valid for (days)"
          value={effect.expiresInDays}
          step="15"
          hint="0 means it lasts until the campaign ends."
          onChange={(expiresInDays) => onChange({ ...effect, expiresInDays: Math.max(0, Math.round(expiresInDays)) })}
        />
      </Grid>
      <Field label="Redeemable against">
        <Chips
          options={ITEM_OPTIONS}
          selected={effect.appliesTo}
          onChange={(appliesTo) => onChange({ ...effect, appliesTo: appliesTo as DiscountItemType[] })}
          emptyHint="Nothing selected — this discount can't be redeemed anywhere."
        />
      </Field>
      {effect.appliesTo.includes("plan") && (
        <SwitchField
          checked={effect.recurring}
          onChange={(recurring) => onChange({ ...effect, recurring })}
          label="Applies to every renewal"
          hint="A permanent haircut on that subscriber's lifetime value. A first-invoice discount buys the same signup for one month's cost."
        />
      )}
    </div>
  );
}

/** Add-a-rule button, kept here so the shell doesn't import the effect defaults. */
export function AddRuleButton({ disabled, onAdd }: { disabled: boolean; onAdd: () => void }) {
  if (useReadOnly()) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={disabled}
      leftIcon={<Plus aria-hidden className="size-4" />}
      onClick={onAdd}
    >
      Add rule
    </Button>
  );
}
