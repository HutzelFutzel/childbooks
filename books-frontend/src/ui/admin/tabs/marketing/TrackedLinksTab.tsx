"use client";

/**
 * Marketing → Tracked links.
 *
 * Built for marketers with no tracking background: the form asks what the link
 * is FOR (bio, single post, partner, print) before anything technical, every
 * number has a one-sentence explanation, and nothing that would break a
 * published link (changing the address, deleting) is offered at all.
 *
 * The model and every rule live in `core/config/trackedLinks.ts`.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  DollarSign,
  Layers,
  Check,
  Copy,
  CopyPlus,
  Download,
  HelpCircle,
  Link2,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  LINK_USAGES,
  LINK_USAGE_META,
  allLinkChannels,
  clicksInLastDays,
  linkChannel,
  linkShortUrl,
  linkSlugProblem,
  linkUtm,
  normalizeLinkDestination,
  normalizeLinkSlug,
  suggestLinkSlug,
  type LinkChannel,
  type LinkChannelId,
  type LinkUsage,
  type TrackedLink,
  type TrackedLinkListItem,
  type TrackedLinkListResponse,
} from "../../../../core/config/trackedLinks";
import { landingPath, type LandingPage } from "../../../../core/config/landingPages";
import {
  createTrackedLink,
  downloadTrackedLinkQr,
  loadTrackedLinks,
  setTrackedLinkArchived,
  trackedLinkQrPreview,
  updateTrackedLink,
} from "../../../../platform/trackedLinks";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { useAuthStore } from "../../../../state/authStore";
import { useAdminTab } from "../../adminTabStore";
import { Button } from "../../../components/Button";
import { Badge } from "../../../components/Badge";
import { Callout } from "../../../components/Callout";
import { EmptyState } from "../../../components/EmptyState";
import { InfoHint } from "../../../components/InfoHint";
import { Field, Input, Textarea } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { OptionCard } from "../../../components/OptionCard";
import { Select } from "../../../components/Select";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { Disclosure } from "../products/parts";
import { fmtNumber, fmtRelative } from "../../analysis/format";
import { AdSpendDialog, ChannelsDialog, LinkCouponSection, LinkDetailsDrawer } from "./linkExtras";

const INTRO_DISMISSED_KEY = "admin.links.introDismissed";

/** Pages every site has. Landing pages are added from the CMS when readable. */
const BASE_DESTINATIONS: { label: string; path: string }[] = [
  { label: "Homepage", path: "/" },
  { label: "Create a book", path: "/studio" },
  { label: "Pricing", path: "/pricing" },
  { label: "Print prices", path: "/print-pricing" },
  { label: "Blog", path: "/blog" },
];

/** Explanations shown next to each number. One place, so list and groups agree. */
const METRIC_HELP = {
  clicks:
    "How often the link was opened. One person opening it twice counts twice. Link previews and bots are not counted. Below: different visitors in the last 30 days, counted per day without cookies.",
  guestBooks:
    "Visitors who came through this link and started a book before creating an account. Shows whether people from a channel try the product at all. Only a count is kept, nothing about the person.",
  firstTouch:
    "Accounts whose very first visit came through this link. This is the number to judge a channel by: these people found us here.",
  anyTouch:
    "Accounts that came through this link at some point, including people who already knew us and came back this way.",
} as const;

function readIntroDismissed(): boolean {
  try {
    return window.localStorage.getItem(INTRO_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeIntroDismissed(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(INTRO_DISMISSED_KEY, "1");
    else window.localStorage.removeItem(INTRO_DISMISSED_KEY);
  } catch {
    /* per-viewer convenience only */
  }
}

async function copyText(value: string, what = "Link"): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${what} copied`);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it manually.");
  }
}

type GroupBy = "channel" | "campaign" | "none";

type DialogState =
  | { mode: "create"; draft?: Partial<LinkDraft> }
  | { mode: "edit"; link: TrackedLinkListItem }
  | null;

export function TrackedLinksTab() {
  const readOnly = useReadOnly();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);
  const [data, setData] = useState<TrackedLinkListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [channel, setChannel] = useState<LinkChannelId | "all">("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupBy>("channel");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [created, setCreated] = useState<{ link: TrackedLink; shortUrl: string } | null>(null);
  const [destinations, setDestinations] = useState(BASE_DESTINATIONS);
  const [details, setDetails] = useState<TrackedLinkListItem | null>(null);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [spendOpen, setSpendOpen] = useState(false);

  useEffect(() => setIntroOpen(!readIntroDismissed()), []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadTrackedLinks());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the links.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Published landing pages make the best destinations. Marketers without the
  // landing-pages permission just get the base list.
  useEffect(() => {
    let cancelled = false;
    useAppConfigStore
      .getState()
      .loadAdminLandingPages()
      .then((pages: LandingPage[]) => {
        if (cancelled) return;
        const published = pages
          .filter((p) => p.status === "published")
          .map((p) => ({ label: `Landing page: ${p.title}`, path: landingPath(p.locale, p.slug) }));
        setDestinations([...BASE_DESTINATIONS, ...published]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const links = data?.links ?? [];
  const channels = useMemo(() => data?.channels ?? [], [data]);
  const campaigns = useMemo(
    () => Array.from(new Set(links.map((l) => l.campaign).filter((c): c is string => !!c))).sort(),
    [links],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return links.filter((l) => {
      if (!showArchived && l.status === "archived") return false;
      if (channel !== "all" && l.channel !== channel) return false;
      if (mineOnly && l.createdBy?.uid !== uid) return false;
      if (!q) return true;
      return [l.label, l.slug, l.campaign ?? "", l.note ?? "", linkChannel(l.channel, channels).label]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [links, query, channel, mineOnly, uid, showArchived, channels]);

  const groups = useMemo(() => groupLinks(visible, groupBy, channels), [visible, groupBy, channels]);
  const archivedCount = links.filter((l) => l.status === "archived").length;

  const onSaved = (result: { link: TrackedLink; shortUrl: string } | null) => {
    setDialog(null);
    if (result) setCreated(result);
    void reload();
  };

  const toggleArchive = async (link: TrackedLinkListItem) => {
    try {
      await setTrackedLinkArchived(link.slug, link.status !== "archived");
      toast.success(
        link.status === "archived"
          ? "Link restored"
          : "Link archived. It keeps working for anyone who clicks it.",
      );
      void reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change the link.");
    }
  };

  return (
    <div className="space-y-4">
      {introOpen ? (
        <HowItWorks
          onDismiss={() => {
            writeIntroDismissed(true);
            setIntroOpen(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <button
            type="button"
            onClick={() => {
              writeIntroDismissed(false);
              setIntroOpen(true);
            }}
            className="inline-flex items-center gap-1.5 text-xs text-ink-500 hover:text-ink-800"
          >
            <HelpCircle className="size-3.5" /> How tracked links work
          </button>
          <button
            type="button"
            onClick={() => openAnalysis("channels")}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
          >
            What did each channel bring? Analysis → Channels
          </button>
        </div>
      )}

      {data && !data.siteUrl && (
        <Callout tone="warning" title="No site address set">
          Links will show as <code>/go/…</code> without a domain, and QR codes can't be created until the site
          URL is set under Marketing → SEO.
        </Callout>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, campaign, address…"
            className="pl-9"
            aria-label="Search links"
          />
        </div>
        <Select
          aria-label="Channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value as LinkChannelId | "all")}
          options={[
            { value: "all", label: "All channels" },
            ...allLinkChannels(channels).map((c) => ({ value: c.id, label: c.label })),
          ]}
          className="w-44"
        />
        <Select
          aria-label="Group by"
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value as GroupBy)}
          options={[
            { value: "channel", label: "Group by channel" },
            { value: "campaign", label: "Group by campaign" },
            { value: "none", label: "No grouping" },
          ]}
          className="w-44"
        />
        <FilterChip active={mineOnly} onClick={() => setMineOnly((v) => !v)}>
          Only my links
        </FilterChip>
        {archivedCount > 0 && (
          <FilterChip active={showArchived} onClick={() => setShowArchived((v) => !v)}>
            Show archived ({archivedCount})
          </FilterChip>
        )}
        <Button variant="ghost" size="sm" leftIcon={<Layers className="size-4" />} onClick={() => setChannelsOpen(true)} disabled={readOnly || !data}>
          Channels
        </Button>
        <Button variant="ghost" size="sm" leftIcon={<DollarSign className="size-4" />} onClick={() => setSpendOpen(true)} disabled={!data}>
          Ad spend
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void reload()} aria-label="Refresh">
          <RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} />
        </Button>
        {!readOnly && (
          <Button leftIcon={<Plus className="size-4" />} onClick={() => setDialog({ mode: "create" })}>
            New link
          </Button>
        )}
      </div>

      {data && links.length > 0 && <SummaryLine links={links} capped={data.accountsCapped} />}

      {error && (
        <Callout tone="danger" title="Couldn't load the links" action={<Button size="sm" variant="secondary" onClick={() => void reload()}>Try again</Button>}>
          {error}
        </Callout>
      )}

      {loading && !data && (
        <div className="flex items-center gap-2 p-6 text-sm text-ink-500">
          <Loader2 className="size-4 animate-spin" /> Loading links…
        </div>
      )}

      {data && links.length === 0 && (
        <EmptyState
          icon={Link2}
          title="No tracked links yet"
          description="Create one link per channel, post or partner. Every visitor who comes through it is counted and remembered, so you can see which channels bring customers."
          action={
            readOnly ? undefined : (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => setDialog({ mode: "create" })}>
                Create your first link
              </Button>
            )
          }
        />
      )}

      {data && links.length > 0 && visible.length === 0 && (
        <p className="rounded-xl border border-dashed border-ink-200 p-6 text-center text-sm text-ink-400">
          No links match these filters.
        </p>
      )}

      {groups.map((group) => (
        <LinkGroup
          key={group.key}
          title={group.title}
          links={group.links}
          readOnly={readOnly}
          onDetails={setDetails}
          onEdit={(link) => setDialog({ mode: "edit", link })}
          onDuplicate={(link) =>
            setDialog({
              mode: "create",
              draft: {
                usage: link.usage,
                channel: link.channel,
                campaign: link.campaign ?? "",
                destination: link.destination,
                label: "",
              },
            })
          }
          onArchive={toggleArchive}
        />
      ))}

      {dialog && (
        <LinkDialog
          state={dialog}
          siteUrl={data?.siteUrl ?? ""}
          existing={links}
          channels={channels}
          campaigns={campaigns}
          destinations={destinations}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}

      {created && <CreatedDialog created={created} channels={channels} readOnly={readOnly} onClose={() => setCreated(null)} />}
      {details && <LinkDetailsDrawer link={details} channels={channels} readOnly={readOnly} onClose={() => setDetails(null)} />}
      {channelsOpen && (
        <ChannelsDialog
          channels={channels}
          links={links}
          onClose={() => setChannelsOpen(false)}
          onSaved={(next) => {
            setChannelsOpen(false);
            setData((d) => (d ? { ...d, channels: next } : d));
          }}
        />
      )}
      {spendOpen && (
        <AdSpendDialog channels={channels} campaigns={campaigns} readOnly={readOnly} onClose={() => setSpendOpen(false)} />
      )}
    </div>
  );
}

// ---- Intro -----------------------------------------------------------------------

function HowItWorks({ onDismiss }: { onDismiss: () => void }) {
  const steps = [
    {
      title: "1. Create a link",
      body: "Say what it's for and where it's posted. You get a short address like /go/tiktok-bio.",
    },
    {
      title: "2. Post it",
      body: "Put it in your bio, a story, a newsletter, or hand it to a partner. Print it as a QR code.",
    },
    {
      title: "3. See who came",
      body: "Every click is counted. People who sign up, even days later, are remembered with the link they came from.",
    },
  ];
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-ink-900">How tracked links work</p>
          <p className="mt-0.5 text-xs text-ink-600">
            Make as many links as you like: one per channel, one per post, or one per influencer. Reports add them up
            by channel and campaign, so more links never makes the numbers harder to read.
          </p>
        </div>
        <button type="button" onClick={onDismiss} className="rounded-lg p-1 text-ink-400 hover:bg-white hover:text-ink-700" aria-label="Hide explanation">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map((s) => (
          <div key={s.title} className="rounded-xl bg-white p-3 ring-1 ring-brand-100">
            <p className="text-xs font-semibold text-ink-800">{s.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-600">{s.body}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
        Published links never break: the address can't be changed and links are archived, not deleted. You can still
        change where a link leads at any time.
      </p>
    </div>
  );
}

function SummaryLine({ links, capped }: { links: TrackedLinkListItem[]; capped: boolean }) {
  const active = links.filter((l) => l.status === "active").length;
  const clicks30 = links.reduce((sum, l) => sum + clicksInLastDays(l.clicks.daily, 30), 0);
  const firstTouch = links.reduce((sum, l) => sum + l.accounts.firstTouch, 0);
  return (
    <p className="text-sm text-ink-600">
      <span className="font-semibold text-ink-900">{fmtNumber(active)}</span> active {active === 1 ? "link" : "links"} ·{" "}
      <span className="font-semibold text-ink-900">{fmtNumber(clicks30)}</span> clicks in the last 30 days ·{" "}
      <span className="font-semibold text-ink-900">
        {fmtNumber(firstTouch)}
        {capped ? "+" : ""}
      </span>{" "}
      {firstTouch === 1 && !capped ? "account" : "accounts"} found us through a link first.
    </p>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        active
          ? "inline-flex items-center gap-1 rounded-full bg-brand-600 px-3 py-1.5 text-xs font-medium text-white"
          : "inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-ink-600 ring-1 ring-ink-200 hover:ring-ink-300"
      }
    >
      {active && <Check className="size-3" />}
      {children}
    </button>
  );
}

// ---- List ------------------------------------------------------------------------

function groupLinks(
  links: TrackedLinkListItem[],
  by: GroupBy,
  channels: LinkChannel[],
): { key: string; title: string; links: TrackedLinkListItem[] }[] {
  if (links.length === 0) return [];
  if (by === "none") return [{ key: "all", title: "All links", links }];
  const map = new Map<string, TrackedLinkListItem[]>();
  for (const link of links) {
    const key = by === "channel" ? link.channel : link.campaign ?? "";
    map.set(key, [...(map.get(key) ?? []), link]);
  }
  const entries = Array.from(map.entries()).map(([key, items]) => ({
    key: key || "__none",
    title:
      by === "channel"
        ? linkChannel(key, channels).label
        : key || "No campaign",
    links: items,
  }));
  // Busiest group first: the question is usually "what's working".
  const weight = (items: TrackedLinkListItem[]) => items.reduce((s, l) => s + clicksInLastDays(l.clicks.daily, 30), 0);
  return entries.sort((a, b) => weight(b.links) - weight(a.links) || a.title.localeCompare(b.title));
}

function HeaderWithHelp({ label, help }: { label: string; help: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      <InfoHint title={label}>{help}</InfoHint>
    </span>
  );
}

function LinkGroup({
  title,
  links,
  readOnly,
  onDetails,
  onEdit,
  onDuplicate,
  onArchive,
}: {
  title: string;
  links: TrackedLinkListItem[];
  readOnly: boolean;
  onDetails: (link: TrackedLinkListItem) => void;
  onEdit: (link: TrackedLinkListItem) => void;
  onDuplicate: (link: TrackedLinkListItem) => void;
  onArchive: (link: TrackedLinkListItem) => void;
}) {
  const totals = links.reduce(
    (acc, l) => ({
      clicks30: acc.clicks30 + clicksInLastDays(l.clicks.daily, 30),
      firstTouch: acc.firstTouch + l.accounts.firstTouch,
    }),
    { clicks30: 0, firstTouch: 0 },
  );
  return (
    <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-100 bg-ink-50/60 px-4 py-2.5">
        <h3 className="text-sm font-semibold text-ink-900">
          {title} <span className="font-normal text-ink-400">· {links.length} {links.length === 1 ? "link" : "links"}</span>
        </h3>
        <p className="text-xs text-ink-500">
          {fmtNumber(totals.clicks30)} {totals.clicks30 === 1 ? "click" : "clicks"} (30 days) ·{" "}
          {fmtNumber(totals.firstTouch)} new {totals.firstTouch === 1 ? "account" : "accounts"}
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="whitespace-nowrap text-left text-[11px] uppercase tracking-wide text-ink-400">
              <th className="px-4 py-2 font-medium">Link</th>
              <th className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="Clicks 7d / 30d" help={METRIC_HELP.clicks} />
              </th>
              <th className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="Started a book" help={METRIC_HELP.guestBooks} />
              </th>
              <th className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="New accounts" help={METRIC_HELP.firstTouch} />
              </th>
              <th className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="All accounts" help={METRIC_HELP.anyTouch} />
              </th>
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <LinkRow
                key={link.slug}
                link={link}
                readOnly={readOnly}
                onDetails={() => onDetails(link)}
                onEdit={() => onEdit(link)}
                onDuplicate={() => onDuplicate(link)}
                onArchive={() => onArchive(link)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LinkRow({
  link,
  readOnly,
  onDetails,
  onEdit,
  onDuplicate,
  onArchive,
}: {
  link: TrackedLinkListItem;
  readOnly: boolean;
  onDetails: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
}) {
  const archived = link.status === "archived";
  const [qrBusy, setQrBusy] = useState(false);
  return (
    <tr className={archived ? "border-t border-ink-100 opacity-60" : "border-t border-ink-100"}>
      <td className="px-4 py-2.5 align-top">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={onDetails} className="text-left font-medium text-ink-900 hover:text-brand-700 hover:underline">
            {link.label}
          </button>
          <Badge tone="neutral">{LINK_USAGE_META[link.usage].title}</Badge>
          {link.campaign && <Badge tone="brand">{link.campaign}</Badge>}
          {archived && <Badge tone="danger">Archived</Badge>}
        </div>
        <button
          type="button"
          onClick={() => void copyText(link.shortUrl)}
          className="mt-0.5 inline-flex max-w-full items-center gap-1 break-all text-left font-mono text-xs text-ink-500 hover:text-brand-700"
          title="Copy link"
        >
          {link.shortUrl.replace(/^https?:\/\//, "")}
          <Copy className="size-3" />
        </button>
        <p className="mt-0.5 text-[11px] text-ink-400">
          Leads to {link.destination} · last click {fmtRelative(link.clicks.lastClickAt || null)}
          {link.createdBy?.email ? ` · by ${link.createdBy.email}` : ""}
        </p>
        <div className="-ml-1.5 mt-1 flex flex-wrap gap-0.5">
          <IconButton label="Details: who clicks, coupon" onClick={onDetails}>
            <BarChart3 className="size-4" />
          </IconButton>
          <IconButton label="Copy link" onClick={() => void copyText(link.shortUrl)}>
            <Copy className="size-4" />
          </IconButton>
          <IconButton
            label="Download QR code (PNG)"
            onClick={async () => {
              setQrBusy(true);
              try {
                await downloadTrackedLinkQr(link.slug, "png");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not create the QR code.");
              } finally {
                setQrBusy(false);
              }
            }}
          >
            {qrBusy ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
          </IconButton>
          {!readOnly && (
            <>
              <IconButton label="Edit" onClick={onEdit}>
                <Pencil className="size-4" />
              </IconButton>
              <IconButton label="Duplicate: new link with the same settings" onClick={onDuplicate}>
                <CopyPlus className="size-4" />
              </IconButton>
              <IconButton
                label={archived ? "Restore" : "Archive (keeps working, hidden from the list)"}
                onClick={onArchive}
              >
                {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
              </IconButton>
            </>
          )}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums text-ink-700">
        {fmtNumber(clicksInLastDays(link.clicks.daily, 7))} / {fmtNumber(clicksInLastDays(link.clicks.daily, 30))}
        <span className="block text-[11px] text-ink-400">
          {fmtNumber(clicksInLastDays(link.clicks.uniqueDaily ?? {}, 30))} visitors · {fmtNumber(link.clicks.clicks)} total
        </span>
      </td>
      <td className="px-3 py-2.5 text-right align-top tabular-nums text-ink-700">{fmtNumber(link.accounts.guestBooks ?? 0)}</td>
      <td className="px-3 py-2.5 text-right align-top font-semibold tabular-nums text-ink-900">
        {fmtNumber(link.accounts.firstTouch)}
      </td>
      <td className="px-3 py-2.5 text-right align-top tabular-nums text-ink-700">{fmtNumber(link.accounts.anyTouch)}</td>
    </tr>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-800"
    >
      {children}
    </button>
  );
}

// ---- Create / edit -----------------------------------------------------------------

interface LinkDraft {
  usage: LinkUsage;
  channel: LinkChannelId | "";
  label: string;
  campaign: string;
  destination: string;
  note: string;
  slug: string;
}

function LinkDialog({
  state,
  siteUrl,
  existing,
  channels,
  campaigns,
  destinations,
  onClose,
  onSaved,
}: {
  state: NonNullable<DialogState>;
  siteUrl: string;
  existing: TrackedLinkListItem[];
  channels: LinkChannel[];
  campaigns: string[];
  destinations: { label: string; path: string }[];
  onClose: () => void;
  onSaved: (created: { link: TrackedLink; shortUrl: string } | null) => void;
}) {
  const editing = state.mode === "edit" ? state.link : null;
  const [draft, setDraft] = useState<LinkDraft>(() =>
    editing
      ? {
          usage: editing.usage,
          channel: editing.channel,
          label: editing.label,
          campaign: editing.campaign ?? "",
          destination: editing.destination,
          note: editing.note ?? "",
          slug: editing.slug,
        }
      : {
          usage: "bio",
          channel: "",
          label: "",
          campaign: "",
          destination: "/",
          note: "",
          slug: "",
          ...(state.mode === "create" ? state.draft : {}),
        },
  );
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof LinkDraft>(key: K, value: LinkDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const usageMeta = LINK_USAGE_META[draft.usage];
  const channel = draft.channel ? linkChannel(draft.channel, channels) : null;
  const destination = normalizeLinkDestination(draft.destination, siteUrl);
  const customSlug = normalizeLinkSlug(draft.slug);
  const slug = editing
    ? editing.slug
    : customSlug || (draft.channel ? suggestLinkSlug(draft.channel, draft.label) : "");
  const slugProblem = !editing && draft.slug.trim() ? linkSlugProblem(customSlug) : null;
  const slugTaken = !editing && !!customSlug && existing.some((l) => l.slug === customSlug);

  // A second bio link for the same channel is usually a mistake: a profile only
  // has room for one. Offer the existing one instead of silently making another.
  const existingBio =
    !editing && draft.usage === "bio" && draft.channel
      ? existing.find((l) => l.usage === "bio" && l.channel === draft.channel && l.status === "active")
      : undefined;

  const canSave =
    !!draft.channel && !!draft.label.trim() && destination.ok && !slugProblem && !slugTaken && !saving;

  const save = async () => {
    if (!draft.channel) return;
    setSaving(true);
    setProblem(null);
    const body = {
      label: draft.label.trim(),
      channel: draft.channel,
      usage: draft.usage,
      campaign: draft.campaign.trim() || null,
      destination: draft.destination,
      note: draft.note.trim() || null,
    };
    try {
      if (editing) {
        await updateTrackedLink(editing.slug, body);
        toast.success("Link saved");
        onSaved(null);
      } else {
        onSaved(await createTrackedLink({ ...body, slug: draft.slug.trim() || undefined }));
      }
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not save the link.");
    } finally {
      setSaving(false);
    }
  };

  const utm = draft.channel ? linkUtm({ slug, channel: draft.channel, campaign: draft.campaign || null }, channels) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit “${editing.label}”` : "New tracked link"}
      size="max-w-2xl"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!canSave}>
            {editing ? "Save changes" : "Create link"}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-700">What is the link for?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {LINK_USAGES.map((usage) => (
              <OptionCard
                key={usage}
                selected={draft.usage === usage}
                onSelect={() =>
                  setDraft((d) => ({
                    ...d,
                    usage,
                    channel: d.channel || LINK_USAGE_META[usage].defaultChannel || "",
                  }))
                }
                title={LINK_USAGE_META[usage].title}
                description={LINK_USAGE_META[usage].description}
              />
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where will it be posted?" required htmlFor="link-channel">
            <Select
              id="link-channel"
              value={draft.channel}
              onChange={(e) => set("channel", e.target.value as LinkChannelId)}
              options={[
                { value: "", label: "Choose a channel…", disabled: true },
                ...allLinkChannels(channels).map((c) => ({ value: c.id, label: c.label })),
              ]}
            />
          </Field>
          <Field
            label="Name"
            required
            htmlFor="link-label"
            hint="Only you and your team see this. Pick something you'll still understand in three months."
          >
            <Input
              id="link-label"
              value={draft.label}
              onChange={(e) => set("label", e.target.value)}
              placeholder={usageMeta.labelPlaceholder}
              maxLength={120}
            />
          </Field>
        </div>

        {existingBio && (
          <Callout
            tone="warning"
            title={`There's already a ${linkChannel(existingBio.channel, channels).label} bio link`}
            action={
              <Button size="sm" variant="secondary" onClick={() => void copyText(existingBio.shortUrl)}>
                Copy existing
              </Button>
            }
          >
            “{existingBio.label}” ({existingBio.shortUrl.replace(/^https?:\/\//, "")}). A profile only has room for one
            link, so you usually want to reuse it and change where it leads. Creating a second one is fine if you're
            replacing it.
          </Callout>
        )}

        <Field
          label="Campaign (optional)"
          htmlFor="link-campaign"
          hint="Groups links across channels, e.g. everything for “Christmas 2026”. Pick an existing one or type a new name."
        >
          <Input
            id="link-campaign"
            list="link-campaigns"
            value={draft.campaign}
            onChange={(e) => set("campaign", e.target.value)}
            placeholder="e.g. Christmas 2026"
            maxLength={60}
          />
          <datalist id="link-campaigns">
            {campaigns.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>

        <Field
          label="Where should people land?"
          htmlFor="link-destination"
          hint="A page on our own site. You can change this later, even after the link is posted."
          error={destination.ok ? undefined : destination.problem}
        >
          <div className="mb-2 flex flex-wrap gap-1.5">
            {destinations.map((d) => (
              <FilterChip key={d.path} active={draft.destination === d.path} onClick={() => set("destination", d.path)}>
                {d.label}
              </FilterChip>
            ))}
          </div>
          <Input
            id="link-destination"
            value={draft.destination}
            onChange={(e) => set("destination", e.target.value)}
            placeholder="/pricing"
          />
        </Field>

        <Field label="Note for the team (optional)" htmlFor="link-note">
          <Textarea
            id="link-note"
            value={draft.note}
            onChange={(e) => set("note", e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="e.g. Posted by Anna on 12 Dec, includes a 10% code"
          />
        </Field>

        {!editing && (
          <Disclosure label="Advanced: choose the address yourself">
            <Field
              label="Address"
              htmlFor="link-slug"
              hint="Leave empty to use the suggestion. Useful when people have to type or say it, e.g. in a podcast."
              error={slugProblem ?? (slugTaken ? "This address is already taken." : undefined)}
            >
              <div className="flex items-center gap-1 text-sm">
                <span className="shrink-0 font-mono text-ink-400">/go/</span>
                <Input
                  id="link-slug"
                  value={draft.slug}
                  onChange={(e) => set("slug", e.target.value)}
                  placeholder={draft.channel ? suggestLinkSlug(draft.channel, draft.label) : "tiktok-bio"}
                  maxLength={60}
                />
              </div>
            </Field>
            {utm && (
              <p className="text-[11px] leading-relaxed text-ink-500">
                The link sets these campaign parameters automatically, so other analytics tools see the visit too:{" "}
                <code>utm_source={utm.utm_source}</code>, <code>utm_medium={utm.utm_medium}</code>
                {utm.utm_campaign ? (
                  <>
                    , <code>utm_campaign={utm.utm_campaign}</code>
                  </>
                ) : null}
                , <code>utm_content={utm.utm_content}</code>.
              </p>
            )}
          </Disclosure>
        )}

        {draft.channel && slug && destination.ok && (
          <div className="rounded-2xl bg-ink-50 p-3 text-xs leading-relaxed text-ink-600 ring-1 ring-ink-100">
            <p className="font-mono text-sm text-ink-900">{linkShortUrl(siteUrl, slug).replace(/^https?:\/\//, "")}</p>
            <p className="mt-1">
              People who open it land on <span className="font-medium text-ink-800">{destination.path}</span> and are
              counted under <span className="font-medium text-ink-800">{channel?.label}</span>
              {draft.campaign.trim() ? (
                <>
                  {" "}
                  · <span className="font-medium text-ink-800">{draft.campaign.trim()}</span>
                </>
              ) : null}
              .
            </p>
            {!editing && (
              <p className="mt-1 text-ink-500">
                {customSlug ? "" : "Suggested address. If it's taken, a number is added. "}The address can't be changed
                after saving, so links you've posted never break.
              </p>
            )}
          </div>
        )}

        {editing && <LinkCouponSection slug={editing.slug} readOnly={false} />}

        {problem && (
          <Callout tone="danger" title="Couldn't save">
            {problem}
          </Callout>
        )}
      </div>
    </Modal>
  );
}

// ---- After creating ---------------------------------------------------------------

function CreatedDialog({
  created,
  channels,
  readOnly,
  onClose,
}: {
  created: { link: TrackedLink; shortUrl: string };
  channels: LinkChannel[];
  readOnly: boolean;
  onClose: () => void;
}) {
  const { link, shortUrl } = created;
  const channel = linkChannel(link.channel, channels);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrProblem, setQrProblem] = useState<string | null>(null);
  const showQr = link.usage === "print" || link.channel === "print";

  useEffect(() => {
    if (!showQr) return;
    let url: string | null = null;
    trackedLinkQrPreview(link.slug)
      .then((u) => {
        url = u;
        setQrUrl(u);
      })
      .catch((err) => setQrProblem(err instanceof Error ? err.message : "Could not create the QR code."));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [link.slug, showQr]);

  const download = async (format: "png" | "svg") => {
    try {
      await downloadTrackedLinkQr(link.slug, format);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the QR code.");
    }
  };

  return (
    <Modal open onClose={onClose} title="Your link is ready" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-2xl bg-ink-50 p-3 ring-1 ring-ink-100">
          <p className="min-w-0 flex-1 truncate font-mono text-sm text-ink-900">{shortUrl}</p>
          <Button size="sm" leftIcon={<Copy className="size-4" />} onClick={() => void copyText(shortUrl)}>
            Copy
          </Button>
        </div>

        <Callout tone="brand" title={`Where to put it on ${channel.label}`}>
          {channel.whereToPaste}
        </Callout>

        {showQr ? (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex size-36 items-center justify-center rounded-xl bg-white ring-1 ring-ink-200">
              {qrUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrUrl} alt={`QR code for ${shortUrl}`} className="size-32" />
              ) : qrProblem ? (
                <p className="p-2 text-center text-[11px] text-danger-600">{qrProblem}</p>
              ) : (
                <Loader2 className="size-5 animate-spin text-ink-400" />
              )}
            </div>
            <div className="space-y-2">
              <p className="text-xs text-ink-600">Use SVG for print files (it stays sharp at any size), PNG for everything else.</p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" leftIcon={<Download className="size-4" />} onClick={() => void download("svg")}>
                  SVG
                </Button>
                <Button size="sm" variant="secondary" leftIcon={<Download className="size-4" />} onClick={() => void download("png")}>
                  PNG
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void download("png")}
            className="inline-flex items-center gap-1.5 text-xs text-ink-500 hover:text-ink-800"
          >
            <QrCode className="size-3.5" /> Need it as a QR code too? Download PNG
          </button>
        )}

        <LinkCouponSection slug={link.slug} readOnly={readOnly} />

        <p className="text-xs leading-relaxed text-ink-500">
          Clicks show up in the list right away. Sign-ups are added when people create an account, which can be days
          after their first click; they're still credited to this link.
        </p>
      </div>
    </Modal>
  );
}
