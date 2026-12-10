"use client";

/**
 * Single source of truth for every tab's label, icon, domain workspace, and
 * one-line purpose across the whole admin dashboard.
 *
 * - `NAV_TREE` organizes the dashboard into 6 domain-centric workspaces
 *   (Commerce & Orders, Customers & Books, Economy & Finance, Growth &
 *   Marketing, Studio & AI, Operations & Legal) plus the pinned Control Center,
 *   keeping Settings and Analytics side-by-side within each domain.
 * - `PAIRED_VIEWS` connects each feature's configuration screen with its
 *   live analytics counterpart so `AdminPageHeader` can render a 1-click
 *   [Configure ↔ Analytics] segmented switcher.
 * - `NAV_INDEX` is the flattened list for the ⌘K Command Palette.
 * - Permission keys and URLs remain 1:1 with tab ids.
 */
import type { ReactNode } from "react";
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Coins,
  Compass,
  Cookie,
  Cpu,
  CreditCard,
  DollarSign,
  FileText,
  GitCompare,
  Globe,
  Handshake,
  Hash,
  HeartPulse,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  Languages,
  Link2,
  Mail,
  Megaphone,
  MessageSquareText,
  Newspaper,
  Package,
  PartyPopper,
  Percent,
  QrCode,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Stamp,
  Tablet,
  Terminal,
  Ticket,
  TrendingUp,
  Truck,
  Type,
  UserX,
  Users,
  Wand2,
} from "lucide-react";
import { ADMIN_AREAS, ADMIN_VIEWS, type ViewKind } from "./adminRoutes";
import {
  canonicalAdminPath,
  catalogSegmentHref,
  type AnalysisTabId,
  type CatalogSegment,
  type CommunicationTabId,
  type ConfigTabId,
  type LegalTabId,
  type MarketingTabId,
} from "./adminTabStore";
import type { PermissionKey } from "../../core/config/permissions";

export type TabMeta = { label: string; icon: ReactNode; description: string };

export const CONFIG_TAB_META: Record<ConfigTabId, TabMeta> = {
  overview: {
    label: "Control Center",
    icon: <LayoutDashboard className="size-4" />,
    description: "Live pulse, items needing attention, workspace directory, and business model map.",
  },
  catalog: {
    label: "Catalog",
    icon: <Package className="size-4" />,
    description: "One-time purchases: printed books, the digital edition, and Spark packs.",
  },
  markets: {
    label: "Markets & shipping",
    icon: <Globe className="size-4" />,
    description: "Which countries we sell to, shipping policies, and what the printer reaches.",
  },
  memberships: {
    label: "Memberships",
    icon: <CreditCard className="size-4" />,
    description: "Recurring subscription plans, perks, and Stripe billing.",
  },
  sparks: {
    label: "Sparks economy",
    icon: <Sparkles className="size-4" />,
    description: "How AI generation is metered, granted, and priced.",
  },
  financial: {
    label: "Currencies & tax",
    icon: <Coins className="size-4" />,
    description: "Currencies, FX fees, tax, and sale guardrails behind every price.",
  },
  discounts: {
    label: "Sale planner",
    icon: <Percent className="size-4" />,
    description: "What a discount does to every product's margin and break-even.",
  },
  models: {
    label: "Models & pricing",
    icon: <Cpu className="size-4" />,
    description: "Which AI models run each generation step, and what they cost.",
  },
  modelCosts: {
    label: "Model costs",
    icon: <DollarSign className="size-4" />,
    description: "Per-model rate table.",
  },
  prompts: {
    label: "Prompts",
    icon: <MessageSquareText className="size-4" />,
    description: "Prompt templates for each generation step.",
  },
  artStyles: {
    label: "Art styles",
    icon: <ImageIcon className="size-4" />,
    description: "Illustration styles offered in the studio.",
  },
  layouts: {
    label: "Page layouts",
    icon: <LayoutTemplate className="size-4" />,
    description: "How a book is laid out on the page.",
  },
  audience: {
    label: "Age bands",
    icon: <BookOpen className="size-4" />,
    description: "Writing, pacing, reading levels, and safety for each age.",
  },
  storyCraft: {
    label: "Story craft",
    icon: <Wand2 className="size-4" />,
    description: "Story structure and creative choices the pipeline follows by default.",
  },
  bookLanguages: {
    label: "Book languages",
    icon: <Languages className="size-4" />,
    description: "Languages a book can be written in.",
  },
  typography: {
    label: "Typography",
    icon: <Type className="size-4" />,
    description: "Fonts offered in the studio.",
  },
  guide: {
    label: "Guided studio",
    icon: <Compass className="size-4" />,
    description: "Persona, facts, wording, skills, and story options of the chat studio.",
  },
  system: {
    label: "System health",
    icon: <HeartPulse className="size-4" />,
    description: "Runtime health checks, secrets & API keys, webhooks, and the sandbox/live billing switch.",
  },
};

export const CATALOG_SEGMENT_META: Record<CatalogSegment, TabMeta> = {
  print: {
    label: "Print books",
    icon: <BookOpen className="size-4" />,
    description: "Physical hardcover and softcover books offered at checkout.",
  },
  options: {
    label: "Print options",
    icon: <ImageIcon className="size-4" />,
    description: "Pictures for every choice on a print book — shared by all books, set once.",
  },
  ebook: {
    label: "Digital edition",
    icon: <Tablet className="size-4" />,
    description: "The finished book sold as a downloadable PDF.",
  },
  packs: {
    label: "Spark packs",
    icon: <Sparkles className="size-4" />,
    description: "One-time Spark top-ups between renewals.",
  },
};

export const ANALYSIS_TAB_META: Record<AnalysisTabId, TabMeta> = {
  users: {
    label: "Users & activity",
    icon: <Users className="size-4" />,
    description: "Who signed up, logged in, and stayed active across markets.",
  },
  projects: {
    label: "Books created",
    icon: <BookOpen className="size-4" />,
    description: "Books people are making, inspecting, and finishing.",
  },
  devices: {
    label: "Devices",
    icon: <Smartphone className="size-4" />,
    description: "Conversion and activity across phones, tablets, and desktops.",
  },
  flows: {
    label: "Studio flows",
    icon: <GitCompare className="size-4" />,
    description: "Steps vs Chat side by side, and turn-by-turn guide accuracy.",
  },
  costs: {
    label: "AI & print costs",
    icon: <DollarSign className="size-4" />,
    description: "What AI generation and print fulfillment cost.",
  },
  finance: {
    label: "Finance & P&L",
    icon: <Coins className="size-4" />,
    description: "Revenue, fees, operating costs, and net contribution.",
  },
  payments: {
    label: "Payments",
    icon: <CreditCard className="size-4" />,
    description: "Every purchase — print books, digital editions, Spark packs, gifts and memberships — with refunds and Stripe health.",
  },
  orders: {
    label: "Print orders",
    icon: <Truck className="size-4" />,
    description: "Every print order, where it stands, and what needs your attention.",
  },
  invoices: {
    label: "Invoices",
    icon: <FileText className="size-4" />,
    description: "Every invoice and credit note: issue, correct, export, and design them.",
  },
  products: {
    label: "Product sales",
    icon: <Package className="size-4" />,
    description: "How each print format, digital edition, and pack is selling.",
  },
  referrals: {
    label: "Referral funnel",
    icon: <Share2 className="size-4" />,
    description: "Invite-a-friend funnel, conversion, and payouts.",
  },
  affiliates: {
    label: "Affiliate stats",
    icon: <Handshake className="size-4" />,
    description: "Partner clicks, conversions, and commissions.",
  },
  campaigns: {
    label: "Campaign results",
    icon: <Megaphone className="size-4" />,
    description: "Promotion redemptions, revenue lift, and cost.",
  },
  coupons: {
    label: "Coupon redemptions",
    icon: <Ticket className="size-4" />,
    description: "Code usage and discount volume.",
  },
  channels: {
    label: "Channels",
    icon: <TrendingUp className="size-4" />,
    description: "Which channels, campaigns and links bring accounts, and what they're worth.",
  },
  qrCodes: {
    label: "QR code scans",
    icon: <QrCode className="size-4" />,
    description: "Scan counts and conversion stats per code.",
  },
  surveys: {
    label: "Customer profile",
    icon: <ClipboardList className="size-4" />,
    description: "Post-checkout survey responses and buyer segments.",
  },
  logs: {
    label: "Logs & diagnostics",
    icon: <Terminal className="size-4" />,
    description: "Structured frontend and backend events, user timelines, AI root-cause analysis, and Slack fatal alerts.",
  },
};

export const MARKETING_TAB_META: Record<MarketingTabId, TabMeta> = {
  referrals: {
    label: "Referrals",
    icon: <Share2 className="size-4" />,
    description: "Invite-a-friend rules, rewards, and daily budget.",
  },
  affiliates: {
    label: "Affiliates",
    icon: <Handshake className="size-4" />,
    description: "Partner program switch and commission rules.",
  },
  campaigns: {
    label: "Campaigns",
    icon: <Megaphone className="size-4" />,
    description: "Promotions: refunds, gifts, and price breaks.",
  },
  coupons: {
    label: "Coupons",
    icon: <Ticket className="size-4" />,
    description: "Codes a customer types, and codes that apply automatically.",
  },
  links: {
    label: "Tracked links",
    icon: <Link2 className="size-4" />,
    description: "Short links per channel, post or partner, so you can see where new customers come from.",
  },
  surveys: {
    label: "Surveys",
    icon: <ClipboardList className="size-4" />,
    description: "Post-checkout questions and who gets asked.",
  },
  homepage: {
    label: "Homepage",
    icon: <ImageIcon className="size-4" />,
    description: "Homepage illustrations, SEO alt text, AI prompts, and inline copy slots across all 6 sections.",
  },
  announcements: {
    label: "Announcements",
    icon: <PartyPopper className="size-4" />,
    description: "Site-wide banners and notices.",
  },
  seo: {
    label: "SEO",
    icon: <Search className="size-4" />,
    description: "Titles, descriptions, and indexing rules.",
  },
  blog: {
    label: "Blog",
    icon: <Newspaper className="size-4" />,
    description: "Public articles and readership stats.",
  },
  landingPages: {
    label: "Landing pages",
    icon: <LayoutTemplate className="size-4" />,
    description: "Campaign and SEO pages built from one template, with their own slug and status.",
  },
  branding: {
    label: "Branding",
    icon: <Stamp className="size-4" />,
    description: "Logo, name, and storefront chrome.",
  },
  qrCodes: {
    label: "QR codes",
    icon: <QrCode className="size-4" />,
    description: "Printable QR codes and their destinations.",
  },
};

export const COMMUNICATION_TABS: {
  id: CommunicationTabId;
  label: string;
  icon: ReactNode;
  description: string;
}[] = [
  {
    id: "contact",
    label: "Contact inbox",
    icon: <Inbox className="size-4" />,
    description: "Messages sent from the public contact form.",
  },
  {
    id: "transactional-emails",
    label: "Transactional emails",
    icon: <Mail className="size-4" />,
    description: "Receipts, password resets, and order updates the app sends.",
  },
  {
    id: "admin-slack",
    label: "Admin Slack",
    icon: <Hash className="size-4" />,
    description: "Operational alerts posted to the admin Slack channel.",
  },
];

export const LEGAL_TABS: {
  id: LegalTabId;
  label: string;
  icon: ReactNode;
  description: string;
}[] = [
  {
    id: "documents",
    label: "Legal documents",
    icon: <FileText className="size-4" />,
    description: "Terms of service, privacy policy, and imprint.",
  },
  {
    id: "cookies",
    label: "Cookie consent",
    icon: <Cookie className="size-4" />,
    description: "Consent categories and the cookie banner.",
  },
  {
    id: "gdpr",
    label: "Data requests (GDPR)",
    icon: <UserX className="size-4" />,
    description: "Customer data export and deletion requests.",
  },
];

export function catalogHref(segment: CatalogSegment): string {
  return catalogSegmentHref(segment);
}

export type NavMode = "overview" | "config" | "analytics" | "ops";

const MODE_FOR_KIND: Record<ViewKind, NavMode> = {
  overview: "overview",
  settings: "config",
  stats: "analytics",
  live: "ops",
};

export type NavLeaf = {
  kind: "leaf";
  id: string;
  label: string;
  icon: ReactNode;
  href: string;
  description: string;
  mode?: NavMode;
  key?: PermissionKey;
  ownerOnly?: boolean;
};

export type NavGroup = {
  kind: "group";
  id: string;
  label: string;
  icon?: ReactNode;
  description?: string;
  children: NavNode[];
};

export type NavNode = NavLeaf | NavGroup;

/**
 * Areas → pages, derived from the route registry (`adminRoutes.tsx`). A page
 * leaf carries the permission of its first view; pages with several views are
 * reachable when any of their views is (see `canOpenPage`).
 */
export const NAV_TREE: NavNode[] = ADMIN_AREAS.map((area) => ({
  kind: "group" as const,
  id: area.id,
  label: area.label,
  icon: area.icon,
  description: area.pages.map((p) => p.label).join(", "),
  children: area.pages.map((page) => {
    const first = ADMIN_VIEWS.find((v) => v.page === page)!;
    return {
      kind: "leaf" as const,
      id: `${area.id}:${page.id}`,
      label: page.label,
      icon: page.icon,
      href: first.pageHref,
      description: page.description,
      mode: MODE_FOR_KIND[first.view.kind],
      key: first.key,
      ownerOnly: first.ownerOnly,
    };
  }),
}));

/** One entry in the command palette's flat, searchable list: one per view (tab). */
export interface NavEntry {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  sectionLabel: string;
  groupLabel?: string;
  mode?: NavMode;
  /** Extra command-palette matches without adding visible navigation items. */
  keywords?: string;
  href: string;
  /** The grant this entry needs to be reachable — omitted for owner-only entries. */
  key?: PermissionKey;
  /** True for entries only owners should ever see (the Permissions page itself). */
  ownerOnly?: boolean;
  /** The page label when this entry is one tab of a multi-tab page. */
  pageLabel: string;
}

/** Every navigable view in the admin dashboard, flattened for search. */
export const NAV_INDEX: NavEntry[] = ADMIN_VIEWS.map((v) => {
  const multi = v.page.views.length > 1;
  return {
    id: `${v.area.id}:${v.page.id}:${v.view.id}`,
    label: multi ? `${v.page.label} › ${v.view.label}` : v.page.label,
    pageLabel: v.page.label,
    description: v.page.description,
    icon: v.page.icon,
    sectionLabel: v.area.label,
    mode: MODE_FOR_KIND[v.view.kind],
    keywords: [v.page.keywords, v.view.keywords].filter(Boolean).join(" "),
    href: v.href,
    key: v.key,
    ownerOnly: v.ownerOnly,
  };
});

export function navLeaves(nodes: NavNode[]): NavLeaf[] {
  return nodes.flatMap((node) => (node.kind === "leaf" ? [node] : navLeaves(node.children)));
}

export function filterNavTree(
  nodes: NavNode[],
  canReach: (leaf: NavLeaf) => boolean,
): NavNode[] {
  const next: NavNode[] = [];
  for (const node of nodes) {
    if (node.kind === "leaf") {
      if (canReach(node)) next.push(node);
      continue;
    }
    const children = filterNavTree(node.children, canReach);
    if (children.length > 0) next.push({ ...node, children });
  }
  return next;
}

/** True when this href is the page the admin is looking at. */
export function hrefIsActive(
  href: string,
  pathname: string,
  _catalogSegment?: CatalogSegment,
): boolean {
  return href.split("?")[0] === canonicalAdminPath(pathname);
}

export const MODE_BADGE_META: Record<
  Exclude<NavMode, "overview">,
  { label: string; icon: ReactNode }
> = {
  config: { label: "Settings", icon: <Settings2 className="size-3" /> },
  analytics: { label: "Stats", icon: <BarChart3 className="size-3" /> },
  ops: { label: "Live", icon: <BarChart3 className="size-3" /> },
};
