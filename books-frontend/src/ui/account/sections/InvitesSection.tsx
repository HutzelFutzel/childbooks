"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Gift, Link2, Mail, Users, X } from "lucide-react";
import {
  fetchReferralOverview,
  sendReferralInvites,
  type InvitationView,
  type ReferralOverview,
  type RewardView,
  type SendResult,
} from "../../../platform/referrals";
import { Button } from "../../components/Button";
import { Input, Textarea } from "../../components/Input";
import { cn } from "../../lib/cn";
import { notify } from "../../lib/notify";
import { Chip, EmptyPage, LoadingLine, PaperCard, SheetSection, formatDay, type ChipTone } from "../parts";

const MAX_RECIPIENTS = 10;

/**
 * Invite friends: what both sides get (in the program's own configured words),
 * how to invite, and what happened since — each invitation with the promise it
 * was sent under, and every reward.
 */
export function InvitesSection() {
  const [overview, setOverview] = useState<ReferralOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [emails, setEmails] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchReferralOverview()
      .then(setOverview)
      .catch(() => setOverview(null))
      .finally(() => setLoading(false));
  }, []);

  const addresses = parseEmails(emails);
  const tooMany = addresses.length > MAX_RECIPIENTS;

  const send = async () => {
    if (addresses.length === 0 || tooMany) return;
    setSending(true);
    try {
      const res = await sendReferralInvites(addresses, personalMessage.trim() || undefined);
      setResults(res.results);
      const sent = res.results.filter((r) => r.outcome === "sent").length;
      if (sent > 0) {
        notify.success(sent === 1 ? "Invitation sent" : `${sent} invitations sent`, "We'll let you know the moment they join.");
        setEmails("");
        setPersonalMessage("");
        fetchReferralOverview().then(setOverview).catch(() => {});
      }
    } catch (err) {
      notify.error(err);
    } finally {
      setSending(false);
    }
  };

  const copyLink = () => {
    if (!overview) return;
    void navigator.clipboard.writeText(overview.shareUrl).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      },
      () => notify.error("Could not copy the link."),
    );
  };

  if (loading && !overview) return <LoadingLine>Loading your invitations…</LoadingLine>;
  if (!overview) {
    return (
      <EmptyPage
        icon={<Gift className="size-6" />}
        title="Invitations are resting"
        note="They aren't available right now. Please try again a little later."
      />
    );
  }

  return (
    <div className="space-y-10">
      <Offer overview={overview} />

      {overview.enabled && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <SheetSection title="Invite by email">
            {overview.canInvite ? (
              <PaperCard className="space-y-3 p-5">
                <label htmlFor="invite-emails" className="sr-only">
                  Email addresses
                </label>
                <Input
                  id="invite-emails"
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  placeholder="friend@example.com, another@example.com"
                  autoComplete="off"
                />
                <label htmlFor="invite-note" className="sr-only">
                  Personal note
                </label>
                <Textarea
                  id="invite-note"
                  value={personalMessage}
                  onChange={(e) => setPersonalMessage(e.target.value.slice(0, 500))}
                  placeholder="Add a note (optional) — a personal line gets opened far more often."
                  rows={3}
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-ink-500">
                    {overview.invitationsLeftToday > 0
                      ? `${overview.invitationsLeftToday} invitation${overview.invitationsLeftToday === 1 ? "" : "s"} left today`
                      : "You've used today's invitations — your link keeps working."}
                  </p>
                  <Button
                    loading={sending}
                    disabled={addresses.length === 0 || tooMany || overview.invitationsLeftToday === 0}
                    leftIcon={<Mail className="size-4" />}
                    onClick={() => void send()}
                  >
                    {addresses.length > 1 ? `Send ${addresses.length} invitations` : "Send invitation"}
                  </Button>
                </div>
                {tooMany && <p className="text-xs text-danger-600">Up to {MAX_RECIPIENTS} addresses at a time, please.</p>}
                {results && <SendResults results={results} />}
              </PaperCard>
            ) : (
              <p className="rounded-2xl bg-accent-50 px-4 py-3 text-sm text-accent-900">
                {overview.cannotInviteReason ?? "Invitations aren't available for your account yet."}
              </p>
            )}
          </SheetSection>

          <SheetSection title="Or share your link">
            <PaperCard spine="accent" className="p-5">
              <p className="text-sm text-ink-500">Paste it anywhere — the reward follows the link.</p>
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-paper-200 p-1.5 pl-3.5 ring-1 ring-paper-400">
                <Link2 className="size-4 shrink-0 text-ink-400" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-700">{overview.shareUrl}</span>
                <button
                  type="button"
                  onClick={copyLink}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-brand-400/50",
                    copied ? "bg-success-600 text-white" : "bg-white text-ink-800 shadow-sm hover:bg-ink-50",
                  )}
                  aria-live="polite"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </PaperCard>
          </SheetSection>
        </div>
      )}

      {overview.invitations.length > 0 && (
        <SheetSection title="Your invitations" aside={`${overview.invitations.length} sent`}>
          <ul className="space-y-3">
            {overview.invitations.map((inv) => (
              <InvitationRow key={inv.id} invitation={inv} />
            ))}
          </ul>
        </SheetSection>
      )}

      {overview.rewards.length > 0 && (
        <SheetSection title="Your rewards">
          <ul className="space-y-3">
            {overview.rewards.map((reward) => (
              <RewardRow key={reward.id} reward={reward} />
            ))}
          </ul>
        </SheetSection>
      )}
    </div>
  );
}

/** The deal, as a warm letter with one ticket for each side. */
function Offer({ overview }: { overview: ReferralOverview }) {
  if (!overview.enabled) {
    return (
      <EmptyPage
        icon={<Users className="size-6" />}
        title="Our invite program is paused"
        note="Invitations you've already sent still count."
      />
    );
  }
  return (
    <section className="relative isolate overflow-hidden rounded-[28px] bg-accent-100 px-6 py-7 sm:px-9 sm:py-9">
      <div
        aria-hidden
        className="absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-brand-300)_60%,transparent),transparent_68%)]"
      />
      <Gift aria-hidden className="absolute top-7 right-7 size-10 rotate-12 text-accent-500/70" />
      <p className="font-hand text-2xl text-accent-800">Share the magic</p>
      <h2 className="mt-1 max-w-xl font-editorial text-[1.75rem] leading-tight font-semibold text-accent-900">
        {overview.headline}
      </h2>
      {overview.subline && <p className="mt-2 max-w-xl text-[15px] text-accent-800">{overview.subline}</p>}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {overview.referredSummary && (
          <Ticket label="Your friend gets" value={overview.referredSummary} notes={overview.referredNotes} />
        )}
        {overview.referrerSummary && (
          <Ticket label="You get" value={overview.referrerSummary} notes={overview.referrerNotes} />
        )}
      </div>
    </section>
  );
}

function Ticket({ label, value, notes }: { label: string; value: string; notes?: string[] }) {
  return (
    <div className="relative rounded-2xl border-2 border-dashed border-accent-300 bg-white/85 px-4 py-3.5">
      <p className="text-xs font-semibold tracking-[0.12em] text-accent-800 uppercase">{label}</p>
      <p className="mt-1 font-editorial text-lg font-semibold text-ink-900">{value}</p>
      {notes && notes.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {notes.map((note) => (
            <li key={note} className="text-xs text-ink-500">
              * {note}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const OUTCOME_COPY: Record<SendResult["outcome"], { text: string; tone: "ok" | "warn" | "bad" }> = {
  sent: { text: "Invitation sent", tone: "ok" },
  invalid: { text: "That address doesn't look right", tone: "bad" },
  self: { text: "That's your own address", tone: "warn" },
  already_member: { text: "Already has an account", tone: "warn" },
  recently_invited: { text: "Someone invited them recently", tone: "warn" },
  declined: { text: "They asked not to be invited", tone: "warn" },
  limit: { text: "Daily invitation limit reached", tone: "warn" },
  failed: { text: "We couldn't send this one — please try again", tone: "bad" },
};

function SendResults({ results }: { results: SendResult[] }) {
  return (
    <ul className="space-y-1.5 border-t border-dashed border-ink-200 pt-3">
      {results.map((r) => {
        const copy = OUTCOME_COPY[r.outcome];
        return (
          <li key={`${r.email}_${r.outcome}`} className="flex items-center gap-2 text-xs">
            {copy.tone === "ok" ? (
              <Check className="size-3.5 shrink-0 text-success-600" />
            ) : (
              <X className={cn("size-3.5 shrink-0", copy.tone === "bad" ? "text-danger-500" : "text-accent-500")} />
            )}
            <span className="truncate font-medium text-ink-700">{r.email}</span>
            <span className="text-ink-500">— {copy.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

const STATUS: Record<InvitationView["status"], { label: string; tone: ChipTone }> = {
  pending: { label: "Waiting for them", tone: "amber" },
  accepted: { label: "Joined", tone: "emerald" },
  expired: { label: "Expired", tone: "neutral" },
  void: { label: "Withdrawn", tone: "neutral" },
  blocked: { label: "On hold", tone: "neutral" },
};

function InvitationRow({ invitation }: { invitation: InvitationView }) {
  const status = STATUS[invitation.status];
  const steps = [
    { label: "Joined", done: invitation.progress.signedUp },
    { label: "Confirmed email", done: invitation.progress.verified },
    { label: "Made a book", done: invitation.progress.activated },
    { label: "First purchase", done: invitation.progress.purchased },
  ];
  return (
    <PaperCard as="li" spine={invitation.status === "accepted" ? "emerald" : invitation.status === "pending" ? "amber" : "ink"} className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink-900">{invitation.recipientEmail ?? "Shared link"}</p>
          {/* The promise this invitation was SENT under — not today's offer. */}
          {invitation.referrerSummary && <p className="mt-0.5 text-sm text-ink-500">You earn {invitation.referrerSummary}</p>}
          {invitation.referrerNotes.length > 0 && (
            <p className="mt-0.5 text-xs text-ink-400">* {invitation.referrerNotes.join(" · ")}</p>
          )}
        </div>
        <Chip tone={status.tone}>{status.label}</Chip>
      </div>
      {invitation.status === "accepted" && (
        <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {steps.map((s) => (
            <li
              key={s.label}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium",
                s.done ? "bg-success-50 text-success-800" : "bg-ink-50 text-ink-500",
              )}
            >
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-full",
                  s.done ? "bg-success-500 text-white" : "border border-dashed border-ink-300",
                )}
              >
                {s.done && <Check className="size-2.5" />}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      )}
      {invitation.status === "pending" && invitation.expiresAt > 0 && (
        <p className="mt-2 text-xs text-ink-500">
          Expires {formatDay(invitation.expiresAt)}
          {invitation.remindersSent > 0 ? " · reminder sent" : ""}
        </p>
      )}
    </PaperCard>
  );
}

function RewardRow({ reward }: { reward: RewardView }) {
  const granted = reward.status === "granted";
  return (
    <PaperCard as="li" className="flex items-start gap-4 p-4 sm:p-5">
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl",
          granted ? "bg-accent-100 text-accent-700" : "bg-ink-50 text-ink-500",
        )}
      >
        <Gift className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-900">{reward.summary}</p>
        <p className="mt-0.5 text-sm text-ink-500">
          {granted
            ? reward.used
              ? "Used"
              : reward.expiresAt
                ? `Ready to use — expires ${formatDay(reward.expiresAt)}`
                : "Added to your account"
            : reward.status === "review"
              ? "We're double-checking this one"
              : reward.status === "clawed_back"
                ? "Reversed (the purchase was refunded)"
                : reward.unlocks}
        </p>
      </div>
      <span className="shrink-0 text-xs text-ink-500">{formatDay(reward.at)}</span>
    </PaperCard>
  );
}

function parseEmails(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
