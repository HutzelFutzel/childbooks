"use client";

/**
 * The admin dashboard's single route registry.
 *
 * Everything about where a screen lives is defined here once and derived
 * everywhere else: the URL, the sidebar, breadcrumbs, the page tabs, the ⌘K
 * index, the permission each view needs, and the redirects from old URLs.
 *
 *   area  → a sidebar section ("Marketing")
 *   page  → one feature, one sidebar entry ("Coupons")
 *   view  → a tab of that page ("Codes", "Redemptions")
 *
 * Rule: one feature is one page. A feature's settings and its statistics are
 * tabs of the same page, never two sidebar entries.
 *
 * URLs: `/admin/<area>/<page>` opens a page's first view, and
 * `/admin/<area>/<page>/<view>` any other one. Each view points at the existing
 * screen it renders (`legacy`), so the screens themselves need no changes, and
 * every old URL (`/admin/analysis/orders`, `/admin/configuration/catalog?segment=ebook`, …)
 * redirects to its new home.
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
  Globe,
  Handshake,
  Hash,
  HeartPulse,
  Home,
  Image as ImageIcon,
  Inbox,
  KeyRound,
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
  Settings,
  Share2,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Stamp,
  Tablet,
  Tag,
  Terminal,
  Ticket,
  TrendingUp,
  Truck,
  Type,
  UserX,
  Users,
  Wand2,
} from "lucide-react";
import type { PermissionKey } from "../../core/config/permissions";
import type {
  AnalysisTabId,
  CatalogSegment,
  CommunicationTabId,
  ConfigTabId,
  LegalTabId,
  MarketingTabId,
} from "./adminTabStore";

/** The existing screen a view renders (the pre-registry section/tab address). */
export type LegacyView =
  | { section: "configuration"; tab: ConfigTabId; segment?: CatalogSegment }
  | { section: "analysis"; tab: AnalysisTabId }
  | { section: "marketing"; tab: MarketingTabId }
  | { section: "communication"; tab: CommunicationTabId }
  | { section: "legal"; tab: LegalTabId }
  | { section: "permissions" };

/** What a view is for — shown as a small badge in search results. */
export type ViewKind = "overview" | "settings" | "stats" | "live";

export interface AdminViewDef {
  /** URL segment of this tab. */
  id: string;
  /** Tab label. */
  label: string;
  kind: ViewKind;
  legacy: LegacyView;
  /** Extra words ⌘K should match. */
  keywords?: string;
}

export interface AdminPageDef {
  id: string;
  label: string;
  icon: ReactNode;
  description: string;
  keywords?: string;
  views: AdminViewDef[];
}

export interface AdminAreaDef {
  id: string;
  label: string;
  icon: ReactNode;
  pages: AdminPageDef[];
  /** Pinned to the bottom of the sidebar (Settings). */
  bottom?: boolean;
}

const icon = (Icon: typeof Home) => <Icon className="size-4" />;

const config = (tab: ConfigTabId, segment?: CatalogSegment): LegacyView => ({
  section: "configuration",
  tab,
  ...(segment ? { segment } : {}),
});
const analysis = (tab: AnalysisTabId): LegacyView => ({ section: "analysis", tab });
const marketing = (tab: MarketingTabId): LegacyView => ({ section: "marketing", tab });
const communication = (tab: CommunicationTabId): LegacyView => ({ section: "communication", tab });
const legal = (tab: LegalTabId): LegacyView => ({ section: "legal", tab });

/** A page with a single view (no tab bar). */
function single(
  id: string,
  label: string,
  Icon: typeof Home,
  description: string,
  legacyView: LegacyView,
  kind: ViewKind,
  keywords?: string,
): AdminPageDef {
  return {
    id,
    label,
    icon: icon(Icon),
    description,
    keywords,
    views: [{ id: "main", label, kind, legacy: legacyView }],
  };
}

export const ADMIN_AREAS: AdminAreaDef[] = [
  {
    id: "home",
    label: "Home",
    icon: icon(Home),
    pages: [
      single(
        "home",
        "Home",
        Home,
        "What needs your attention today, the live pulse of the business, and the business-model map.",
        config("overview"),
        "overview",
        "dashboard overview control center pulse summary today attention",
      ),
    ],
  },
  {
    id: "orders",
    label: "Orders",
    icon: icon(ShoppingBag),
    pages: [
      single("print-orders", "Print orders", Truck, "Every print order, where it stands, and what needs your attention.", analysis("orders"), "live", "fulfillment lulu printer shipping tracking reprint stuck failed resolve rejected needs attention"),
      single("payments", "Payments", CreditCard, "Every purchase — print books, digital editions, Spark packs, gifts and memberships — with refunds and Stripe health.", analysis("payments"), "live", "stripe charges refunds disputes chargebacks ebook e-book digital edition pdf download spark pack gift membership subscription purchases sales"),
      single("invoices", "Invoices", FileText, "Every invoice and credit note: issue, correct, export, and design them.", analysis("invoices"), "live", "credit note receipt vat datev export"),
    ],
  },
  {
    id: "customers",
    label: "Customers",
    icon: icon(Users),
    pages: [
      single("users", "Users & activity", Users, "Who signed up, logged in, and stayed active across markets.", analysis("users"), "stats", "accounts signups logins retention active users"),
      single("books", "Books created", BookOpen, "Books people are making, inspecting, and finishing.", analysis("projects"), "stats", "projects library stories book viewer"),
      single("inbox", "Contact inbox", Inbox, "Messages sent from the public contact form.", communication("contact"), "live", "support messages contact form"),
      single("data-requests", "Data requests (GDPR)", UserX, "Customer data export and deletion requests.", legal("gdpr"), "live", "gdpr privacy delete export dsar"),
    ],
  },
  {
    id: "products",
    label: "Products & pricing",
    icon: icon(Tag),
    pages: [
      single("print-books", "Print books", BookOpen, "Physical hardcover and softcover books offered at checkout.", config("catalog", "print"), "settings", "catalog hardcover softcover formats price"),
      single("print-options", "Print options", ImageIcon, "Pictures for every choice on a print book — shared by all books, set once.", config("catalog", "options"), "settings", "catalog paper binding pictures"),
      single("digital-edition", "Digital edition", Tablet, "The finished book sold as a downloadable PDF.", config("catalog", "ebook"), "settings", "ebook pdf download catalog"),
      single("spark-packs", "Spark packs", Sparkles, "One-time Spark top-ups between renewals.", config("catalog", "packs"), "settings", "catalog top up credits"),
      single("memberships", "Memberships", CreditCard, "Recurring subscription plans, perks, and Stripe billing.", config("memberships"), "settings", "plans subscription recurring tiers"),
      single("sparks", "Sparks economy", Sparkles, "How AI generation is metered, granted, and priced.", config("sparks"), "settings", "credits metering grants action pricing"),
      single("markets", "Markets & shipping", Globe, "Which countries we sell to, shipping policies, and what the printer reaches.", config("markets"), "settings", "countries shipping regions coverage"),
      single("currencies-tax", "Currencies & tax", Coins, "Currencies, FX fees, tax, and sale guardrails behind every price.", config("financial"), "settings", "fx vat tax rounding currency fees margin"),
      single("sale-planner", "Sale planner", Percent, "What a discount does to every product's margin and break-even.", config("discounts"), "settings", "discount sale break-even margin"),
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    icon: icon(Megaphone),
    pages: [
      {
        id: "campaigns",
        label: "Campaigns",
        icon: icon(Megaphone),
        description: "Promotions — refunds, gifts and price breaks — and what they bring in.",
        keywords: "promotions promo offers",
        views: [
          { id: "setup", label: "Campaigns", kind: "settings", legacy: marketing("campaigns") },
          { id: "results", label: "Results", kind: "stats", legacy: analysis("campaigns"), keywords: "redemptions revenue lift cost" },
        ],
      },
      {
        id: "coupons",
        label: "Coupons",
        icon: icon(Ticket),
        description: "Codes a customer types, codes that apply automatically, and how they are used.",
        keywords: "codes discount vouchers",
        views: [
          { id: "codes", label: "Codes", kind: "settings", legacy: marketing("coupons") },
          { id: "redemptions", label: "Redemptions", kind: "stats", legacy: analysis("coupons"), keywords: "usage discount volume" },
        ],
      },
      {
        id: "referrals",
        label: "Referrals",
        icon: icon(Share2),
        description: "The invite-a-friend program: rules, rewards, budget, funnel and payouts.",
        keywords: "invite friend refer",
        views: [
          { id: "program", label: "Program", kind: "settings", legacy: marketing("referrals"), keywords: "rules rewards daily budget" },
          { id: "funnel", label: "Funnel & payouts", kind: "stats", legacy: analysis("referrals"), keywords: "conversion payouts" },
        ],
      },
      {
        id: "affiliates",
        label: "Affiliates",
        icon: icon(Handshake),
        description: "The partner program, its commission rules, and partner results.",
        keywords: "partners rewardful commission",
        views: [
          { id: "program", label: "Program", kind: "settings", legacy: marketing("affiliates") },
          { id: "stats", label: "Partner stats", kind: "stats", legacy: analysis("affiliates"), keywords: "clicks conversions commissions" },
        ],
      },
      single("links", "Tracked links", Link2, "Short links per channel, post or partner, so you can see where new customers come from.", marketing("links"), "settings", "short links utm go slug attribution"),
      {
        id: "qr-codes",
        label: "QR codes",
        icon: icon(QrCode),
        description: "Printable QR codes, their destinations, and how often they are scanned.",
        keywords: "qr print flyer",
        views: [
          { id: "codes", label: "Codes", kind: "settings", legacy: marketing("qrCodes") },
          { id: "scans", label: "Scan stats", kind: "stats", legacy: analysis("qrCodes"), keywords: "scans conversion" },
        ],
      },
      {
        id: "surveys",
        label: "Surveys",
        icon: icon(ClipboardList),
        description: "Post-checkout questions, who gets asked, and the customer profile they build.",
        keywords: "questions survey profile segments",
        views: [
          { id: "questions", label: "Questions", kind: "settings", legacy: marketing("surveys") },
          { id: "responses", label: "Customer profile", kind: "stats", legacy: analysis("surveys"), keywords: "responses buyer segments" },
        ],
      },
    ],
  },
  {
    id: "website",
    label: "Website",
    icon: icon(Globe),
    pages: [
      single("homepage", "Homepage", ImageIcon, "Homepage illustrations, SEO alt text, AI prompts, inline copy slots and customer stories.", marketing("homepage"), "settings", "hero illustrations copy customer stories testimonials"),
      single("landing-pages", "Landing pages", LayoutTemplate, "Campaign and SEO pages built from one template, with their own slug and status.", marketing("landingPages"), "settings", "lp pages slug"),
      single("blog", "Blog", Newspaper, "Public articles and readership stats.", marketing("blog"), "settings", "articles posts content"),
      single("announcements", "Announcements", PartyPopper, "Site-wide banners and notices.", marketing("announcements"), "settings", "banner notice"),
      single("seo", "SEO", Search, "Titles, descriptions, and indexing rules.", marketing("seo"), "settings", "meta title description robots indexing"),
      single("branding", "Branding", Stamp, "Logo, name, colors and storefront chrome.", marketing("branding"), "settings", "logo colors theme name back cover"),
    ],
  },
  {
    id: "studio",
    label: "Studio & AI",
    icon: icon(Wand2),
    pages: [
      {
        id: "guided-studio",
        label: "Guided studio",
        icon: icon(Compass),
        description: "Persona, facts, wording, skills and story options of the chat studio — and how its flows perform.",
        keywords: "chat guide agent persona wording",
        views: [
          { id: "setup", label: "Configure", kind: "settings", legacy: config("guide") },
          { id: "flows", label: "Flow analytics", kind: "stats", legacy: analysis("flows"), keywords: "steps vs chat turns accuracy" },
        ],
      },
      single("age-bands", "Age bands", BookOpen, "Writing, pacing, reading levels, and safety for each age.", config("audience"), "settings", "audience age writing reading level safety"),
      single("story-craft", "Story craft", Wand2, "Story structure and creative choices the pipeline follows by default.", config("storyCraft"), "settings", "structure plot pacing"),
      single("art-styles", "Art styles", ImageIcon, "Illustration styles offered in the studio.", config("artStyles"), "settings", "illustration style references"),
      single("layouts", "Page layouts", LayoutTemplate, "How a book is laid out on the page.", config("layouts"), "settings", "page layout masks geometry"),
      single("typography", "Typography", Type, "Fonts offered in the studio.", config("typography"), "settings", "fonts"),
      single("languages", "Book languages", Languages, "Languages a book can be written in.", config("bookLanguages"), "settings", "locale translation"),
      single("models", "Models & rates", Cpu, "Which AI models run each generation step, and what they cost.", config("models"), "settings", "llm openai gemini model costs pricing rates generation tuning"),
      single("prompts", "Prompts", MessageSquareText, "Prompt templates for each generation step.", config("prompts"), "settings", "templates"),
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: icon(BarChart3),
    pages: [
      single("finance", "Finance & P&L", Coins, "Revenue, fees, operating costs, and net contribution.", analysis("finance"), "stats", "revenue profit loss margin net contribution"),
      single("costs", "AI & print costs", DollarSign, "What AI generation and print fulfillment cost.", analysis("costs"), "stats", "spend cost per book"),
      single("product-sales", "Product sales", Package, "How each print format, digital edition, and pack is selling.", analysis("products"), "stats", "sales units revenue"),
      single("channels", "Channels", TrendingUp, "Which channels, campaigns and links bring accounts, and what they're worth.", analysis("channels"), "stats", "acquisition attribution sources utm"),
      single("devices", "Devices", Smartphone, "Conversion and activity across phones, tablets, and desktops.", analysis("devices"), "stats", "mobile desktop tablet browser"),
    ],
  },
  {
    id: "settings",
    label: "Settings",
    icon: icon(Settings),
    bottom: true,
    pages: [
      single("team", "Team & permissions", KeyRound, "Who can open this dashboard, and what they can read or change.", { section: "permissions" }, "settings", "admins access roles invite permissions"),
      single("emails", "Emails", Mail, "Receipts, password resets, and order updates the app sends.", communication("transactional-emails"), "settings", "transactional email templates"),
      single("slack", "Slack alerts", Hash, "Operational alerts posted to the admin Slack channel.", communication("admin-slack"), "settings", "notifications alerts"),
      single("legal-documents", "Legal documents", FileText, "Terms of service, privacy policy, and imprint.", legal("documents"), "settings", "terms privacy imprint policy"),
      single("cookie-consent", "Cookie consent", Cookie, "Consent categories and the cookie banner.", legal("cookies"), "settings", "cookies banner tracking consent"),
      single("system", "System health", HeartPulse, "Runtime health checks, secrets & API keys, webhooks, and the sandbox/live billing switch.", config("system"), "live", "sandbox live billing secrets api keys webhooks health"),
      single("logs", "Logs & diagnostics", Terminal, "Structured frontend and backend events, user timelines, AI root-cause analysis, and Slack fatal alerts.", analysis("logs"), "live", "errors fatal crash debugging traces timeline"),
    ],
  },
];

// ---- Derived lookups -----------------------------------------------------------

export interface ResolvedView {
  area: AdminAreaDef;
  page: AdminPageDef;
  view: AdminViewDef;
  /** Canonical URL of this view. */
  href: string;
  /** Canonical URL of its page (= its first view). */
  pageHref: string;
  /** Permission needed to open it; absent for owner-only views. */
  key?: PermissionKey;
  ownerOnly: boolean;
}

export function pagePath(area: AdminAreaDef, page: AdminPageDef): string {
  return area.id === "home" ? "/admin/home" : `/admin/${area.id}/${page.id}`;
}

export function permissionKeyFor(legacyView: LegacyView): PermissionKey | undefined {
  if (legacyView.section === "permissions") return undefined;
  return `${legacyView.section}.${legacyView.tab}` as PermissionKey;
}

export const ADMIN_VIEWS: ResolvedView[] = ADMIN_AREAS.flatMap((area) =>
  area.pages.flatMap((page) =>
    page.views.map((view, index) => {
      const pageHref = pagePath(area, page);
      return {
        area,
        page,
        view,
        pageHref,
        href: index === 0 ? pageHref : `${pageHref}/${view.id}`,
        key: permissionKeyFor(view.legacy),
        ownerOnly: view.legacy.section === "permissions",
      };
    }),
  ),
);

export const HOME_HREF = "/admin/home";

function legacyId(v: LegacyView): string {
  if (v.section === "permissions") return "permissions";
  if (v.section === "configuration" && v.tab === "catalog") return `configuration/catalog/${v.segment ?? "print"}`;
  return `${v.section}/${v.tab}`;
}

const BY_LEGACY = new Map(ADMIN_VIEWS.map((v) => [legacyId(v.view.legacy), v]));
const BY_HREF = new Map(ADMIN_VIEWS.map((v) => [v.href, v]));

/** The new home of an old section/tab address. */
export function viewForLegacy(v: LegacyView): ResolvedView | undefined {
  return BY_LEGACY.get(legacyId(v));
}

/** The view a canonical admin path shows. */
export function viewForPath(path: string): ResolvedView | undefined {
  return BY_HREF.get(path.replace(/\/$/, ""));
}

const OLD_SECTIONS = new Set(["configuration", "analysis", "marketing", "communication", "legal", "permissions"]);

/** Old tab ids that were renamed or folded into another screen. */
const OLD_ALIASES: Record<string, string> = {
  "configuration/modelCosts": "configuration/models",
  "configuration/ageWriting": "configuration/audience",
};

const DEFAULT_OLD_TAB: Record<string, string> = {
  configuration: "overview",
  analysis: "users",
  marketing: "referrals",
  communication: "contact",
  legal: "documents",
};

/**
 * The canonical URL (path + query) for any admin URL, old or new. Unknown
 * pages fall back to Home; old addresses map to their new page and tab; query
 * parameters other than the old catalog `segment` are kept.
 */
export function canonicalAdminUrl(pathname: string, search = ""): string {
  const params = new URLSearchParams(search);
  const segments = pathname.split("/").filter(Boolean);
  const keepQuery = () => {
    const q = params.toString();
    return q ? `?${q}` : "";
  };
  if (segments[0] !== "admin" || segments.length === 1) return HOME_HREF + keepQuery();

  const path = `/${segments.join("/")}`;
  if (BY_HREF.has(path)) return path + keepQuery();
  // `/admin/<area>/<page>/<firstViewId>` is the page itself.
  const parent = `/${segments.slice(0, 3).join("/")}`;
  const pageView = BY_HREF.get(parent);
  if (pageView) {
    const match = ADMIN_VIEWS.find((v) => v.pageHref === parent && v.view.id === segments[3]);
    return (match?.href ?? parent) + keepQuery();
  }

  // `/admin/<area>` opens the area's first page.
  const areaOnly = segments.length === 2 ? ADMIN_AREAS.find((a) => a.id === segments[1]) : undefined;
  if (areaOnly?.pages[0]) return pagePath(areaOnly, areaOnly.pages[0]) + keepQuery();

  // Old URL scheme (checked after the new one: `marketing` is both an old
  // section and a new area, and both agree where their shared pages live): /admin/<section>/<tab>[?segment=…]
  if (OLD_SECTIONS.has(segments[1]!)) {
    const section = segments[1]!;
    let id = section === "permissions" ? "permissions" : `${section}/${segments[2] ?? DEFAULT_OLD_TAB[section]}`;
    id = OLD_ALIASES[id] ?? id;
    if (id === "configuration/catalog") {
      const segment = params.get("segment");
      id = `configuration/catalog/${segment && BY_LEGACY.has(`configuration/catalog/${segment}`) ? segment : "print"}`;
      params.delete("segment");
    }
    const target = BY_LEGACY.get(id) ?? BY_LEGACY.get(`${section}/${DEFAULT_OLD_TAB[section]}`);
    return (target?.href ?? HOME_HREF) + keepQuery();
  }

  // `/admin/<area>` opens the area's first page.
  const area = ADMIN_AREAS.find((a) => a.id === segments[1]);
  if (area?.pages[0]) return pagePath(area, area.pages[0]) + keepQuery();
  return HOME_HREF + keepQuery();
}

/** Canonical path only (no query). */
export function canonicalAdminPathname(pathname: string): string {
  return canonicalAdminUrl(pathname).split("?")[0]!;
}
