"use client";

/**
 * Pieces of Marketing → Tracked links that live next to the list: a link's
 * details (who clicks, the coupon it carries), the channel list editor and the
 * ad spend log. Kept apart so `TrackedLinksTab.tsx` stays the list and form.
 *
 * Same visual language as the rest of Growth & Marketing (`editorKit.tsx`):
 * flat titled sections, `Notice` for messages, icon-only actions as labelled
 * ghost buttons.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Ticket, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrackedLinkClickDetail } from "../../../../core/analytics/clickContext";
import type { AdSpendEntry } from "../../../../core/config/adSpend";
import {
  LINK_CHANNEL_MEDIUMS,
  allLinkChannels,
  isLinkChannelId,
  linkChannel,
  normalizeChannelId,
  type LinkChannel,
  type LinkChannelMedium,
  type LinkCouponsResponse,
  type TrackedLinkListItem,
} from "../../../../core/config/trackedLinks";
import {
  addAdSpend,
  deleteAdSpend,
  loadAdSpend,
  loadLinkClickDetail,
  loadLinkCoupons,
  saveLinkChannels,
  setLinkCoupon,
} from "../../../../platform/trackedLinks";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { Drawer } from "../../../components/Drawer";
import { Field, Input } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { Select } from "../../../components/Select";
import { Tabs } from "../../../components/Tabs";
import { ClickBreakdown } from "../../analysis/ClickBreakdown";
import { fmtDayKey, fmtNumber } from "../../analysis/format";
import { useUnsavedChanges } from "../../unsavedChanges";
import { FormSection, Metric, Notice } from "./editorKit";

const TOOLTIP_STYLE: React.CSSProperties = {
  borderRadius: 12,
  border: "1px solid #eef0f3",
  boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
  fontSize: 12,
};

// ---- Link details ------------------------------------------------------------------

export function LinkDetailsDrawer({
  link,
  channels,
  readOnly,
  onClose,
  actions,
}: {
  link: TrackedLinkListItem;
  channels: LinkChannel[];
  readOnly: boolean;
  onClose: () => void;
  /** Optional buttons shown under the title (e.g. Copy link, Edit). */
  actions?: ReactNode;
}) {
  const [days, setDays] = useState(30);
  const [detail, setDetail] = useState<TrackedLinkClickDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    loadLinkClickDetail(link.slug, days)
      .then((d) => live && setDetail(d))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load details."));
    return () => {
      live = false;
    };
  }, [link.slug, days]);

  const chart = useMemo(
    () => (detail?.daily ?? []).map((d) => ({ label: fmtDayKey(d.day), clicks: d.clicks, visitors: d.unique })),
    [detail],
  );

  return (
    <Drawer open onClose={onClose} side="right" title={link.label} widthClass="max-w-3xl">
      <div className="space-y-6 p-4">
        <div className="space-y-3">
          <div className="min-w-0">
            <p className="break-all font-mono text-sm text-ink-900">{link.shortUrl.replace(/^https?:\/\//, "")}</p>
            <p className="text-sm text-ink-500">
              {linkChannel(link.channel, channels).label}
              {link.campaign ? ` · ${link.campaign}` : ""} · leads to {link.destination}
            </p>
            {link.note && <p className="mt-1 text-sm text-ink-600">{link.note}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-4">
          <h3 className="text-sm font-semibold text-ink-900">Clicks</h3>
          <Tabs
            items={[
              { id: "7", label: "7 days" },
              { id: "30", label: "30 days" },
              { id: "90", label: "90 days" },
            ]}
            value={String(days)}
            onChange={(id) => setDays(Number(id))}
          />
        </div>

        {error && (
          <Notice tone="danger" title="Couldn't load">
            {error}
          </Notice>
        )}
        {!detail && !error && (
          <div className="flex items-center gap-2 text-sm text-ink-400">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Loading…
          </div>
        )}

        {detail && (
          <>
            <div className="grid gap-2 sm:grid-cols-4">
              <Metric label="Clicks" value={fmtNumber(detail.clicks)} hint="every open counts" />
              <Metric label="Visitors" value={fmtNumber(detail.unique)} hint="different people per day" />
              <Metric label="Started a book" value={fmtNumber(link.accounts.guestBooks)} hint="as a guest, all time" />
              <Metric label="New accounts" value={fmtNumber(link.accounts.firstTouch)} hint="found us here first, all time" />
            </div>

            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f2f4" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#9aa1ab" }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9aa1ab" }} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="clicks" name="Clicks" fill="#c7d2fe" />
                  <Bar dataKey="visitors" name="Visitors" fill="#6366f1" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-ink-900">Who clicks</h3>
              <ClickBreakdown breakdown={detail.breakdown} />
              <p className="text-xs leading-relaxed text-ink-400">
                Counted without cookies and without storing anything about a person: each detail is only added to a
                total. {detail.daysWithoutBreakdown > 0
                  ? `${detail.daysWithoutBreakdown} earlier day${detail.daysWithoutBreakdown === 1 ? "" : "s"} only have totals (before details were recorded).`
                  : ""}
              </p>
            </div>
          </>
        )}

        <div className="border-t border-ink-100 pt-4">
          <LinkCouponSection slug={link.slug} readOnly={readOnly} />
        </div>
      </div>
    </Drawer>
  );
}

// ---- Coupon on a link --------------------------------------------------------------

export function LinkCouponSection({ slug, readOnly }: { slug: string; readOnly: boolean }) {
  const [data, setData] = useState<LinkCouponsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    loadLinkCoupons(slug)
      .then((d) => live && setData(d))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load coupons."));
    return () => {
      live = false;
    };
  }, [slug]);

  const linked = data?.options.find((o) => o.linked) ?? null;
  const covering = data?.options.filter((o) => o.coversAllLinks && o.status === "active") ?? [];
  const choosable = data?.options.filter((o) => !o.coversAllLinks) ?? [];
  const canEdit = !!data?.canEdit && !readOnly;

  const choose = async (couponId: string | null) => {
    setBusy(true);
    try {
      setData(await setLinkCoupon(slug, couponId));
      toast.success(couponId ? "Coupon attached" : "Coupon removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change the coupon.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormSection
      title="Discount for people who come through this link"
      description="An automatic coupon added to their account when they sign up."
      help={
        <>
          Coupons are made in Marketing → Coupons (choose “given automatically”); here you only pick which one this
          link hands out.
          {linked
            ? " Visitors through this link may keep the link on their device before answering the cookie banner, so the discount isn't lost."
            : ""}
        </>
      }
      action={<Ticket aria-hidden className="size-4 shrink-0 text-ink-400" />}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      {!data && !error && <Loader2 aria-label="Loading coupons" className="size-4 animate-spin text-ink-400" />}
      {data && (
        <div className="space-y-2">
          {canEdit ? (
            <Select
              aria-label="Coupon for this link"
              value={linked?.id ?? ""}
              disabled={busy}
              onChange={(e) => void choose(e.target.value || null)}
              options={[
                { value: "", label: "No coupon" },
                ...choosable.map((o) => ({
                  value: o.id,
                  label: `${o.name} — ${o.summary}${o.status !== "active" ? ` (${o.status})` : ""}`,
                })),
              ]}
            />
          ) : (
            <p className="text-sm text-ink-800">{linked ? `${linked.name} — ${linked.summary}` : "No coupon"}</p>
          )}
          {linked && linked.status !== "active" && (
            <Notice tone="warning">This coupon is {linked.status}: nobody gets it until it&apos;s active.</Notice>
          )}
          {linked && linked.otherTargets.length > 0 && (
            <p className="text-xs text-ink-500">Also given to people arriving via: {linked.otherTargets.join(", ")}.</p>
          )}
          {covering.length > 0 && (
            <p className="text-xs text-ink-500">
              Already applies to everyone arriving through a link: {covering.map((c) => c.name).join(", ")}.
            </p>
          )}
          {data && !data.canEdit && !readOnly && (
            <p className="text-xs text-ink-400">Changing it needs write access to Marketing → Coupons.</p>
          )}
        </div>
      )}
    </FormSection>
  );
}

// ---- Channels ----------------------------------------------------------------------

export function ChannelsDialog({
  channels,
  links,
  onClose,
  onSaved,
}: {
  channels: LinkChannel[];
  links: TrackedLinkListItem[];
  onClose: () => void;
  onSaved: (channels: LinkChannel[]) => void;
}) {
  const [list, setList] = useState<LinkChannel[]>(channels);
  const [name, setName] = useState("");
  const [medium, setMedium] = useState<LinkChannelMedium>("social");
  const [where, setWhere] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const id = normalizeChannelId(name);
  const idProblem = !name.trim()
    ? null
    : id.length < 2
      ? "Use at least two letters."
      : isLinkChannelId(id) || list.some((c) => c.id === id)
        ? "This channel already exists."
        : null;
  const used = (cid: string) => links.filter((l) => l.channel === cid).length;
  const dirty = JSON.stringify(list) !== JSON.stringify(channels);
  useUnsavedChanges(dirty, { save: () => save() });

  const add = () => {
    if (!name.trim() || idProblem) return;
    setList((l) => [...l, { id, label: name.trim(), medium, whereToPaste: where.trim() }]);
    setName("");
    setWhere("");
  };

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await saveLinkChannels(list));
      toast.success("Channels saved");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Channels"
      size="max-w-2xl"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
            Save channels
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-600">
          Reports group links by channel. Add your own for places that aren&apos;t listed, e.g. Snapchat, a parenting
          forum, or flyers at nurseries.
        </p>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-500">Built in</p>
          <div className="flex flex-wrap gap-1.5">
            {allLinkChannels([]).map((c) => (
              <Badge key={c.id} tone="neutral" className="px-2 py-0 text-xs">
                {c.label}
              </Badge>
            ))}
          </div>
        </div>

        {list.length > 0 && (
          <ul aria-label="Your channels" className="divide-y divide-ink-100 rounded-2xl ring-1 ring-ink-100">
            {list.map((c) => {
              const n = used(c.id);
              return (
                <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink-800">{c.label}</p>
                    <p className="text-xs text-ink-400">
                      utm_source={c.id} · {LINK_CHANNEL_MEDIUMS.find((m) => m.id === c.medium)?.label ?? c.medium}
                      {n > 0 ? ` · used by ${n} link${n === 1 ? "" : "s"}` : ""}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="px-2"
                    disabled={n > 0}
                    title={n > 0 ? "Move its links to another channel first" : "Remove"}
                    aria-label={n > 0 ? `Can't remove ${c.label}: move its links to another channel first` : `Remove ${c.label}`}
                    onClick={() => setList((l) => l.filter((x) => x.id !== c.id))}
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="space-y-3 rounded-2xl bg-ink-50/60 p-4 ring-1 ring-ink-100">
          <h3 className="text-sm font-semibold text-ink-900">Add a channel</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="ch-name" error={idProblem ?? undefined} hint={name && !idProblem ? `Reports show it as “${name.trim()}”, links send utm_source=${id}.` : undefined}>
              <Input id="ch-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Snapchat" maxLength={40} />
            </Field>
            <Field label="Kind" htmlFor="ch-medium" tip="Lets other analytics tools sort the visits.">
              <Select
                id="ch-medium"
                value={medium}
                onChange={(e) => setMedium(e.target.value as LinkChannelMedium)}
                options={LINK_CHANNEL_MEDIUMS.map((m) => ({ value: m.id, label: m.label }))}
              />
            </Field>
          </div>
          <Field label="Where to put the link (optional)" htmlFor="ch-where" hint="Shown to whoever creates a link for this channel.">
            <Input id="ch-where" value={where} onChange={(e) => setWhere(e.target.value)} maxLength={300} />
          </Field>
          <Button size="sm" variant="secondary" leftIcon={<Plus className="size-4" />} onClick={add} disabled={!name.trim() || !!idProblem}>
            Add
          </Button>
        </div>

        {problem && (
          <Notice tone="danger" title="Couldn't save">
            {problem}
          </Notice>
        )}
      </div>
    </Modal>
  );
}

// ---- Ad spend ----------------------------------------------------------------------

function monthRange(month: string): { fromDay: string; toDay: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { fromDay: `${month}-01`, toDay: `${month}-${String(last).padStart(2, "0")}` };
}

export function AdSpendDialog({
  channels,
  campaigns,
  readOnly,
  onClose,
}: {
  channels: LinkChannel[];
  campaigns: string[];
  readOnly: boolean;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<AdSpendEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [channel, setChannel] = useState("");
  const [campaign, setCampaign] = useState("");
  const [month, setMonth] = useState(thisMonth);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadAdSpend()
      .then(setEntries)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load."));
  }, []);

  const amountUsd = Number(amount.replace(",", "."));
  const canAdd = !!channel && /^\d{4}-\d{2}$/.test(month) && Number.isFinite(amountUsd) && amountUsd > 0 && !saving;

  const add = async () => {
    setSaving(true);
    try {
      const entry = await addAdSpend({
        channel,
        campaign: campaign.trim() || null,
        ...monthRange(month),
        amountUsd,
        note: note.trim() || undefined,
      });
      setEntries((e) => [entry, ...(e ?? [])]);
      setAmount("");
      setNote("");
      toast.success("Spend added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteAdSpend(id);
      setEntries((e) => (e ?? []).filter((x) => x.id !== id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete.");
    }
  };

  return (
    <Modal open onClose={onClose} title="Ad spend" size="max-w-2xl" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-600">
          What you paid per channel and month (US dollars), e.g. TikTok ads or an influencer fee. Analysis → Channels
          then shows the cost per new account and whether the channel pays for itself.
        </p>

        {!readOnly && (
          <div className="space-y-3 rounded-2xl bg-ink-50/60 p-4 ring-1 ring-ink-100">
            <h3 className="text-sm font-semibold text-ink-900">Add spend</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Channel" required htmlFor="sp-channel">
                <Select
                  id="sp-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  options={[
                    { value: "", label: "Choose…", disabled: true },
                    ...allLinkChannels(channels).map((c) => ({ value: c.id, label: c.label })),
                  ]}
                />
              </Field>
              <Field label="Campaign (optional)" htmlFor="sp-campaign" tip="Only if the money was for one campaign.">
                <Input id="sp-campaign" list="sp-campaigns" value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={60} />
                <datalist id="sp-campaigns">
                  {campaigns.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="Month" required htmlFor="sp-month" tip="Spread evenly over the month's days.">
                <Input id="sp-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
              </Field>
              <Field label="Amount (USD)" required htmlFor="sp-amount">
                <Input id="sp-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="250" />
              </Field>
            </div>
            <Field label="Note (optional)" htmlFor="sp-note">
              <Input id="sp-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Spark Ads, 3 videos" />
            </Field>
            <Button size="sm" variant="secondary" leftIcon={<Plus className="size-4" />} onClick={() => void add()} disabled={!canAdd} loading={saving}>
              Add spend
            </Button>
          </div>
        )}

        {error && <Notice tone="danger">{error}</Notice>}
        {!entries && !error && <Loader2 aria-label="Loading" className="size-4 animate-spin text-ink-400" />}
        {entries && entries.length === 0 && <p className="text-sm text-ink-400">Nothing entered yet.</p>}
        {entries && entries.length > 0 && (
          <ul aria-label="Spend entries" className="divide-y divide-ink-100 rounded-2xl ring-1 ring-ink-100">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="text-ink-800">
                    {linkChannel(e.channel, channels).label}
                    {e.campaign ? <span className="text-ink-500"> · {e.campaign}</span> : null}
                  </p>
                  <p className="text-xs text-ink-400">
                    {e.fromDay} – {e.toDay}
                    {e.note ? ` · ${e.note}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-ink-800">${e.amountUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="px-2"
                      onClick={() => void remove(e.id)}
                      aria-label="Delete entry"
                      title="Delete entry"
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
