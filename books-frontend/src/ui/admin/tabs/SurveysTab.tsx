"use client";

/**
 * Admin editor for **profiling surveys** (`adminSettings/surveys`).
 *
 * The dashboard next door can tell you what people did and never who they are.
 * A print order doesn't say whether the book was for a grandchild or whether the
 * occasion had a deadline, and two accounts with identical revenue can need
 * completely different marketing. These questions close that gap, and the report
 * in Analysis → Customer profile is where the answers turn into money.
 *
 * The screen is arranged around the two ways this feature fails:
 *
 *   1. **Asking too much.** The card sits on a confirmation screen next to a
 *      download button and an invite prompt. Every extra question costs answers to
 *      the ones before it, so the estimated time to answer is shown next to the
 *      question list, sampling is a first-class field, and the schema refuses more
 *      than one required question.
 *   2. **Asking things you can't act on.** A question whose answers wouldn't change
 *      a decision is a question that spent a customer's goodwill for nothing.
 *      That's a judgement call the software can't make, so the copy here keeps
 *      pointing at it.
 *
 * A survey can be asked more than once, and that's the point of the third control
 * on every question: whether it repeats. "Who is this one for?" belongs on every
 * order — that series is how you learn that first books are for the buyer's own
 * children and later ones are gifts — while "how did you find us?" describes the
 * account and gets a worse answer the second time. The guard rails against the
 * obvious failure of all this (asking somebody three times in one evening because
 * they bought three books) are the two policy fields at the top, folded under
 * "Asking rules", which apply across every survey.
 *
 * Layout: ProgramBar (master switch + "New survey") → Asking rules (folded, with
 * a one-line summary) → list of surveys (priority order) beside the editor. The
 * editor runs Basics → Questions (folding cards, one summary line each, time to
 * answer always visible) → Who sees it → Design → Translations, with the live
 * preview beside it on wide screens.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, ClipboardList, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { Field, Input, fieldMessageId } from "../../components/Input";
import { InfoHint } from "../../components/InfoHint";
import { Select } from "../../components/Select";
import { Toggle } from "../../components/Toggle";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAdminTab } from "../adminTabStore";
import { useReadOnly } from "../../components/ReadOnlyContext";
import {
  BUYER_ROLES,
  BUYER_ROLE_LABELS,
  MAX_ASKS_PER_SURVEY,
  MAX_OPTIONS_PER_QUESTION,
  MAX_QUESTIONS_PER_SURVEY,
  QUESTION_KINDS,
  QUESTION_KIND_HINTS,
  QUESTION_KIND_LABELS,
  SURVEY_ITEM_LABELS,
  SURVEY_ITEM_TYPES,
  createAskPolicy,
  createOption,
  createQuestion,
  createSurvey,
  describeAskPolicy,
  describeBuyerRoleCoverage,
  describeSurveyAudience,
  estimateSeconds,
  isChoiceQuestion,
  normalizeSurveysConfig,
  countryName,
  MAX_SIGNUP_WINDOW_DAYS,
  ROTATE_HINT,
  ROTATE_LABEL,
  SURVEY_PRESENTATION_HINTS,
  SURVEY_PRESENTATION_LABELS,
  SURVEY_PRESENTATION_SETTINGS,
  SURVEY_TRIGGERS,
  SURVEY_TRIGGER_HINTS,
  SURVEY_TRIGGER_LABELS,
  type SurveyPresentationSetting,
  type SurveyTrigger,
  type BuyerRole,
  type Survey,
  type SurveyOption,
  type SurveyQuestion,
  type SurveyQuestionKind,
  type SurveysConfig,
} from "../../../core/config/surveys";
import { Grid, OverflowItem, OverflowMenu, TabIntro, num } from "./products/parts";
import { Chips } from "./campaigns/parts";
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
import { SurveyPreview } from "./surveys/SurveyPreview";
import { TranslationsSection } from "./surveys/TranslationsSection";
import { cn } from "../../lib/cn";
import { AdminSaveBar } from "../AdminPageHeader";
import { adminConfirm } from "../ConfirmDialog";

const KIND_OPTIONS = QUESTION_KINDS.map((value) => ({
  value,
  label: QUESTION_KIND_LABELS[value],
}));

const ITEM_OPTIONS = SURVEY_ITEM_TYPES.map((value) => ({
  value,
  label: SURVEY_ITEM_LABELS[value],
}));

/**
 * "Doesn't say" first and selected by default. The temptation with this control is
 * to tag every option so the report has no "couldn't tell" column, and the untagged
 * answer is often the honest one: "a friend's child" is picked both by parents
 * buying a gift and by people with no children, and there is nothing in the answer
 * to tell them apart.
 */
const ROLE_OPTIONS = [
  { value: "", label: "Doesn't say who's buying" },
  ...BUYER_ROLES.map((value) => ({
    value,
    label: `Buyer is a ${BUYER_ROLE_LABELS[value].toLowerCase()}`,
  })),
];

const MAX_SURVEYS = 20;

// ---- Small local fields -------------------------------------------------------

/** A number input with a short hint under it and the long rationale behind an (i). */
function NumField({
  label,
  value,
  min = 0,
  suffix,
  hint,
  tip,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  suffix?: string;
  hint?: string;
  tip?: string;
  onChange: (n: number) => void;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} tip={tip} htmlFor={id}>
      <div className="relative">
        <Input
          id={id}
          type="number"
          min={min}
          value={String(value)}
          onChange={(e) => onChange(num(e.target.value))}
          aria-describedby={hint ? fieldMessageId(id) : undefined}
          className={cn(suffix && "pr-16")}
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

/** A labelled switch: the label is visible, the reasoning sits behind an (i). */
function SwitchRow({
  checked,
  onChange,
  label,
  hint,
  tip,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: ReactNode;
  tip?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Toggle checked={checked} onChange={onChange} label={label} className="mt-0.5" />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-medium text-ink-800">{label}</span>
          {tip && <InfoHint title={label}>{tip}</InfoHint>}
        </div>
        {hint && <p className="text-xs leading-relaxed text-ink-500">{hint}</p>}
      </div>
    </div>
  );
}

/** A 32px (44px on touch) icon button for row-level reorder/remove. */
function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Button type="button" variant="ghost" size="xs" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

function presentationLabel(p: SurveyPresentationSetting): string {
  return p === "rotate" ? ROTATE_LABEL : SURVEY_PRESENTATION_LABELS[p];
}

// ---- Page -------------------------------------------------------------------

export function SurveysTab() {
  const readOnly = useReadOnly();
  const load = useAppConfigStore((s) => s.loadSurveysConfig);
  const loadMarkets = useAppConfigStore((s) => s.loadMarketsConfig);
  const [markets, setMarkets] = useState<string[]>([]);
  const save = useAppConfigStore((s) => s.saveSurveysConfig);
  const campaigns = useAppConfigStore((s) => s.campaigns);
  const setMarketingTab = useAdminTab((s) => s.setMarketingTab);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);

  const [draft, setDraft] = useState<SurveysConfig | null>(null);
  /** The last loaded/saved config, so "Discard" has somewhere to go back to. */
  const [baseline, setBaseline] = useState<SurveysConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void load()
      .then((cfg) => {
        if (!live) return;
        setDraft(cfg);
        setBaseline(cfg);
        setSelectedId((id) => id ?? cfg.surveys[0]?.id ?? null);
      })
      .catch((err) =>
        toast.error(
          err instanceof Error ? err.message : "Could not load surveys.",
        ),
      );
    return () => {
      live = false;
    };
  }, [load]);

  // The country picker offers the markets you sell in. Best-effort: without them
  // the picker still shows whatever a survey already targets.
  useEffect(() => {
    let live = true;
    void loadMarkets()
      .then((cfg) => {
        if (live) setMarkets(cfg.markets.filter((m) => m.enabled).map((m) => m.country.toUpperCase()));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [loadMarkets]);

  if (!draft) return <p className="text-sm text-ink-400">Loading surveys…</p>;

  const selected = draft.surveys.find((s) => s.id === selectedId) ?? null;
  const selectedIndex = selected ? draft.surveys.indexOf(selected) : -1;

  const setConfig = (patch: Partial<SurveysConfig>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  const setSurvey = (id: string, patch: Partial<Survey>) => {
    setDraft((d) =>
      d
        ? {
            ...d,
            surveys: d.surveys.map((s) =>
              s.id === id ? { ...s, ...patch } : s,
            ),
          }
        : d,
    );
    setDirty(true);
  };

  const addSurvey = () => {
    const survey = createSurvey();
    setConfig({ surveys: [...draft.surveys, survey] });
    setSelectedId(survey.id);
  };

  const duplicateSurvey = (source: Survey) => {
    // Fresh ids throughout. The survey id is what "already asked" is keyed on, so
    // a copy that kept it would be invisible to everyone who saw the original —
    // which is the whole reason to duplicate one.
    const copy = createSurvey();
    copy.name = `${source.name} (copy)`;
    copy.enabled = false;
    copy.trigger = source.trigger;
    copy.presentation = source.presentation;
    copy.signupWindowDays = source.signupWindowDays;
    copy.countries = [...source.countries];
    copy.translations = JSON.parse(JSON.stringify(source.translations));
    copy.intro = source.intro;
    copy.introRepeat = source.introRepeat;
    copy.thanks = source.thanks;
    copy.appliesTo = [...source.appliesTo];
    copy.minPurchases = source.minPurchases;
    copy.sampleRate = source.sampleRate;
    copy.maxAsks = source.maxAsks;
    // Question ids ARE the answer keys, and they're scoped to the survey, so
    // keeping them means the copy's answers line up with the original's in a
    // side-by-side comparison.
    copy.questions = source.questions.map((q) => ({
      ...q,
      options: q.options.map((o) => ({ ...o })),
    }));
    setConfig({ surveys: [...draft.surveys, copy] });
    setSelectedId(copy.id);
    toast.success("Copied, switched off.");
  };

  /** List order is priority: the first survey that qualifies is the one asked. */
  const moveSurvey = (id: string, delta: number) => {
    const next = [...draft.surveys];
    const from = next.findIndex((s) => s.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= next.length) return;
    [next[from], next[to]] = [next[to], next[from]];
    setConfig({ surveys: next });
  };

  const removeSurvey = async (survey: Survey) => {
    if (
      !(await adminConfirm({ message: `Delete "${survey.name}"? The answers already collected stay in the database, but there'll be ` +
          `no questions left to tabulate them against, so the report disappears. Switching it off keeps both.`, confirmLabel: "Delete", danger: true }))
    ) {
      return;
    }
    const remaining = draft.surveys.filter((s) => s.id !== survey.id);
    setConfig({ surveys: remaining });
    setSelectedId(remaining[0]?.id ?? null);
  };

  const onSave = async () => {
    setSaving(true);
    try {
      const saved = await save(normalizeSurveysConfig(draft));
      setDraft(saved);
      setBaseline(saved);
      setDirty(false);
      toast.success("Surveys saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onDiscard = () => {
    if (!baseline) return;
    setDraft(baseline);
    setDirty(false);
    if (!baseline.surveys.some((s) => s.id === selectedId)) {
      setSelectedId(baseline.surveys[0]?.id ?? null);
    }
  };

  // A campaign rewarding `survey_completed` changes what these answers are worth:
  // paid answers are faster to collect and less honest, and it's worth knowing
  // which mode you're in before reading the report.
  const paying = campaigns.campaigns.some(
    (c) =>
      c.status === "active" &&
      c.rules.some((r) => r.enabled && r.trigger === "survey_completed"),
  );

  const policyDefaults = createAskPolicy();
  const policyChanged =
    Number(draft.policy.cooldownHours !== policyDefaults.cooldownHours) +
    Number(draft.policy.stopAfterDismissals !== policyDefaults.stopAfterDismissals);
  const noCooldown = draft.enabled && draft.policy.cooldownHours === 0;

  const newSurveyButton = !readOnly && (
    <Button
      type="button"
      size="sm"
      disabled={draft.surveys.length >= MAX_SURVEYS}
      title={draft.surveys.length >= MAX_SURVEYS ? `At most ${MAX_SURVEYS} surveys.` : undefined}
      onClick={addSurvey}
      leftIcon={<Plus aria-hidden className="size-4" />}
    >
      New survey
    </Button>
  );

  return (
    <div className="space-y-6">
      <ProgramBar
        name="Surveys"
        enabled={draft.enabled}
        onChange={(v) => setConfig({ enabled: v })}
        onText="Customers can be asked the questions of every survey switched on below."
        offText="The master switch is off: nobody is asked anything, whatever's switched on below."
        actions={newSurveyButton}
      />

      <TabIntro
        links={[
          {
            label: "Answers in Analysis → Customer profile",
            onClick: () => openAnalysis("surveys"),
          },
          { label: "Reward answers with a campaign", onClick: () => setMarketingTab("campaigns") },
        ]}
      />

      {paying && (
        <Notice tone="warning" title="A live campaign pays for answering a survey">
          That fills the report faster and makes it less trustworthy — incentivised answers skew
          towards whatever gets past the question quickest. Worth segmenting them out before you act
          on anything.
        </Notice>
      )}

      <MoreOptions
        label="Asking rules — apply to every survey"
        description={describeAskPolicy(draft.policy)}
        activeCount={policyChanged}
        defaultOpen={noCooldown}
      >
        <p className="text-sm text-ink-600">{describeAskPolicy(draft.policy)}</p>
        <Grid cols={2}>
          <NumField
            label="Least time between two cards"
            value={draft.policy.cooldownHours}
            min={0}
            suffix="hours"
            hint="In hours, across every survey."
            tip="Across every survey, not just one. This is the setting that stops somebody who ordered three books in one evening reaching three question cards in ten minutes — the moment an aside becomes harassment."
            onChange={(n) =>
              setConfig({ policy: { ...draft.policy, cooldownHours: n } })
            }
          />
          <NumField
            label="Stop after this many closed in a row"
            value={draft.policy.stopAfterDismissals}
            min={0}
            hint="Across surveys; any answer resets it. 0 never stops."
            tip="Counted across surveys, and reset by any answer. 0 never gives up, which is rarely the right answer — somebody closing every card is telling you something."
            onChange={(n) =>
              setConfig({ policy: { ...draft.policy, stopAfterDismissals: n } })
            }
          />
        </Grid>
        {noCooldown && (
          <Notice tone="danger">
            With no cooldown, somebody who orders three books in one session gets three cards in a
            row. Give it at least a few hours.
          </Notice>
        )}
        {draft.policy.cooldownHours >= 24 && (
          <p className="text-xs leading-relaxed text-ink-500">
            A gap this long makes purchase positions sparse: you&apos;ll hold
            answers for somebody&apos;s first, fourth and seventh orders rather
            than their first three. Good enough for &ldquo;first versus
            later&rdquo;, which is the question worth asking; not good enough
            for &ldquo;exactly the second&rdquo;.
          </p>
        )}
      </MoreOptions>

      {draft.surveys.length === 0 ? (
        <EmptyPanel
          icon={ClipboardList}
          title="No surveys yet"
          description="A few questions at the moment a customer is between things — just after checkout, or in their first days after signing up. A new survey opens switched off, so nobody sees it until you say so."
          action={newSurveyButton}
        />
      ) : (
        <ListDetail
          list={
            <RecordList
              label="Surveys"
              items={draft.surveys.map((survey, index) => {
                // Competing means: same trigger, both on. That's when order decides.
                const rank =
                  draft.surveys
                    .slice(0, index)
                    .filter((s) => s.enabled && s.trigger === survey.trigger).length + 1;
                return {
                  id: survey.id,
                  title: survey.name,
                  subtitle: `${survey.trigger === "signup" ? "Signup" : "Purchase"}${
                    survey.enabled ? ` #${rank}` : ""
                  } · ${presentationLabel(survey.presentation)} · ${survey.questions.length}q · ${estimateSeconds(survey)}s`,
                  status: (
                    <StatusBadge
                      tone={survey.enabled ? "live" : "ended"}
                      label={survey.enabled ? "On" : "Off"}
                    />
                  ),
                  searchText: survey.questions.map((q) => q.prompt).join(" "),
                };
              })}
              selectedId={selectedId}
              onSelect={setSelectedId}
              footer="Highest first: when two surveys could be asked at the same moment, the one higher up wins."
            />
          }
        >
          {selected ? (
            <SurveyEditor
              key={selected.id}
              survey={selected}
              markets={markets}
              position={selectedIndex}
              count={draft.surveys.length}
              onMove={(delta) => moveSurvey(selected.id, delta)}
              onChange={(patch) => setSurvey(selected.id, patch)}
              onDuplicate={() => duplicateSurvey(selected)}
              canDuplicate={draft.surveys.length < MAX_SURVEYS}
              onRemove={() => removeSurvey(selected)}
            />
          ) : (
            <p className="text-sm text-ink-400">Pick a survey to edit.</p>
          )}
        </ListDetail>
      )}

      {!readOnly && (
        <AdminSaveBar
          dirty={dirty}
          saving={saving}
          onSave={() => void onSave()}
          onDiscard={onDiscard}
          saveLabel="Save surveys"
        />
      )}
    </div>
  );
}

// ---- Design picker ------------------------------------------------------------

const TRIGGER_OPTIONS = SURVEY_TRIGGERS.map((value) => ({
  value,
  label: SURVEY_TRIGGER_LABELS[value],
}));

/** Four cards: the three designs, and "test all three". */
function DesignPicker({
  value,
  onChange,
}: {
  value: SurveyPresentationSetting;
  onChange: (next: SurveyPresentationSetting) => void;
}) {
  const readOnly = useReadOnly();
  return (
    <div
      role="radiogroup"
      aria-label="Card design"
      className="grid gap-2 sm:grid-cols-2"
    >
      {SURVEY_PRESENTATION_SETTINGS.map((p) => {
        const active = value === p;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={readOnly}
            onClick={() => onChange(p)}
            className={cn(
              "flex gap-3 rounded-2xl p-3 text-left ring-1 ring-inset transition",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-400",
              active
                ? "bg-brand-50/60 ring-2 ring-brand-400"
                : "bg-white ring-ink-100 hover:ring-ink-200",
            )}
          >
            <DesignGlyph presentation={p} />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink-800">
                {presentationLabel(p)}
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-ink-500">
                {p === "rotate" ? ROTATE_HINT : SURVEY_PRESENTATION_HINTS[p]}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A thumbnail of each design, drawn rather than screenshotted so it never goes stale. */
function DesignGlyph({
  presentation,
}: {
  presentation: SurveyPresentationSetting;
}) {
  const box = "relative size-12 shrink-0 overflow-hidden rounded-lg";
  if (presentation === "deck") {
    return (
      <span aria-hidden className={cn(box, "bg-paper-100")}>
        <span className="absolute inset-x-2.5 top-3 bottom-1.5 rounded-md bg-white/70 ring-1 ring-ink-900/5" />
        <span className="absolute inset-x-1.5 top-1.5 bottom-3 rounded-md bg-white shadow-sm ring-1 ring-ink-900/10">
          <span className="absolute top-2 left-1.5 h-1 w-5 rounded-full bg-ink-800" />
          <span className="absolute top-4.5 left-1.5 h-1.5 w-3 rounded-full bg-ink-900" />
          <span className="absolute top-4.5 left-5.5 h-1.5 w-3 rounded-full ring-1 ring-ink-200" />
        </span>
      </span>
    );
  }
  if (presentation === "story") {
    return (
      <span
        aria-hidden
        className={cn(box, "bg-paper-50 ring-1 ring-paper-400")}
      >
        <span className="absolute inset-y-0 left-1.5 w-px bg-brand-200" />
        <span className="absolute top-3 left-3 h-1 w-4 rounded-full bg-ink-300" />
        <span className="absolute top-2.5 left-8 h-1.5 w-2.5 rounded-sm border-b-2 border-brand-500" />
        <span className="absolute top-6.5 left-3 h-1 w-3 rounded-full bg-ink-300" />
        <span className="absolute top-6 left-7 h-1.5 w-3 rounded-sm border-b-2 border-ink-300" />
        <span className="absolute bottom-2 left-3 font-hand text-[9px] leading-none text-brand-600">
          the end
        </span>
      </span>
    );
  }
  if (presentation === "sparks") {
    return (
      <span
        aria-hidden
        className={cn(box, "bg-[linear-gradient(150deg,#1b1d4a,#2a1858)]")}
      >
        <span className="absolute -top-2 -left-2 size-6 rounded-full bg-magic-500/50 blur-md" />
        <span className="absolute inset-x-2 top-3 flex gap-0.5">
          <span className="h-1 flex-1 rounded-full bg-accent-300 shadow-[0_0_6px_#ffcb4d]" />
          <span className="h-1 flex-1 rounded-full bg-accent-300 shadow-[0_0_6px_#ffcb4d]" />
          <span className="h-1 flex-1 rounded-full bg-white/15" />
        </span>
        <span className="absolute inset-x-2 bottom-2 h-2 rounded bg-gradient-to-r from-accent-300 to-brand-400" />
        <span className="absolute top-6 left-4 size-1 rounded-full bg-accent-200 shadow-[0_0_4px_#ffe08a]" />
        <span className="absolute top-5 right-3 size-0.5 rounded-full bg-white" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(box, "grid grid-cols-3 gap-px bg-ink-100 p-px")}
    >
      <span className="rounded-l-[7px] bg-paper-100" />
      <span className="bg-paper-50" />
      <span className="rounded-r-[7px] bg-[linear-gradient(150deg,#1b1d4a,#2a1858)]" />
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-ink-700">
        A·B·C
      </span>
    </span>
  );
}

// ---- Survey editor ------------------------------------------------------------

/**
 * One survey, in the order an admin thinks about it: what and when (Basics) →
 * what it asks (Questions) → who sees it → how it looks → other languages. The
 * live preview sits beside the form on wide screens and below it otherwise.
 */
function SurveyEditor({
  survey,
  markets,
  position,
  count,
  onMove,
  onChange,
  onDuplicate,
  canDuplicate,
  onRemove,
}: {
  survey: Survey;
  markets: string[];
  /** Index in the priority list. */
  position: number;
  count: number;
  onMove: (delta: number) => void;
  onChange: (patch: Partial<Survey>) => void;
  onDuplicate: () => void;
  canDuplicate: boolean;
  onRemove: () => void;
}) {
  const readOnly = useReadOnly();
  const seconds = estimateSeconds(survey);
  const repeating = survey.questions.filter((q) => !q.askOnce).length;
  // Which question cards are unfolded. A fresh question opens so it can be filled in.
  const [openIds, setOpenIds] = useState<Set<string>>(
    () => new Set(survey.questions.length === 1 ? [survey.questions[0].id] : []),
  );
  const toggleOpen = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const setQuestion = (id: string, patch: Partial<SurveyQuestion>) =>
    onChange({
      questions: survey.questions.map((q) =>
        q.id === id ? { ...q, ...patch } : q,
      ),
    });

  const addQuestion = (kind: SurveyQuestionKind) => {
    const question = createQuestion(kind);
    onChange({ questions: [...survey.questions, question] });
    setOpenIds((prev) => new Set(prev).add(question.id));
  };

  const removeQuestion = (id: string) =>
    onChange({ questions: survey.questions.filter((q) => q.id !== id) });

  const moveQuestion = (index: number, delta: number) => {
    const next = [...survey.questions];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ questions: next });
  };

  const whoChanged =
    Number(survey.appliesTo.length > 0) +
    Number(survey.countries.length > 0) +
    Number(survey.sampleRate < 1);

  return (
    <div className="space-y-6">
      <RecordHeader
        title={survey.name}
        status={
          <StatusBadge tone={survey.enabled ? "live" : "ended"} label={survey.enabled ? "On" : "Off"} />
        }
        summary={describeSurveyAudience(survey)}
        actions={
          readOnly ? undefined : (
            <>
              <OverflowMenu>
                {(close) => (
                  <OverflowItem
                    label="Duplicate"
                    disabledReason={canDuplicate ? null : `At most ${MAX_SURVEYS} surveys.`}
                    onSelect={() => {
                      close();
                      onDuplicate();
                    }}
                  />
                )}
              </OverflowMenu>
              <IconButton label="Delete survey" onClick={onRemove}>
                <Trash2 aria-hidden className="size-4 text-danger-600" />
              </IconButton>
            </>
          )
        }
      />

      <div className="grid gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <FormStack>
          {/* 1. Basics ------------------------------------------------------ */}
          <FormSection title="Basics">
            <SwitchRow
              checked={survey.enabled}
              onChange={(v) => onChange({ enabled: v })}
              label="Switched on"
              hint="Off means it's never shown. Nothing already answered is affected."
            />
            <Grid cols={2}>
              <Field label="Name" hint="Internal only — the customer never sees this.">
                <Input
                  value={survey.name}
                  onChange={(e) => onChange({ name: e.target.value })}
                />
              </Field>
              <Field label="When it's asked" hint={SURVEY_TRIGGER_HINTS[survey.trigger]}>
                <Select
                  options={TRIGGER_OPTIONS}
                  value={survey.trigger}
                  onChange={(e) => {
                    const trigger = e.target.value as SurveyTrigger;
                    // A signup happens once, so a signup survey is asked once.
                    onChange(
                      trigger === "signup"
                        ? { trigger, maxAsks: 1, minPurchases: 0, appliesTo: [] }
                        : { trigger, minPurchases: Math.max(1, survey.minPurchases) },
                    );
                  }}
                />
              </Field>
            </Grid>
            {count > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink-700">
                  Priority <span className="font-semibold tabular-nums">#{position + 1}</span> of {count}
                </span>
                <InfoHint title="Priority">
                  When two surveys could be asked at the same moment, the one higher up the list wins.
                  Order only matters between surveys that are on and share a trigger.
                </InfoHint>
                {!readOnly && (
                  <span className="flex gap-1">
                    <IconButton label="Move survey up" disabled={position === 0} onClick={() => onMove(-1)}>
                      <ArrowUp aria-hidden className="size-4" />
                    </IconButton>
                    <IconButton label="Move survey down" disabled={position === count - 1} onClick={() => onMove(1)}>
                      <ArrowDown aria-hidden className="size-4" />
                    </IconButton>
                  </span>
                )}
              </div>
            )}
          </FormSection>

          {/* 2. Questions --------------------------------------------------- */}
          <FormSection
            title="Questions"
            description={
              <>
                {survey.questions.length} of {MAX_QUESTIONS_PER_SURVEY} ·{" "}
                <span className={cn("font-medium", seconds > 45 ? "text-accent-700" : "text-ink-700")}>
                  about {seconds}s to answer
                </span>
              </>
            }
            help="Every extra question costs answers to the ones before it. Before adding one, be able to finish the sentence “if the answer is X, I will…”."
          >
            <Field
              label="Opening line"
              tip="Read first, and it decides whether the rest is read at all. Say what it's for and how short it is."
              hint="Say what it's for and how short it is."
            >
              <Input
                value={survey.intro}
                onChange={(e) => onChange({ intro: e.target.value })}
              />
            </Field>

            {survey.maxAsks > 1 && (
              <Field
                label="Opening line, second time onwards"
                hint="Optional."
                tip="The first-time line usually reads oddly on a repeat — and if it promises a number of questions, that promise breaks once the ask-once ones drop out."
              >
                <Input
                  value={survey.introRepeat}
                  placeholder={survey.intro}
                  onChange={(e) => onChange({ introRepeat: e.target.value })}
                />
              </Field>
            )}

            {seconds > 45 && (
              <Notice tone="warning">
                About {seconds} seconds. Past roughly half a minute this stops
                reading as a question and starts reading as a form — and the people
                who still finish it aren&apos;t a representative sample of your
                customers.
              </Notice>
            )}

            {survey.questions.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-6 text-center text-sm text-ink-500">
                No questions yet. Before adding one, it&apos;s worth being able to
                finish the sentence &ldquo;if the answer is X, I will…&rdquo; — a
                question whose answers wouldn&apos;t change anything has still cost
                the customer their attention.
              </p>
            ) : (
              <ol className="space-y-2">
                {survey.questions.map((question, index) => (
                  <QuestionEditor
                    key={question.id}
                    question={question}
                    index={index}
                    total={survey.questions.length}
                    repeatable={survey.maxAsks > 1}
                    open={openIds.has(question.id)}
                    onToggle={() => toggleOpen(question.id)}
                    onChange={(patch) => setQuestion(question.id, patch)}
                    onRemove={() => removeQuestion(question.id)}
                    onMove={(delta) => moveQuestion(index, delta)}
                  />
                ))}
              </ol>
            )}

            {!readOnly && survey.questions.length < MAX_QUESTIONS_PER_SURVEY && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink-500">Add a question:</span>
                {QUESTION_KINDS.map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => addQuestion(kind)}
                    leftIcon={<Plus aria-hidden className="size-3.5" />}
                  >
                    {QUESTION_KIND_LABELS[kind]}
                  </Button>
                ))}
              </div>
            )}

            <Field label="Thank you" hint="Shown in place of the questions once they've answered.">
              <Input
                value={survey.thanks}
                onChange={(e) => onChange({ thanks: e.target.value })}
              />
            </Field>
          </FormSection>

          {/* 3. Who sees it ------------------------------------------------- */}
          <FormSection
            title="Who sees it"
            description={whoChanged === 0 ? "Everyone who qualifies, everywhere." : undefined}
          >
            {survey.trigger === "purchase" && (
              <Field
                label="After which purchases"
                hint="Nothing selected means every purchase."
                tip="Narrow it when the questions only make sense for one thing — asking about the printed book after a Spark top-up reads as a form letter."
              >
                <Chips
                  options={ITEM_OPTIONS}
                  selected={survey.appliesTo}
                  onChange={(next) =>
                    onChange({ appliesTo: next as Survey["appliesTo"] })
                  }
                  allowEmpty
                  emptyHint="Any purchase."
                />
              </Field>
            )}

            <Field
              label="Where"
              hint={
                survey.countries.length === 0
                  ? "Every country."
                  : `Only accounts in ${survey.countries.map(countryName).join(", ")}. Accounts with no country on file aren't asked.`
              }
              tip="Pick some countries to ask this survey only there — e.g. one question set for Germany and another for the US. Accounts with no country on file aren't asked a country-limited survey."
            >
              <Chips
                options={[...new Set([...markets, ...survey.countries])].map((c) => ({
                  value: c,
                  label: `${flag(c)} ${countryName(c)}`,
                }))}
                selected={survey.countries}
                onChange={(next) => onChange({ countries: next })}
                allowEmpty
                emptyHint="Everywhere."
              />
            </Field>

            <Grid cols={2}>
              <NumField
                label="Show to this share of them"
                value={Math.round(survey.sampleRate * 100)}
                min={1}
                suffix="%"
                hint="Sample when you need a read, not a census."
                tip="Asking isn't free — the card competes with the download button. Sample when you only need a read on the population, not a census."
                onChange={(n) =>
                  onChange({ sampleRate: Math.min(1, Math.max(0.01, n / 100)) })
                }
              />
              {survey.trigger === "signup" && (
                <NumField
                  label="Within this many days of signing up"
                  value={survey.signupWindowDays}
                  min={1}
                  suffix="days"
                  tip="Past this, “welcome” isn't true any more and “how did you find us?” has started to fade. Two weeks covers the people who sign up and come back a few days later."
                  onChange={(n) =>
                    onChange({
                      signupWindowDays: Math.min(
                        MAX_SIGNUP_WINDOW_DAYS,
                        Math.max(1, n),
                      ),
                    })
                  }
                />
              )}
              {survey.trigger === "purchase" && (
                <NumField
                  label="Only after this many purchases"
                  value={survey.minPurchases}
                  min={0}
                  hint="1 asks first-time buyers."
                  tip="1 asks first-time buyers, which is usually right: the answers are about why they came, and that memory fades fast. Raise it to profile repeat customers instead."
                  onChange={(n) => onChange({ minPurchases: n })}
                />
              )}
              {survey.trigger === "purchase" && (
                <NumField
                  label="Ask at most this many times"
                  value={survey.maxAsks}
                  min={1}
                  hint="1 is a one-off; above 1 builds a series."
                  tip="1 is a one-off profile. Above 1 builds a series — one row per purchase — which is what makes “their first book was for their own child, their third was a gift” a fact rather than a hunch. Mark the questions that shouldn't repeat as ask-once."
                  onChange={(n) =>
                    onChange({
                      maxAsks: Math.min(MAX_ASKS_PER_SURVEY, Math.max(1, n)),
                    })
                  }
                />
              )}
            </Grid>
            {survey.maxAsks > 1 && repeating === 0 && (
              <Notice tone="danger">
                Every question here is ask-once, so from the second ask
                there&apos;d be nothing to show. Let one repeat, or set the limit
                back to 1 — saving will refuse this as it stands.
              </Notice>
            )}

            <p className="text-xs leading-relaxed text-ink-500">
              {describeBuyerRoleCoverage(survey)}
            </p>
          </FormSection>

          {/* 4. Design ------------------------------------------------------ */}
          <FormSection
            title="Design"
            description="How the card looks and moves."
            help="Analysis shows each design's response rate, so “Test all three” settles which one your customers skip least."
          >
            <DesignPicker
              value={survey.presentation}
              onChange={(presentation) => onChange({ presentation })}
            />
            {survey.presentation === "story" &&
              survey.questions.some(
                (q) => q.kind === "single" && !q.storyLead.trim(),
              ) && (
                <Notice>
                  Pick-one questions without a story line show their prompt before
                  the blank. Give each one a lead like &ldquo;This book is
                  for&rdquo; to make the paragraph read as a sentence.
                </Notice>
              )}
          </FormSection>

          {/* 5. Translations ------------------------------------------------ */}
          <TranslationsSection survey={survey} onChange={onChange} />
        </FormStack>

        <aside aria-label="Preview" className="min-w-0 2xl:sticky 2xl:top-4 2xl:self-start">
          <SurveyPreview survey={survey} />
        </aside>
      </div>
    </div>
  );
}

// ---- Question card ------------------------------------------------------------

/** "Pick one · 4 options · Required · Asked once" — the folded card's one line. */
function questionSummary(q: SurveyQuestion, repeatable: boolean): string {
  const parts: string[] = [QUESTION_KIND_LABELS[q.kind]];
  if (isChoiceQuestion(q.kind)) {
    parts.push(`${q.options.length} option${q.options.length === 1 ? "" : "s"}${q.allowOther ? " + other" : ""}`);
  }
  if (q.kind === "scale") parts.push(`1–${q.scaleMax}`);
  if (q.required) parts.push("Required");
  if (repeatable) parts.push(q.askOnce ? "Asked once" : "Repeats");
  return parts.join(" · ");
}

function QuestionEditor({
  question,
  index,
  total,
  repeatable,
  open,
  onToggle,
  onChange,
  onRemove,
  onMove,
}: {
  question: SurveyQuestion;
  index: number;
  total: number;
  /** The survey may be asked more than once, so "repeats" is a real choice. */
  repeatable: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<SurveyQuestion>) => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
}) {
  const readOnly = useReadOnly();
  const bodyId = useId();
  const setOption = (id: string, patch: Partial<SurveyOption>) =>
    onChange({
      options: question.options.map((o) =>
        o.id === id ? { ...o, ...patch } : o,
      ),
    });

  const moveOption = (index: number, delta: number) => {
    const next = [...question.options];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ options: next });
  };

  const title = question.prompt.trim() || "Untitled question";

  return (
    <li className="rounded-2xl border border-ink-100 bg-white">
      <div className="flex items-center gap-1 pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-brand-400 pointer-coarse:min-h-11"
        >
          <ChevronRight
            aria-hidden
            className={cn("size-4 shrink-0 text-ink-400 transition-transform", open && "rotate-90")}
          />
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-100 text-xs font-semibold tabular-nums text-ink-600">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm font-medium", question.prompt.trim() ? "text-ink-900" : "text-ink-400")}>
              {title}
            </span>
            <span className="block truncate text-xs text-ink-500">{questionSummary(question, repeatable)}</span>
          </span>
        </button>
        {!readOnly && (
          <div className="flex shrink-0 gap-0.5">
            <IconButton label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)}>
              <ArrowUp aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={`Move question ${index + 1} down`} disabled={index === total - 1} onClick={() => onMove(1)}>
              <ArrowDown aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={`Remove question ${index + 1}`} onClick={onRemove}>
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </div>
        )}
      </div>

      {open && (
        <div id={bodyId} className="space-y-4 border-t border-ink-100 px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <Field label="Question">
              <Input
                value={question.prompt}
                placeholder="What's the occasion?"
                onChange={(e) => onChange({ prompt: e.target.value })}
              />
            </Field>
            <Field label="Type">
              <Select
                options={KIND_OPTIONS}
                value={question.kind}
                onChange={(e) => {
                  const kind = e.target.value as SurveyQuestionKind;
                  // Switching into a choice type with nothing to choose from leaves an
                  // unanswerable question, so seed it.
                  onChange({
                    kind,
                    options:
                      isChoiceQuestion(kind) && question.options.length === 0
                        ? [createOption(), createOption()]
                        : question.options,
                  });
                }}
              />
            </Field>
          </div>
          <p className="-mt-2 text-xs leading-relaxed text-ink-500">
            {QUESTION_KIND_HINTS[question.kind]}
          </p>

          <Field
            label="Smaller print"
            hint="Optional. Say why you're asking, if that isn't obvious."
          >
            <Input
              value={question.hint}
              onChange={(e) => onChange({ hint: e.target.value })}
            />
          </Field>

          {question.kind === "single" && (
            <Field
              label="Story line"
              hint="For the “Fill in the story” design. Empty shows the question itself."
              tip="The words before the blank, e.g. “This book is for”."
            >
              <Input
                value={question.storyLead}
                placeholder="This book is for"
                maxLength={80}
                onChange={(e) => onChange({ storyLead: e.target.value })}
              />
            </Field>
          )}

          {isChoiceQuestion(question.kind) && (
            <fieldset className="space-y-2">
              <legend className="flex items-center gap-1.5 text-sm font-medium text-ink-700">
                Options
                <InfoHint title="Options">
                  The second column says what choosing it tells you about the buyer —
                  “my grandchild” identifies a grandparent, which nothing in the payment
                  record ever will. Leave “Doesn&apos;t say” when the answer can&apos;t tell.
                  Reordering never splits a column in the report.
                </InfoHint>
              </legend>
              <ul className="space-y-1.5">
                {question.options.map((option, optionIndex) => {
                  const name = option.label || "option";
                  return (
                    <li key={option.id} className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                      {/* Order is what the customer reads, top to bottom. The ids don't
                          move, so reordering never splits a column in the report. */}
                      {!readOnly && question.options.length > 1 && (
                        <span className="flex shrink-0">
                          <IconButton
                            label={`Move “${name}” up`}
                            disabled={optionIndex === 0}
                            onClick={() => moveOption(optionIndex, -1)}
                          >
                            <ArrowUp aria-hidden className="size-3.5" />
                          </IconButton>
                          <IconButton
                            label={`Move “${name}” down`}
                            disabled={optionIndex === question.options.length - 1}
                            onClick={() => moveOption(optionIndex, 1)}
                          >
                            <ArrowDown aria-hidden className="size-3.5" />
                          </IconButton>
                        </span>
                      )}
                      <Input
                        value={option.label}
                        placeholder="A birthday"
                        aria-label={`Option ${optionIndex + 1}`}
                        className="min-w-40 flex-1"
                        onChange={(e) =>
                          setOption(option.id, { label: e.target.value })
                        }
                      />
                      {/* What choosing this tells you about the BUYER, which is the half of
                          the answer marketing runs on: "my grandchild" identifies a
                          grandparent, and nothing else in the payment record ever will. */}
                      <div className="w-full sm:w-56 sm:shrink-0">
                        <Select
                          options={ROLE_OPTIONS}
                          aria-label={`Who picks option ${optionIndex + 1}`}
                          value={option.buyerRole ?? ""}
                          onChange={(e) =>
                            setOption(option.id, {
                              buyerRole: (e.target.value || null) as BuyerRole | null,
                            })
                          }
                        />
                      </div>
                      {!readOnly && (
                        <IconButton
                          label={`Remove “${name}”`}
                          onClick={() =>
                            onChange({
                              options: question.options.filter(
                                (o) => o.id !== option.id,
                              ),
                            })
                          }
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </IconButton>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!readOnly && question.options.length < MAX_OPTIONS_PER_QUESTION && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    onChange({ options: [...question.options, createOption()] })
                  }
                  leftIcon={<Plus aria-hidden className="size-3.5" />}
                >
                  Add option
                </Button>
              )}
              <div className="space-y-3 pt-2">
                <SwitchRow
                  checked={question.allowOther}
                  onChange={(v) => onChange({ allowOther: v })}
                  label="Offer a 'something else' box"
                  tip="The escape hatch that stops people picking a wrong option to get past the question — and what they type is where next quarter's options come from."
                />
                {question.kind === "multi" && (
                  <div className="max-w-xs">
                    <NumField
                      label="Most they can pick"
                      value={question.maxSelections}
                      min={0}
                      hint="0 for no limit."
                      tip="A cap of 2 or 3 forces a priority, which is usually more useful than a list of everything that appealed."
                      onChange={(n) => onChange({ maxSelections: n })}
                    />
                  </div>
                )}
              </div>
            </fieldset>
          )}

          {question.kind === "scale" && (
            <Grid cols={3}>
              <NumField
                label="Highest number"
                value={question.scaleMax}
                min={2}
                hint="10 for a recommendation score, 5 for anything else."
                onChange={(n) => onChange({ scaleMax: n })}
              />
              <Field label="Label for 1">
                <Input
                  value={question.scaleLowLabel}
                  placeholder="Not at all likely"
                  onChange={(e) => onChange({ scaleLowLabel: e.target.value })}
                />
              </Field>
              <Field label={`Label for ${question.scaleMax}`}>
                <Input
                  value={question.scaleHighLabel}
                  placeholder="Extremely likely"
                  onChange={(e) => onChange({ scaleHighLabel: e.target.value })}
                />
              </Field>
            </Grid>
          )}

          {question.kind === "text" && (
            <Grid cols={2}>
              <Field
                label="Placeholder"
                hint="An example answer gets a more useful one."
                tip="An example answer does more than any instruction to get a useful one."
              >
                <Input
                  value={question.placeholder}
                  onChange={(e) => onChange({ placeholder: e.target.value })}
                />
              </Field>
              <NumField
                label="Character limit"
                value={question.maxLength}
                min={1}
                onChange={(n) => onChange({ maxLength: n })}
              />
            </Grid>
          )}

          <div className="space-y-3 border-t border-ink-100 pt-4">
            <SwitchRow
              checked={question.required}
              onChange={(v) => onChange({ required: v })}
              label="Required"
              hint="At most one per survey, and usually none."
              tip="Blocks the send button. On a card the customer can close, each required question costs you answers to all the others — at most one per survey, and usually none."
            />

            {repeatable && (
              <SwitchRow
                checked={question.askOnce}
                onChange={(v) => onChange({ askOnce: v })}
                label="Ask once, then drop it"
                hint="On for things about the account; off for things about the order."
                tip="On for anything that describes the ACCOUNT — “how did you find us?” gets a worse answer the second time, because the memory has faded. Off for anything that describes the ORDER, like who this book is for: that series is the whole reason to ask more than once."
              />
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/** 🇩🇪 from "DE" — regional indicator letters. */
function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
