"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Clock, Mail, RotateCcw, UserRound } from "lucide-react";
import { Badge } from "../../../components/Badge";
import { Button, ButtonLink } from "../../../components/Button";
import { backendFetch } from "../../../../platform/backend";
import { CONTACT_TOPICS, contactTopic, type ContactTopicId } from "../../../../core/contact/topics";
import type { ContactMessage, ContactMessageStatus } from "../../../../core/contact/message";
import { LoadingState } from "../../LoadingState";
import { useUrlState } from "../../useUrlState";
import { fmtDateTime, fmtRelative } from "../../analysis/format";
import { FilterChips, Panel, SearchField, fmtAge, type ChipOption } from "../../analysis/kit";

type StatusFilter = ContactMessageStatus | "all";
type TopicFilter = ContactTopicId | "any";
const STATUSES: readonly StatusFilter[] = ["new", "handled", "all"];
const TOPICS: readonly TopicFilter[] = ["any", ...CONTACT_TOPICS.map((t) => t.id)];

/** GDPR requests must be answered within a month (Art. 12(3)). */
const PRIVACY_DEADLINE_MS = 30 * 24 * 60 * 60 * 1000;

async function safeError(res: Response): Promise<string | null> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    return json.error?.message ?? null;
  } catch {
    return null;
  }
}

async function fetchMessages(status: StatusFilter): Promise<ContactMessage[]> {
  const qs = status === "all" ? "?limit=200" : `?status=${status}&limit=200`;
  const res = await backendFetch(`/admin/contact/messages${qs}`);
  if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load messages.");
  return ((await res.json()) as { messages?: ContactMessage[] }).messages ?? [];
}

/**
 * Customers → Contact inbox: the public /contact form's submissions. The site
 * publishes no email address, so this list (and the Slack ping at submit time)
 * is the only place they're seen. Reply from your own mail client, then mark
 * the message handled.
 *
 * Reads/writes go through the admin-gated backend (`/admin/contact/messages*`) —
 * the collection itself is deny-all in `firestore.rules`.
 */
export function ContactInboxTab() {
  const [status, setStatus] = useUrlState<StatusFilter>("status", "new", STATUSES);
  const [topic, setTopic] = useUrlState<TopicFilter>("topic", "any", TOPICS);
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [newCount, setNewCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingRef, setPendingRef] = useState<string | null>(null);

  const load = useCallback(async (s: StatusFilter) => {
    setLoading(true);
    try {
      const list = await fetchMessages(s);
      setMessages(list);
      if (s === "new") setNewCount(list.length);
      else void fetchMessages("new").then((l) => setNewCount(l.length)).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load messages.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(status);
  }, [status, load]);

  const setHandled = async (ref: string, handled: boolean) => {
    setPendingRef(ref);
    try {
      const res = await backendFetch(`/admin/contact/messages/${encodeURIComponent(ref)}/handled`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handled }),
      });
      if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update this message.");
      const json = (await res.json()) as { message: ContactMessage };
      // Leave the current filter's list without a refetch, unless it shows everything.
      setMessages((prev) => (status === "all" ? prev.map((m) => (m.ref === ref ? json.message : m)) : prev.filter((m) => m.ref !== ref)));
      setNewCount((n) => (n === null ? n : n + (handled ? -1 : 1)));
      toast.success(handled ? "Marked handled." : "Moved back to New.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update this message.");
    } finally {
      setPendingRef(null);
    }
  };

  const topicCounts = useMemo(() => {
    const n: Partial<Record<TopicFilter, number>> = { any: messages.length };
    for (const m of messages) n[contactTopic(m.topic).id] = (n[contactTopic(m.topic).id] ?? 0) + 1;
    return n;
  }, [messages]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = messages.filter(
      (m) =>
        (topic === "any" || contactTopic(m.topic).id === topic) &&
        (!q || [m.ref, m.name, m.email, m.message].some((v) => v?.toLowerCase().includes(q))),
    );
    // Open, time-boxed requests first: a deadline is the one thing that can't wait.
    return rows.sort((a, b) => {
      const ua = a.status === "new" && contactTopic(a.topic).timeSensitive ? 1 : 0;
      const ub = b.status === "new" && contactTopic(b.topic).timeSensitive ? 1 : 0;
      return ub - ua || b.createdAt - a.createdAt;
    });
  }, [messages, topic, query]);

  const statusChips: ChipOption<StatusFilter>[] = [
    { id: "new", label: "New", count: newCount ?? undefined, urgent: true },
    { id: "handled", label: "Handled" },
    { id: "all", label: "All" },
  ];
  const topicChips: ChipOption<TopicFilter>[] = TOPICS.filter((t) => t === "any" || t === topic || (topicCounts[t] ?? 0) > 0).map((t) => ({
    id: t,
    label: t === "any" ? "Any topic" : contactTopic(t).label,
    count: t === "any" ? undefined : topicCounts[t] ?? 0,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <FilterChips label="Status" options={statusChips} value={status} onChange={setStatus} />
          {topicChips.length > 2 && <FilterChips label="Topic" options={topicChips} value={topic} onChange={setTopic} />}
        </div>
        <SearchField className="w-full sm:w-72" value={query} onChange={setQuery} placeholder="Search name, email, text or reference" />
      </div>

      {loading ? (
        <LoadingState label="Loading messages…" className="min-h-48" />
      ) : shown.length === 0 ? (
        <Panel bodyClassName="flex flex-col items-center gap-2 px-4 py-12 text-center">
          <CheckCircle2 aria-hidden className="size-8 text-success-500" />
          <p className="text-sm font-semibold text-ink-800">
            {query || topic !== "any" ? "No messages match." : status === "new" ? "Inbox zero — nothing waiting for a reply." : "Nothing here."}
          </p>
          <p className="max-w-md text-sm text-ink-500">
            Messages from the public contact form land here and in Slack. The site publishes no email address, so this is the only
            place they&apos;re seen.
          </p>
        </Panel>
      ) : (
        <ul className="space-y-3">
          {shown.map((m) => (
            <MessageCard key={m.ref} message={m} busy={pendingRef === m.ref} onToggleHandled={() => void setHandled(m.ref, m.status !== "handled")} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MessageCard({ message: m, busy, onToggleHandled }: { message: ContactMessage; busy: boolean; onToggleHandled: () => void }) {
  const meta = contactTopic(m.topic);
  const handled = m.status === "handled";
  const mailto = `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${meta.label} (${m.ref})`)}`;
  const deadlineLeft = meta.timeSensitive && !handled ? m.createdAt + PRIVACY_DEADLINE_MS - Date.now() : null;

  return (
    <li className={`rounded-2xl border bg-white p-4 ${handled ? "border-ink-100" : meta.timeSensitive ? "border-accent-200" : "border-ink-100"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-ink-900">{m.name}</p>
            <Badge tone={handled ? "neutral" : "brand"}>{meta.label}</Badge>
            {deadlineLeft !== null && (
              <Badge tone={deadlineLeft < 7 * 86_400_000 ? "danger" : "accent"}>
                <Clock aria-hidden className="size-3" />
                {deadlineLeft > 0 ? `Answer within ${fmtAge(deadlineLeft)}` : `Overdue by ${fmtAge(-deadlineLeft)}`}
              </Badge>
            )}
            {handled && <Badge tone="success">Handled</Badge>}
          </div>
          <p className="mt-0.5 text-sm text-ink-500">
            {m.email} · <span title={fmtDateTime(m.createdAt)}>{fmtRelative(m.createdAt)}</span> ·{" "}
            <span className="font-mono text-xs">{m.ref}</span>
          </p>
        </div>
      </div>

      <p className={`mt-3 whitespace-pre-wrap text-sm leading-relaxed ${handled ? "text-ink-500" : "text-ink-700"}`}>{m.message}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <ButtonLink href={mailto} size="sm" variant={handled ? "ghost" : "secondary"} leftIcon={<Mail className="size-4" />}>
          Reply by email
        </ButtonLink>
        <ButtonLink href={`/admin/customers/users?search=${encodeURIComponent(m.email)}`} size="sm" variant="ghost" leftIcon={<UserRound className="size-4" />}>
          {m.uid ? "Open customer" : "Find customer"}
        </ButtonLink>
        {meta.id === "privacy" && !handled && (
          <ButtonLink href="/admin/customers/data-requests" size="sm" variant="ghost">
            Data requests
          </ButtonLink>
        )}
        <Button
          className="ml-auto"
          variant={handled ? "ghost" : "dark"}
          size="sm"
          loading={busy}
          onClick={onToggleHandled}
          leftIcon={handled ? <RotateCcw className="size-4" /> : <CheckCircle2 className="size-4" />}
        >
          {handled ? "Move back to New" : "Mark handled"}
        </Button>
      </div>
      {handled && m.handledAt && <p className="mt-2 text-xs text-ink-400">Handled {fmtRelative(m.handledAt)}</p>}
    </li>
  );
}
