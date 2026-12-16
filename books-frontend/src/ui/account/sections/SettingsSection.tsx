"use client";

import { useEffect, useState } from "react";
import { LifeBuoy, LogOut, MessageSquareHeart, PenLine } from "lucide-react";
import { useAuthStore, userLabel, userSecondaryLine } from "../../../state/authStore";
import { useProfileStore } from "../../../state/profileStore";
import { useSupportUiStore } from "../../../state/supportUiStore";
import { setSurveyOptOut } from "../../../platform/surveys";
import { saveWritingRules, type SavedWritingRules } from "../../../platform/writingRules";
import { ACCOUNT_RULES_MAX, ACCOUNT_RULES_MAX_CHARS } from "../../../core/story/accountRules";
import { Button } from "../../components/Button";
import { Field, Textarea } from "../../components/Input";
import { cn } from "../../lib/cn";
import { PaperCard, SheetSection } from "../parts";

/** Settings: who you are, how we may contact you, and where to get help. */
export function SettingsSection() {
  const user = useAuthStore((s) => s.user);
  const signOutUser = useAuthStore((s) => s.signOutUser);
  const openContact = useSupportUiStore((s) => s.openContact);
  if (!user) return null;

  const secondary = userSecondaryLine(user);
  const since = user.metadata?.creationTime ? new Date(user.metadata.creationTime) : null;

  return (
    <div className="space-y-10">
      <SheetSection title="Your details">
        <PaperCard spine="brand" className="flex flex-wrap items-center gap-5 p-5 sm:p-6">
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-50 font-editorial text-xl font-bold text-brand-700 ring-4 ring-brand-50/60"
          >
            {(userLabel(user)[0] ?? "?").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-editorial text-xl font-semibold text-ink-900">{userLabel(user)}</p>
            {secondary && <p className="truncate text-sm text-ink-500">{secondary}</p>}
            {since && !Number.isNaN(since.getTime()) && (
              <p className="mt-1 font-hand text-lg leading-none text-brand-600">
                writing with us since {since.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
              </p>
            )}
          </div>
          <Button variant="secondary" leftIcon={<LogOut className="size-4" />} onClick={() => void signOutUser()}>
            Sign out
          </Button>
        </PaperCard>
      </SheetSection>

      <SheetSection title="Your writing rules">
        <WritingRules />
      </SheetSection>

      <SheetSection title="Preferences">
        <SurveyPreference />
      </SheetSection>

      <SheetSection title="Help">
        <PaperCard className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-700">
            <LifeBuoy className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink-900">Questions about a book or an order?</p>
            <p className="mt-0.5 text-sm text-ink-500">Write to us and a real person will get back to you.</p>
          </div>
          <Button variant="secondary" onClick={() => openContact()}>
            Get in touch
          </Button>
        </PaperCard>
      </SheetSection>
    </div>
  );
}

/**
 * Whether we may ask the occasional question after a purchase — the same
 * preference the survey card's "don't ask again" sets, so it stays reversible.
 * Written through the backend route, the field's single writer.
 */
function SurveyPreference() {
  const optedOut = useProfileStore((s) => s.profile?.preferences?.surveyOptOut === true);
  const [busy, setBusy] = useState(false);
  const allowed = !optedOut;

  const toggle = async () => {
    setBusy(true);
    // No optimistic flip: the profile subscription pushes the new value.
    await setSurveyOptOut({ optOut: !optedOut });
    setBusy(false);
  };

  return (
    <PaperCard className="flex items-start gap-4 p-5 sm:p-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-magic-50 text-magic-600">
        <MessageSquareHeart className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p id="survey-pref-label" className="font-semibold text-ink-900">
          Occasional questions
        </p>
        <p className="mt-0.5 text-sm leading-relaxed text-ink-500">
          After a purchase we sometimes ask a question or two about who the book was for. Always optional.
        </p>
        <p className="mt-2 text-xs font-medium text-ink-500">
          {allowed ? "Fine to ask now and then." : "You've asked us not to. We won't."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={allowed}
        aria-labelledby="survey-pref-label"
        disabled={busy}
        onClick={() => void toggle()}
        className={cn(
          "relative mt-1 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-300 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/50 focus-visible:ring-offset-2 disabled:opacity-60",
          allowed ? "bg-brand-500" : "bg-ink-200",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "size-5 rounded-full bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)]",
            allowed ? "translate-x-6" : "translate-x-1",
          )}
        />
      </button>
    </PaperCard>
  );
}

/**
 * The parent's rules for every book they make: words ("Mama, not Mommy"),
 * things never to include, tone. Each book's own rules come first; these are
 * laid under them by the backend before every writing step.
 */
function WritingRules() {
  const stored = useProfileStore((s) => s.profile?.writingRules?.text ?? "");
  const [draft, setDraft] = useState(stored);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SavedWritingRules | null>(null);
  const [failed, setFailed] = useState(false);
  // A save elsewhere (another tab) arrives through the profile subscription.
  useEffect(() => setDraft(stored), [stored]);
  const changed = draft.trim() !== stored.trim();

  const save = async () => {
    setBusy(true);
    setFailed(false);
    const saved = await saveWritingRules(draft);
    setBusy(false);
    if (!saved) {
      setFailed(true);
      return;
    }
    setResult(saved);
    setDraft(saved.text);
  };

  return (
    <PaperCard className="flex items-start gap-4 p-5 sm:p-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
        <PenLine className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="font-semibold text-ink-900">Rules for every book</p>
          <p className="mt-0.5 text-sm leading-relaxed text-ink-500">
            How you want your stories written, one rule per line: the words your family uses, things never to include, the
            tone. They hold in every book and every edit. A rule you give one book wins over these.
          </p>
        </div>
        <Field label="Your rules" hint={`Up to ${ACCOUNT_RULES_MAX} rules. Safety rules for each age group always come first.`}>
          <Textarea
            value={draft}
            rows={5}
            maxLength={ACCOUNT_RULES_MAX_CHARS}
            placeholder={"Mama, not Mommy\nNo moral at the end\nNo princesses"}
            onChange={(e) => {
              setDraft(e.target.value);
              setResult(null);
            }}
          />
        </Field>
        {result && (result.refused.length > 0 || result.dropped.length > 0) && (
          <div className="space-y-1 text-sm text-ink-600">
            {result.refused.length > 0 && (
              <p>
                Left out, because they are about how the writer works, not about your story: {result.refused.map((r) => `“${r}”`).join(", ")}
              </p>
            )}
            {result.dropped.length > 0 && (
              <p>
                Only the first {ACCOUNT_RULES_MAX} are kept. Not saved: {result.dropped.map((r) => `“${r}”`).join(", ")}
              </p>
            )}
          </div>
        )}
        {failed && <p className="text-sm text-danger-600">Couldn't save your rules. Please try again.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="dark" size="sm" loading={busy} disabled={!changed} onClick={() => void save()}>
            Save rules
          </Button>
          {!changed && result && <span className="text-xs font-medium text-ink-500">Saved.</span>}
        </div>
      </div>
    </PaperCard>
  );
}
