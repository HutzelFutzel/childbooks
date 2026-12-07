"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Languages, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import {
  MAX_CUSTOMER_STORIES,
  STORY_AUTHOR_MAX,
  STORY_DETAIL_MAX,
  STORY_LANGUAGE_IDS,
  STORY_QUOTE_MAX,
  STORY_SOURCE_MAX,
  TRANSLATION_DETAIL_MAX,
  TRANSLATION_QUOTE_MAX,
  createBlankCustomerStory,
  languageLabel,
  translationTargets,
  type CustomerStory,
  type StoryTranslationState,
  type StoryTranslationView,
} from "../../../../core/config/customerStories";
import { useAppConfigStore, type StoryTranslationsOverview } from "../../../../state/appConfigStore";
import { Button } from "../../../components/Button";
import { Field, Input, Textarea } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { StarRating } from "../../../marketing/StarRating";
import { cn } from "../../../lib/cn";
import { Section } from "../products/parts";
import { useUnsavedChanges } from "../../unsavedChanges";

const LANGUAGE_OPTIONS = [
  { value: "", label: "Not set (can’t be translated)" },
  ...STORY_LANGUAGE_IDS.map((id) => ({ value: id, label: `${languageLabel(id, "en")} (${id})` })),
];

const STATE_META: Record<StoryTranslationState, { label: string; tone: string }> = {
  missing: { label: "Queued", tone: "bg-ink-100 text-ink-700" },
  running: { label: "Translating…", tone: "bg-brand-50 text-brand-700" },
  stalled: { label: "Retrying", tone: "bg-accent-50 text-accent-800" },
  ready: { label: "Machine translation", tone: "bg-success-50 text-success-800" },
  edited: { label: "Edited by you", tone: "bg-info-50 text-info-800" },
  failed: { label: "Failed", tone: "bg-danger-50 text-danger-700" },
  stale: { label: "Outdated", tone: "bg-accent-50 text-accent-800" },
};

function newStoryId(): string {
  return `story-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** The parts of a story a translation depends on (or whether it is shown at all). */
function translationKey(s: CustomerStory): string {
  return JSON.stringify([s.language, s.quote.trim(), s.detail.trim(), s.published]);
}

/** Mirrors the backend's publish rule so the toggle can explain itself. */
function publishBlocker(s: CustomerStory): string | null {
  if (!s.consent) return "Record the customer’s permission first.";
  if (!s.quote.trim()) return "Add the quote first.";
  if (!s.author.trim()) return "Add how the customer is named first.";
  return null;
}

/**
 * Marketing → Homepage → Customer stories.
 *
 * The list is edited as a draft and saved as a whole (the backend re-derives the
 * public, published-only document and enforces the publish rule). Translations
 * are shown per saved story: a draft whose wording changed asks to be saved first,
 * because a translation always belongs to the saved text.
 */
export function CustomerStoriesPanel() {
  const loadCustomerStories = useAppConfigStore((s) => s.loadCustomerStories);
  const saveCustomerStories = useAppConfigStore((s) => s.saveCustomerStories);
  const loadStoryTranslations = useAppConfigStore((s) => s.loadStoryTranslations);
  const translateMissingStories = useAppConfigStore((s) => s.translateMissingStories);

  const [saved, setSaved] = useState<CustomerStory[] | null>(null);
  const [draft, setDraft] = useState<CustomerStory[]>([]);
  const [overview, setOverview] = useState<StoryTranslationsOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyAll, setBusyAll] = useState(false);

  const refreshTranslations = useCallback(async () => {
    try {
      setOverview(await loadStoryTranslations());
    } catch {
      // Translations are secondary: the stories stay editable without them.
    }
  }, [loadStoryTranslations]);

  useEffect(() => {
    let alive = true;
    loadCustomerStories()
      .then((cfg) => {
        if (!alive) return;
        setSaved(cfg.stories);
        setDraft(cfg.stories);
      })
      .catch((err) => alive && setLoadError(err instanceof Error ? err.message : "Could not load customer stories."));
    void refreshTranslations();
    return () => {
      alive = false;
    };
  }, [loadCustomerStories, refreshTranslations]);

  const dirty = useMemo(() => saved !== null && JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  useUnsavedChanges(dirty, { save: () => save() });

  // While anything is queued or running, look again, quickly at first and then less
  // often (3s → 20s). No cut-off: a slow model must not leave a stale "Queued" chip.
  // Nothing is requested while the tab is hidden; coming back refreshes at once.
  const waiting = overview?.items.some((i) => i.state === "missing" || i.state === "running" || i.state === "stalled");
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let delay = 3_000;
    let timer: number | undefined;
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden) await refreshTranslations();
      if (stopped) return;
      delay = Math.min(Math.round(delay * 1.4), 20_000);
      timer = window.setTimeout(() => void tick(), delay);
    };
    const onVisible = () => {
      if (!document.hidden) {
        window.clearTimeout(timer);
        delay = 3_000;
        void tick();
      }
    };
    timer = window.setTimeout(() => void tick(), delay);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [waiting, refreshTranslations]);

  const update = (id: string, patch: Partial<CustomerStory>) =>
    setDraft((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const move = (index: number, delta: -1 | 1) =>
    setDraft((list) => {
      const to = index + delta;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const cfg = await saveCustomerStories(draft);
      setSaved(cfg.stories);
      setDraft(cfg.stories);
      toast.success("Customer stories saved.");
      void refreshTranslations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save customer stories.");
    } finally {
      setSaving(false);
    }
  };

  const translateAll = async () => {
    setBusyAll(true);
    try {
      const res = await translateMissingStories();
      setOverview({ locales: res.locales, items: res.items });
      toast.success(res.queued > 0 ? `Started ${res.queued} translation${res.queued === 1 ? "" : "s"}.` : "Nothing to translate.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start the translations.");
    } finally {
      setBusyAll(false);
    }
  };

  const publishedCount = draft.filter((s) => s.published).length;
  const canTranslateAll = !dirty && (overview?.items.some((i) => i.state !== "ready" && i.state !== "edited" && i.state !== "running") ?? false);

  return (
    <Section
      title="Customer stories"
      hint="Real quotes, shown on the homepage only while at least one is published. Each needs the customer’s permission."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="size-3.5" />}
            disabled={saved === null || draft.length >= MAX_CUSTOMER_STORIES}
            onClick={() => setDraft((list) => [...list, createBlankCustomerStory(newStoryId())])}
          >
            Add story
          </Button>
          <Button size="sm" leftIcon={<Save className="size-3.5" />} loading={saving} disabled={!dirty} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      {loadError ? (
        <p role="alert" className="text-sm text-danger-600">
          {loadError}
        </p>
      ) : saved === null ? (
        <p className="text-sm text-ink-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-ink-500">
            <strong className="text-ink-700">{publishedCount}</strong> of {draft.length} published
            {publishedCount === 0 && " — the section is hidden from visitors"}. A story is written in its{" "}
            <em>original language</em>; visitors in another language see a machine translation clearly marked as one,
            with your customer’s original beneath it. Translations are made once, stored, and use the model set under{" "}
            <em>Models &amp; pricing → Customer-story translation</em>.
          </p>

          {draft.length === 0 && (
            <p className="rounded-xl border-2 border-dashed border-ink-200 p-6 text-center text-sm text-ink-500">
              No stories yet. Add one once a customer has agreed to be quoted.
            </p>
          )}

          {draft.map((story, index) => (
            <StoryEditor
              key={story.id}
              story={story}
              index={index}
              count={draft.length}
              savedStory={saved.find((s) => s.id === story.id) ?? null}
              items={(overview?.items ?? []).filter((i) => i.storyId === story.id)}
              onChange={(patch) => update(story.id, patch)}
              onMove={(delta) => move(index, delta)}
              onRemove={() => setDraft((list) => list.filter((s) => s.id !== story.id))}
              onOverview={setOverview}
            />
          ))}

          {draft.some((s) => s.published && translationTargets(s).length > 0) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-3">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Languages className="size-3.5" />}
                loading={busyAll}
                disabled={!canTranslateAll}
                onClick={() => void translateAll()}
              >
                Translate missing now
              </Button>
              <Button variant="ghost" size="sm" leftIcon={<RefreshCw className="size-3.5" />} onClick={() => void refreshTranslations()}>
                Refresh status
              </Button>
              {dirty && <span className="text-xs text-ink-500">Save your changes first.</span>}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function StoryEditor({
  story,
  index,
  count,
  savedStory,
  items,
  onChange,
  onMove,
  onRemove,
  onOverview,
}: {
  story: CustomerStory;
  index: number;
  count: number;
  savedStory: CustomerStory | null;
  items: StoryTranslationView[];
  onChange: (patch: Partial<CustomerStory>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onOverview: (o: StoryTranslationsOverview) => void;
}) {
  const blocker = publishBlocker(story);
  const idp = `story-${story.id}`;
  const inSync = savedStory !== null && translationKey(savedStory) === translationKey(story);

  return (
    <div className="space-y-3 rounded-xl border border-ink-100 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-semibold text-ink-400">#{index + 1}</span>
          <span className="truncate text-sm font-semibold text-ink-900">{story.author.trim() || "New story"}</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-2xs font-medium",
              story.published ? "bg-success-50 text-success-800" : "bg-ink-100 text-ink-600",
            )}
          >
            {story.published ? "Published" : "Draft"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp className="size-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowDown className="size-3.5" />
          </Button>
          <Button variant="ghost" size="sm" aria-label="Delete story" onClick={onRemove}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <Field
        label="Quote"
        htmlFor={`${idp}-quote`}
        hint={`${story.quote.length}/${STORY_QUOTE_MAX} · in the customer’s own words, in their own language`}
      >
        <Textarea
          id={`${idp}-quote`}
          rows={3}
          maxLength={STORY_QUOTE_MAX}
          value={story.quote}
          onChange={(e) => onChange({ quote: e.target.value })}
        />
      </Field>

      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Name shown" htmlFor={`${idp}-author`} hint={`${story.author.length}/${STORY_AUTHOR_MAX} · e.g. “Lena M.”`}>
          <Input id={`${idp}-author`} maxLength={STORY_AUTHOR_MAX} value={story.author} onChange={(e) => onChange({ author: e.target.value })} />
        </Field>
        <Field label="Detail (optional)" htmlFor={`${idp}-detail`} hint={`${story.detail.length}/${STORY_DETAIL_MAX} · e.g. “Mom of two, Berlin”`}>
          <Input id={`${idp}-detail`} maxLength={STORY_DETAIL_MAX} value={story.detail} onChange={(e) => onChange({ detail: e.target.value })} />
        </Field>
        <Field label="Written in" htmlFor={`${idp}-language`} hint="The original language of the quote above.">
          <Select
            id={`${idp}-language`}
            options={LANGUAGE_OPTIONS}
            value={story.language}
            onChange={(e) => onChange({ language: e.target.value })}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">Star rating</legend>
          <span className="text-sm font-medium text-ink-700">Stars</span>
          {[undefined, 1, 2, 3, 4, 5].map((n) => (
            <button
              key={n ?? "none"}
              type="button"
              aria-pressed={story.rating === n}
              onClick={() => onChange({ rating: n })}
              className={cn(
                "rounded-lg px-2 py-1 text-xs ring-1 ring-inset transition",
                story.rating === n ? "bg-brand-50 text-brand-700 ring-brand-300" : "bg-white text-ink-600 ring-ink-200 hover:ring-ink-300",
              )}
            >
              {n === undefined ? "No rating" : n}
            </button>
          ))}
          {story.rating !== undefined && <StarRating rating={story.rating} size="sm" />}
        </fieldset>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 rounded-lg bg-ink-50/70 p-3 ring-1 ring-inset ring-ink-100">
          <p className="text-2xs font-semibold uppercase tracking-wide text-ink-500">Private — never shown to visitors</p>
          <label className="flex items-start gap-2 text-sm text-ink-800">
            <input
              type="checkbox"
              checked={story.consent}
              onChange={(e) => onChange({ consent: e.target.checked, ...(e.target.checked ? {} : { published: false }) })}
              className="mt-0.5 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
            />
            <span>The customer agreed to be quoted publicly (with this name).</span>
          </label>
          <Field label="Source note" htmlFor={`${idp}-source`} hint={`${story.source.length}/${STORY_SOURCE_MAX} · where the quote came from`}>
            <Input id={`${idp}-source`} maxLength={STORY_SOURCE_MAX} value={story.source} onChange={(e) => onChange({ source: e.target.value })} />
          </Field>
        </div>
        <div className="space-y-1 rounded-lg bg-ink-50/70 p-3 ring-1 ring-inset ring-ink-100">
          <p className="text-2xs font-semibold uppercase tracking-wide text-ink-500">Visibility</p>
          <label className={cn("flex items-start gap-2 text-sm text-ink-800", blocker && !story.published && "opacity-60")}>
            <input
              type="checkbox"
              checked={story.published}
              disabled={blocker !== null && !story.published}
              onChange={(e) => onChange({ published: e.target.checked })}
              className="mt-0.5 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
            />
            <span>Show on the homepage</span>
          </label>
          {blocker && !story.published && <p className="text-xs text-ink-500">{blocker}</p>}
        </div>
      </div>

      <TranslationsBlock story={story} inSync={inSync} items={items} onOverview={onOverview} />
    </div>
  );
}

function TranslationsBlock({
  story,
  inSync,
  items,
  onOverview,
}: {
  story: CustomerStory;
  inSync: boolean;
  items: StoryTranslationView[];
  onOverview: (o: StoryTranslationsOverview) => void;
}) {
  const targets = translationTargets(story);
  const note = (text: string) => (
    <p className="flex items-center gap-1.5 text-xs text-ink-500">
      <Languages className="size-3.5" aria-hidden />
      {text}
    </p>
  );
  if (!story.language) return note("Set the language this was written in to enable translations.");
  if (targets.length === 0) return note("No other site language to translate into yet.");
  if (!story.published) return note("Translations are made once the story is published.");
  if (!inSync) return note("Save your changes to update the translations.");

  return (
    <div className="space-y-2 rounded-lg ring-1 ring-inset ring-ink-100 p-3">
      <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-ink-500">
        <Languages className="size-3.5" aria-hidden /> Translations
      </p>
      {targets.map((locale) => (
        <TranslationRow
          key={locale}
          story={story}
          locale={locale}
          item={items.find((i) => i.locale === locale) ?? null}
          onOverview={onOverview}
        />
      ))}
    </div>
  );
}

function TranslationRow({
  story,
  locale,
  item,
  onOverview,
}: {
  story: CustomerStory;
  locale: string;
  item: StoryTranslationView | null;
  onOverview: (o: StoryTranslationsOverview) => void;
}) {
  const saveOverride = useAppConfigStore((s) => s.saveStoryTranslationOverride);
  const retranslate = useAppConfigStore((s) => s.retranslateStory);
  const [editing, setEditing] = useState(false);
  const [quote, setQuote] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);

  const state: StoryTranslationState = item?.state ?? "missing";
  const meta = STATE_META[state];
  const hasText = (state === "ready" || state === "edited") && item?.quote;

  const run = async (fn: () => Promise<StoryTranslationsOverview>, done?: string) => {
    setBusy(true);
    try {
      onOverview(await fn());
      if (done) toast.success(done);
      setEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn’t work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg bg-ink-50/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-ink-800">{languageLabel(locale, "en")}</span>
          <span className={cn("rounded-full px-2 py-0.5 text-2xs font-medium", meta.tone)}>{meta.label}</span>
          {item?.model && state === "ready" && <span className="text-2xs text-ink-400">{item.model}</span>}
        </div>
        {!editing && (
          <div className="flex items-center gap-1">
            {hasText && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuote(item?.quote ?? "");
                  setDetail(item?.detail ?? "");
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              loading={busy}
              onClick={() => void run(() => retranslate(story.id, locale), "Translating again…")}
            >
              {hasText ? "Retranslate" : state === "failed" ? "Try again" : "Translate now"}
            </Button>
          </div>
        )}
      </div>

      {state === "failed" && item?.lastError && <p className="text-xs text-danger-700">{item.lastError}</p>}

      {!editing && hasText && (
        <p lang={locale} className="text-sm italic text-ink-700">
          “{item?.quote}”{item?.detail ? <span className="not-italic text-ink-500"> — {item.detail}</span> : null}
        </p>
      )}

      {editing && (
        <div className="space-y-2">
          <Textarea
            rows={3}
            maxLength={TRANSLATION_QUOTE_MAX}
            lang={locale}
            value={quote}
            onChange={(e) => setQuote(e.target.value)}
            aria-label={`Translated quote (${languageLabel(locale, "en")})`}
          />
          {story.detail && (
            <Input
              maxLength={TRANSLATION_DETAIL_MAX}
              lang={locale}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              aria-label={`Translated detail (${languageLabel(locale, "en")})`}
            />
          )}
          <p className="text-xs text-ink-500">Visitors still see this marked as a translation, with the original beneath it.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              loading={busy}
              disabled={!quote.trim()}
              onClick={() =>
                void run(
                  () => saveOverride({ storyId: story.id, locale, quote, detail: story.detail ? detail : "" }),
                  "Translation saved.",
                )
              }
            >
              Save translation
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
