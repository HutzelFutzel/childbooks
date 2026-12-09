"use client";

/**
 * Marketing → Tracked links.
 *
 * Built for marketers with no tracking background: the form asks what the link
 * is FOR (bio, single post, partner, print) before anything technical, every
 * number has a one-sentence explanation, and nothing that would break a
 * published link (changing the address, deleting) is offered at all.
 *
 * Layout: links are a collection people compare by numbers, so this page is a
 * TABLE (grouped by channel or campaign), not a list/detail editor.
 *
 *   ┌ toolbar ─ search · channel · grouping · Mine · Archived │ ⋯ · New link ┐
 *   ├ one-line summary + "Analysis → Channels"                               │
 *   └ table per group ─ row click opens the details drawer; row actions end ┘
 *
 * Creating/editing is a short sectioned dialog (purpose → where → name →
 * more options); Channels and Ad spend live behind the toolbar's ⋯.
 *
 * The model and every rule live in `core/config/trackedLinks.ts`.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  CopyPlus,
  Download,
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
import { InfoHint } from "../../../components/InfoHint";
import { Field, Input, Textarea } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { OptionCard } from "../../../components/OptionCard";
import { Select } from "../../../components/Select";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import { OverflowItem, OverflowMenu } from "../products/parts";
import { fmtNumber, fmtRelative } from "../../analysis/format";
import { EmptyPanel, FormSection, FormStack, MoreOptions, Notice, StatusBadge } from "./editorKit";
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

const bareUrl = (url: string) => url.replace(/^https?:\/\//, "");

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

  const duplicate = (link: TrackedLinkListItem) =>
    setDialog({
      mode: "create",
      draft: {
        usage: link.usage,
        channel: link.channel,
        campaign: link.campaign ?? "",
        destination: link.destination,
        label: "",
      },
    });

  const showIntro = (open: boolean) => {
    writeIntroDismissed(!open);
    setIntroOpen(open);
  };

  return (
    <div className="space-y-4">
      {introOpen && <HowItWorks onDismiss={() => showIntro(false)} />}

      {data && !data.siteUrl && (
        <Notice tone="warning" title="No site address set">
          Links will show as <code>/go/…</code> without a domain, and QR codes can&apos;t be created until the site
          URL is set under Marketing → SEO.
        </Notice>
      )}

      {/* One toolbar: find/filter on the left, page actions on the right. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400"
          />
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
          Only mine
        </FilterChip>
        {archivedCount > 0 && (
          <FilterChip active={showArchived} onClick={() => setShowArchived((v) => !v)}>
            Archived ({archivedCount})
          </FilterChip>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="px-2.5"
            onClick={() => void reload()}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw aria-hidden className={loading ? "size-4 animate-spin" : "size-4"} />
          </Button>
          <OverflowMenu>
            {(close) => (
              <>
                <OverflowItem
                  label="Channels…"
                  disabledReason={readOnly ? "Read-only access" : !data ? "Still loading" : null}
                  onSelect={() => {
                    close();
                    setChannelsOpen(true);
                  }}
                />
                <OverflowItem
                  label="Ad spend…"
                  disabledReason={!data ? "Still loading" : null}
                  onSelect={() => {
                    close();
                    setSpendOpen(true);
                  }}
                />
                {!introOpen && (
                  <OverflowItem
                    label="How tracked links work"
                    onSelect={() => {
                      close();
                      showIntro(true);
                    }}
                  />
                )}
              </>
            )}
          </OverflowMenu>
          {!readOnly && (
            <Button size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setDialog({ mode: "create" })}>
              New link
            </Button>
          )}
        </div>
      </div>

      {data && links.length > 0 && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <SummaryLine links={links} capped={data.accountsCapped} />
          <button
            type="button"
            onClick={() => openAnalysis("channels")}
            className="rounded-md text-sm text-ink-500 hover:text-ink-800 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            What did each channel bring? Analysis → Channels
          </button>
        </div>
      )}

      {error && (
        <Notice
          tone="danger"
          title="Couldn't load the links"
          action={
            <Button size="xs" variant="secondary" onClick={() => void reload()}>
              Try again
            </Button>
          }
        >
          {error}
        </Notice>
      )}

      {loading && !data && (
        <div className="flex items-center gap-2 p-6 text-sm text-ink-500">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Loading links…
        </div>
      )}

      {data && links.length === 0 && (
        <EmptyPanel
          icon={Link2}
          title="No tracked links yet"
          description="One short link per channel, post or partner. Everyone who comes through it is counted, so you can see which channels bring customers."
          action={
            <Button leftIcon={<Plus className="size-4" />} onClick={() => setDialog({ mode: "create" })}>
              Create your first link
            </Button>
          }
        />
      )}

      {data && links.length > 0 && visible.length === 0 && (
        <p className="rounded-2xl border border-dashed border-ink-200 p-6 text-center text-sm text-ink-400">
          No links match these filters.
        </p>
      )}

      {groups.map((group) => (
        <LinkGroup
          key={group.key}
          title={group.title}
          showHeader={groupBy !== "none"}
          links={group.links}
          readOnly={readOnly}
          onDetails={setDetails}
          onEdit={(link) => setDialog({ mode: "edit", link })}
          onDuplicate={duplicate}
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
      {details && (
        <LinkDetailsDrawer
          link={details}
          channels={channels}
          readOnly={readOnly}
          onClose={() => setDetails(null)}
          actions={
            <>
              <Button
                size="xs"
                variant="secondary"
                leftIcon={<Copy className="size-3.5" />}
                onClick={() => void copyText(details.shortUrl)}
              >
                Copy link
              </Button>
              {!readOnly && (
                <Button
                  size="xs"
                  variant="secondary"
                  leftIcon={<Pencil className="size-3.5" />}
                  onClick={() => {
                    const link = details;
                    setDetails(null);
                    setDialog({ mode: "edit", link });
                  }}
                >
                  Edit
                </Button>
              )}
            </>
          }
        />
      )}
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

/** Compact, dismissible explainer. Reopened from the toolbar's ⋯ menu. */
function HowItWorks({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Notice
      title="How tracked links work"
      action={
        <Button variant="ghost" size="xs" className="px-2" onClick={onDismiss} aria-label="Hide explanation" title="Hide">
          <X aria-hidden className="size-4" />
        </Button>
      }
    >
      <ol className="mt-1 space-y-0.5">
        <li>
          <span className="font-semibold">1. Create</span> a link: say what it&apos;s for and where it&apos;s posted.
          You get a short address like <code>/go/tiktok-bio</code>.
        </li>
        <li>
          <span className="font-semibold">2. Post it</span> in a bio, story, newsletter, or hand it to a partner. Print
          it as a QR code.
        </li>
        <li>
          <span className="font-semibold">3. See who came.</span> Every click is counted; people who sign up, even days
          later, are remembered with the link they came from.
        </li>
      </ol>
      <p className="mt-1 text-ink-500">
        Make as many as you like; reports add them up by channel and campaign. Published links never break: the
        address can&apos;t be changed and links are archived, not deleted. Where a link leads can change any time.
      </p>
    </Notice>
  );
}

function SummaryLine({ links, capped }: { links: TrackedLinkListItem[]; capped: boolean }) {
  const active = links.filter((l) => l.status === "active").length;
  const clicks30 = links.reduce((sum, l) => sum + clicksInLastDays(l.clicks.daily, 30), 0);
  const firstTouch = links.reduce((sum, l) => sum + l.accounts.firstTouch, 0);
  return (
    <p className="text-sm text-ink-600">
      <span className="font-semibold tabular-nums text-ink-900">{fmtNumber(active)}</span> active{" "}
      {active === 1 ? "link" : "links"} ·{" "}
      <span className="font-semibold tabular-nums text-ink-900">{fmtNumber(clicks30)}</span> clicks in 30 days ·{" "}
      <span className="font-semibold tabular-nums text-ink-900">
        {fmtNumber(firstTouch)}
        {capped ? "+" : ""}
      </span>{" "}
      new {firstTouch === 1 && !capped ? "account" : "accounts"} found us through a link
    </p>
  );
}

/** A selectable filter/choice pill (not a button in the design-system sense). */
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
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition-colors pointer-coarse:h-11",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-400",
        active ? "bg-brand-600 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:ring-ink-300",
      )}
    >
      {active && <Check aria-hidden className="size-3" />}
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
  showHeader,
  links,
  readOnly,
  onDetails,
  onEdit,
  onDuplicate,
  onArchive,
}: {
  title: string;
  showHeader: boolean;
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
    <section className="overflow-hidden rounded-2xl border border-ink-200 bg-white" aria-label={title}>
      {showHeader && (
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-100 bg-ink-50/60 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-ink-900">
            {title}{" "}
            <span className="font-normal text-ink-400">
              · {links.length} {links.length === 1 ? "link" : "links"}
            </span>
          </h3>
          <p className="text-xs tabular-nums text-ink-500">
            {fmtNumber(totals.clicks30)} {totals.clicks30 === 1 ? "click" : "clicks"} (30 days) ·{" "}
            {fmtNumber(totals.firstTouch)} new {totals.firstTouch === 1 ? "account" : "accounts"}
          </p>
        </header>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="whitespace-nowrap border-b border-ink-100 text-left text-xs text-ink-500">
              <th scope="col" className="px-4 py-2 font-medium">
                Link
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="Clicks 7d / 30d" help={METRIC_HELP.clicks} />
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="Started a book" help={METRIC_HELP.guestBooks} />
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="New accounts" help={METRIC_HELP.firstTouch} />
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <HeaderWithHelp label="All accounts" help={METRIC_HELP.anyTouch} />
              </th>
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Actions</span>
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

/** Icon-only row action: same size, look and labelling everywhere on the page. */
function RowAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button variant="ghost" size="xs" className="px-2" onClick={onClick} aria-label={label} title={label}>
      {children}
    </Button>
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
  const downloadQr = async () => {
    setQrBusy(true);
    try {
      await downloadTrackedLinkQr(link.slug, "png");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the QR code.");
    } finally {
      setQrBusy(false);
    }
  };
  return (
    // The whole row opens the details drawer; the name is the keyboard target.
    <tr
      onClick={onDetails}
      className={cn(
        "cursor-pointer border-t border-ink-100 transition-colors first:border-t-0 hover:bg-ink-50/60",
        archived && "opacity-60",
      )}
    >
      <td className="px-4 py-2.5 align-top">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDetails();
            }}
            className="rounded-md text-left font-medium text-ink-900 hover:text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            {link.label}
          </button>
          <Badge tone="neutral" className="px-2 py-0 text-xs">
            {LINK_USAGE_META[link.usage].title}
          </Badge>
          {link.campaign && (
            <Badge tone="brand" className="px-2 py-0 text-xs">
              {link.campaign}
            </Badge>
          )}
          {archived && <StatusBadge status="archived" label="Archived" />}
        </div>
        <p className="mt-0.5 break-all font-mono text-xs text-ink-500">{bareUrl(link.shortUrl)}</p>
        <p className="mt-0.5 text-xs text-ink-400">
          Leads to {link.destination} · last click {fmtRelative(link.clicks.lastClickAt || null)}
          {link.createdBy?.email ? ` · by ${link.createdBy.email}` : ""}
        </p>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums text-ink-700">
        {fmtNumber(clicksInLastDays(link.clicks.daily, 7))} / {fmtNumber(clicksInLastDays(link.clicks.daily, 30))}
        <span className="block text-xs text-ink-400">
          {fmtNumber(clicksInLastDays(link.clicks.uniqueDaily ?? {}, 30))} visitors · {fmtNumber(link.clicks.clicks)} total
        </span>
      </td>
      <td className="px-3 py-2.5 text-right align-top tabular-nums text-ink-700">{fmtNumber(link.accounts.guestBooks ?? 0)}</td>
      <td className="px-3 py-2.5 text-right align-top font-semibold tabular-nums text-ink-900">
        {fmtNumber(link.accounts.firstTouch)}
      </td>
      <td className="px-3 py-2.5 text-right align-top tabular-nums text-ink-700">{fmtNumber(link.accounts.anyTouch)}</td>
      {/* Actions don't open the drawer. */}
      <td className="whitespace-nowrap px-2 py-1.5 text-right align-top" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-0.5">
          <RowAction label="Copy link" onClick={() => void copyText(link.shortUrl)}>
            <Copy aria-hidden className="size-4" />
          </RowAction>
          <RowAction label="Download QR code (PNG)" onClick={() => void downloadQr()}>
            {qrBusy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <QrCode aria-hidden className="size-4" />}
          </RowAction>
          {!readOnly && (
            <>
              <RowAction label="Edit" onClick={onEdit}>
                <Pencil aria-hidden className="size-4" />
              </RowAction>
              <RowAction label="Duplicate: new link with the same settings" onClick={onDuplicate}>
                <CopyPlus aria-hidden className="size-4" />
              </RowAction>
              <RowAction label={archived ? "Restore" : "Archive (keeps working, hidden from the list)"} onClick={onArchive}>
                {archived ? <ArchiveRestore aria-hidden className="size-4" /> : <Archive aria-hidden className="size-4" />}
              </RowAction>
            </>
          )}
        </div>
      </td>
    </tr>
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

/**
 * Sectioned in the order a marketer thinks: what it's for → where it's posted
 * and where it leads → what to call it → the rarely needed rest (team note,
 * custom address, campaign parameters), folded with a count.
 */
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
  // The folded section says how many of its settings are in use.
  const moreCount = (draft.note.trim() ? 1 : 0) + (!editing && draft.slug.trim() ? 1 : 0);
  const slugError = slugProblem ?? (slugTaken ? "This address is already taken." : undefined);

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
      <div className="space-y-6">
        <FormStack>
          <FormSection title="1. What is the link for?">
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
          </FormSection>

          <FormSection title="2. Where is it posted, and where does it lead?">
            <Field label="Posted on" required htmlFor="link-channel">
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

            {existingBio && (
              <Notice
                tone="warning"
                title={`There's already a ${linkChannel(existingBio.channel, channels).label} bio link`}
                action={
                  <Button size="xs" variant="secondary" onClick={() => void copyText(existingBio.shortUrl)}>
                    Copy existing
                  </Button>
                }
              >
                “{existingBio.label}” ({bareUrl(existingBio.shortUrl)}). A profile only has room for one link, so you
                usually want to reuse it and change where it leads. Creating a second one is fine if you&apos;re
                replacing it.
              </Notice>
            )}

            <Field
              label="Lands on"
              htmlFor="link-destination"
              tip="A page on our own site. You can change this later, even after the link is posted."
              error={destination.ok ? undefined : destination.problem}
            >
              <div>
                <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Common destinations">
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
              </div>
            </Field>
          </FormSection>

          <FormSection title="3. Name it">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Name"
                required
                htmlFor="link-label"
                tip="Only you and your team see this. Pick something you'll still understand in three months."
              >
                <Input
                  id="link-label"
                  value={draft.label}
                  onChange={(e) => set("label", e.target.value)}
                  placeholder={usageMeta.labelPlaceholder}
                  maxLength={120}
                />
              </Field>
              <Field
                label="Campaign (optional)"
                htmlFor="link-campaign"
                tip="Groups links across channels, e.g. everything for “Christmas 2026”. Pick an existing one or type a new name."
              >
                <Input
                  id="link-campaign"
                  list="link-campaigns"
                  value={draft.campaign}
                  onChange={(e) => set("campaign", e.target.value)}
                  placeholder="e.g. Christmas 2026"
                  maxLength={60}
                />
              </Field>
            </div>
            <datalist id="link-campaigns">
              {campaigns.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </FormSection>
        </FormStack>

        <MoreOptions
          activeCount={moreCount}
          defaultOpen={!!slugError}
          description={editing ? "Note for the team" : "Note for the team, your own address, campaign parameters"}
        >
          <Field label="Note for the team" htmlFor="link-note">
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
            <Field
              label="Choose the address yourself"
              htmlFor="link-slug"
              hint="Leave empty to use the suggestion."
              tip="Useful when people have to type or say it, e.g. in a podcast."
              error={slugError}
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
          )}
          {!editing && utm && (
            <p className="text-xs leading-relaxed text-ink-500">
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
        </MoreOptions>

        {/* What the result will be, in one glance. */}
        {draft.channel && slug && destination.ok && (
          <div className="rounded-2xl bg-ink-50 p-3 text-sm leading-relaxed text-ink-600 ring-1 ring-ink-100">
            <p className="text-xs font-medium text-ink-500">Your link</p>
            <p className="font-mono text-sm text-ink-900">{bareUrl(linkShortUrl(siteUrl, slug))}</p>
            <p className="mt-1 text-xs">
              Opens <span className="font-medium text-ink-800">{destination.path}</span>, counted under{" "}
              <span className="font-medium text-ink-800">{channel?.label}</span>
              {draft.campaign.trim() ? (
                <>
                  {" "}
                  · <span className="font-medium text-ink-800">{draft.campaign.trim()}</span>
                </>
              ) : null}
              .
            </p>
            {!editing && (
              <p className="mt-1 text-xs text-ink-500">
                {customSlug ? "" : "Suggested address. If it's taken, a number is added. "}The address can&apos;t be
                changed after saving, so links you&apos;ve posted never break.
              </p>
            )}
          </div>
        )}

        {editing && <LinkCouponSection slug={editing.slug} readOnly={false} />}

        {problem && (
          <Notice tone="danger" title="Couldn't save">
            {problem}
          </Notice>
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
          <Button size="sm" variant="secondary" leftIcon={<Copy className="size-4" />} onClick={() => void copyText(shortUrl)}>
            Copy
          </Button>
        </div>

        <Notice title={`Where to put it on ${channel.label}`}>{channel.whereToPaste}</Notice>

        {showQr ? (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex size-36 items-center justify-center rounded-2xl bg-white ring-1 ring-ink-200">
              {qrUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrUrl} alt={`QR code for ${shortUrl}`} className="size-32" />
              ) : qrProblem ? (
                <p className="p-2 text-center text-xs text-danger-600">{qrProblem}</p>
              ) : (
                <Loader2 aria-hidden className="size-5 animate-spin text-ink-400" />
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
          <Button variant="ghost" size="xs" leftIcon={<QrCode className="size-3.5" />} onClick={() => void download("png")}>
            Need it as a QR code too? Download PNG
          </Button>
        )}

        <LinkCouponSection slug={link.slug} readOnly={readOnly} />

        <p className="text-xs leading-relaxed text-ink-500">
          Clicks show up in the list right away. Sign-ups are added when people create an account, which can be days
          after their first click; they&apos;re still credited to this link.
        </p>
      </div>
    </Modal>
  );
}
