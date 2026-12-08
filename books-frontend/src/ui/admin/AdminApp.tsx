"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Eye, Loader2, Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/ui/components/Skeleton";
import { Button } from "@/ui/components/Button";
import { Drawer } from "@/ui/components/Drawer";
import { AuthDialog } from "@/ui/auth/AuthDialog";
import { ContactDialog } from "@/ui/contact/ContactDialog";
import { SettingsDialog } from "@/ui/settings/SettingsDialog";
import { OrdersDialog } from "@/ui/checkout/OrdersDialog";
import { PlansDialog } from "@/ui/billing/PlansDialog";
import { SparksBadge } from "@/ui/layout/SparksBadge";
import { cn } from "@/ui/lib/cn";
import { useDevBanner } from "@/ui/layout/DevBannerProvider";
import { useAuthStore } from "@/state/authStore";
import { useAccountUiStore } from "@/state/accountUiStore";
import { useAppConfigStore } from "@/state/appConfigStore";
import { useAdminAccess } from "@/state/adminAccessStore";
import { AccessLoadState, SectionGate } from "./AccessGate";
import {
  useAdminTab,
  adminHref,
  canonicalAdminPath,
  type ConfigTabId,
} from "./adminTabStore";
import { ADMIN_VIEWS, canonicalAdminUrl, viewForPath, type AdminAreaDef, type ResolvedView } from "./adminRoutes";
import { useAdminPrefs } from "./adminPrefs";
import { AdminTopBar, SandboxStrip } from "./AdminTopBar";
import { SidebarShortcut, usePaletteActions } from "./adminActions";
import { AdminSidebarNav } from "./AdminSidebarNav";
import { AdminPageHeader } from "./AdminPageHeader";
import { CommandPalette } from "./CommandPalette";
import { FindOnPage, useRecordSource, useSettingsSource } from "./adminSettingsSearch";
import { AdminShortcuts, ShortcutHelp } from "./adminShortcuts";
import { MOTION, PageReveal, dur, motionOn } from "./adminMotion";
import { gsap } from "../lib/gsap";
import { AdminProgressBar, LoadingState, useAdminBusy } from "./LoadingState";
import { ConfigReady, configDocsForPage } from "./ConfigReady";
import { CurrencyCoverageBanner } from "./CurrencyCoverage";
import { AdminConfirmHost } from "./ConfirmDialog";
import { AdminNavigationGuard } from "./AdminNavigationGuard";

/** Shown while a tab's code downloads; also lights the top progress bar. */
function TabLoader() {
  useAdminBusy(true);
  return <LoadingState label="Loading section…" />;
}

/** One line of the startup checklist: done, in progress, or still waiting. */
function StartupStep({ label, state }: { label: string; state: "done" | "active" | "waiting" }) {
  return (
    <li
      className={cn(
        "flex items-center gap-2 text-sm",
        state === "done" ? "text-ink-700" : state === "active" ? "font-medium text-ink-900" : "text-ink-400",
      )}
    >
      {state === "done" ? (
        <CheckCircle2 className="size-4 text-success-500" />
      ) : state === "active" ? (
        <Loader2 className="size-4 animate-spin text-brand-500" />
      ) : (
        <span className="size-4 rounded-full ring-1 ring-inset ring-ink-200" />
      )}
      {label}
    </li>
  );
}

/**
 * The one screen shown from first paint until the dashboard is ready. Replaces
 * three different full-screen spinners with a stable layout (sidebar outline +
 * a checklist of what's being waited on), so the page doesn't keep restarting.
 * The steps run in parallel, so each shows its own state rather than a
 * misleading "step 2 of 3".
 */
function AdminStartup({
  signedIn,
  adminVerified,
  permissionsLoaded,
}: {
  signedIn: boolean;
  adminVerified: boolean;
  permissionsLoaded: boolean;
}) {
  useAdminBusy(true);
  const stateOf = (done: boolean): "done" | "active" => (done ? "done" : "active");
  return (
    <>
      <aside
        className="hidden w-64 shrink-0 space-y-3 border-r border-ink-100 bg-white px-3 py-4 lg:block"
        aria-hidden
      >
        <Skeleton className="h-8" />
        <Skeleton className="h-32" />
        <Skeleton className="h-40" />
        <Skeleton className="h-24" />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-5 px-6" role="status" aria-live="polite">
        <div className="text-center">
          <p className="text-base font-semibold text-ink-900">Getting the dashboard ready…</p>
          <p className="mt-1 text-xs text-ink-500">This only takes a moment.</p>
        </div>
        <ul className="space-y-2">
          <StartupStep label="Signing you in" state={stateOf(signedIn)} />
          <StartupStep label="Verifying admin access" state={signedIn ? stateOf(adminVerified) : "waiting"} />
          <StartupStep label="Loading your permissions" state={signedIn ? stateOf(permissionsLoaded) : "waiting"} />
        </ul>
      </div>
    </>
  );
}

const ModelConfigTab = dynamic(() => import("./tabs/ModelConfigTab").then((m) => m.ModelConfigTab), { loading: TabLoader });
const ArtStylesTab = dynamic(() => import("./tabs/ArtStylesTab").then((m) => m.ArtStylesTab), { loading: TabLoader });
const LayoutsTab = dynamic(() => import("./tabs/LayoutsTab").then((m) => m.LayoutsTab), { loading: TabLoader });
const AudienceTab = dynamic(() => import("./tabs/AudienceTab").then((m) => m.AudienceTab), { loading: TabLoader });
const StoryCraftTab = dynamic(() => import("./tabs/StoryCraftTab").then((m) => m.StoryCraftTab), { loading: TabLoader });
const BookLanguagesTab = dynamic(() => import("./tabs/BookLanguagesTab").then((m) => m.BookLanguagesTab), { loading: TabLoader });
const TypographyTab = dynamic(() => import("./tabs/TypographyTab").then((m) => m.TypographyTab), { loading: TabLoader });
const GuideTab = dynamic(() => import("./tabs/GuideTab").then((m) => m.GuideTab), { loading: TabLoader });
const PromptsTab = dynamic(() => import("./tabs/PromptsTab").then((m) => m.PromptsTab), { loading: TabLoader });
const ModelCostsTab = dynamic(() => import("./tabs/ModelCostsTab").then((m) => m.ModelCostsTab), { loading: TabLoader });
const BusinessOverviewTab = dynamic(() => import("./tabs/BusinessOverviewTab").then((m) => m.BusinessOverviewTab), { loading: TabLoader });
const CatalogTab = dynamic(() => import("./tabs/CatalogTab").then((m) => m.CatalogTab), { loading: TabLoader });
const MarketsTab = dynamic(() => import("./tabs/MarketsTab").then((m) => m.MarketsTab), { loading: TabLoader });
const FinancialTab = dynamic(() => import("./tabs/FinancialTab").then((m) => m.FinancialTab), { loading: TabLoader });
const DiscountPlannerTab = dynamic(() => import("./tabs/DiscountPlannerTab").then((m) => m.DiscountPlannerTab), { loading: TabLoader });
const PlansTab = dynamic(() => import("./tabs/PlansTab").then((m) => m.PlansTab), { loading: TabLoader });
const SparksTab = dynamic(() => import("./tabs/SparksTab").then((m) => m.SparksTab), { loading: TabLoader });
const ReferralsTab = dynamic(() => import("./tabs/ReferralsTab").then((m) => m.ReferralsTab), { loading: TabLoader });
const AffiliatesTab = dynamic(() => import("./tabs/AffiliatesTab").then((m) => m.AffiliatesTab), { loading: TabLoader });
const CampaignsTab = dynamic(() => import("./tabs/CampaignsTab").then((m) => m.CampaignsTab), { loading: TabLoader });
const CouponsTab = dynamic(() => import("./tabs/CouponsTab").then((m) => m.CouponsTab), { loading: TabLoader });
const SurveysTab = dynamic(() => import("./tabs/SurveysTab").then((m) => m.SurveysTab), { loading: TabLoader });
const SystemHealthTab = dynamic(() => import("./tabs/SystemHealthTab").then((m) => m.SystemHealthTab), { loading: TabLoader });
const SeoTab = dynamic(() => import("./tabs/marketing/SeoTab").then((m) => m.SeoTab), { loading: TabLoader });
const HomepageTab = dynamic(() => import("./tabs/marketing/HomepageTab").then((m) => m.HomepageTab), { loading: TabLoader });
const BlogTab = dynamic(() => import("./tabs/marketing/BlogTab").then((m) => m.BlogTab), { loading: TabLoader });
const LandingPagesTab = dynamic(() => import("./tabs/marketing/LandingPagesTab").then((m) => m.LandingPagesTab), { loading: TabLoader });
const BrandingTab = dynamic(() => import("./tabs/marketing/BrandingTab").then((m) => m.BrandingTab), { loading: TabLoader });
const TrackedLinksTab = dynamic(() => import("./tabs/marketing/TrackedLinksTab").then((m) => m.TrackedLinksTab), { loading: TabLoader });
const QrCodesTab = dynamic(() => import("./tabs/marketing/QrCodesTab").then((m) => m.QrCodesTab), { loading: TabLoader });
const AnnouncementsTab = dynamic(() => import("./tabs/marketing/AnnouncementsTab").then((m) => m.AnnouncementsTab), { loading: TabLoader });
const ContactInboxTab = dynamic(() => import("./tabs/communication/ContactInboxTab").then((m) => m.ContactInboxTab), { loading: TabLoader });
const EmailTab = dynamic(() => import("./tabs/communication/EmailTab").then((m) => m.EmailTab), { loading: TabLoader });
const SlackTab = dynamic(() => import("./tabs/communication/SlackTab").then((m) => m.SlackTab), { loading: TabLoader });
const LegalDocsTab = dynamic(() => import("./tabs/legal/LegalDocsTab").then((m) => m.LegalDocsTab), { loading: TabLoader });
const CookieConsentTab = dynamic(() => import("./tabs/legal/CookieConsentTab").then((m) => m.CookieConsentTab), { loading: TabLoader });
const GdprTab = dynamic(() => import("./tabs/legal/GdprTab").then((m) => m.GdprTab), { loading: TabLoader });
const AnalysisTab = dynamic(() => import("./analysis/AnalysisTab").then((m) => m.AnalysisTab), { loading: TabLoader });
const PermissionsTab = dynamic(() => import("./tabs/PermissionsTab").then((m) => m.PermissionsTab), { loading: TabLoader });

function ConfigTabPanel({ tab }: { tab: ConfigTabId }) {
  switch (tab) {
    case "overview":
      return <BusinessOverviewTab />;
    case "catalog":
      return <CatalogTab />;
    case "markets":
      return <MarketsTab />;
    case "memberships":
      return <PlansTab />;
    case "sparks":
      return <SparksTab />;
    case "financial":
      return <FinancialTab />;
    case "discounts":
      return <DiscountPlannerTab />;
    case "models":
      return <ModelConfigTab />;
    case "artStyles":
      return <ArtStylesTab />;
    case "layouts":
      return <LayoutsTab />;
    case "audience":
      return <AudienceTab />;
    case "storyCraft":
      return <StoryCraftTab />;
    case "bookLanguages":
      return <BookLanguagesTab />;
    case "typography":
      return <TypographyTab />;
    case "guide":
      return <GuideTab />;
    case "prompts":
      return <PromptsTab />;
    case "modelCosts":
      return <ModelCostsTab />;
    case "system":
      return <SystemHealthTab />;
    default:
      return null;
  }
}

/**
 * Admin-only dashboard, served at `/admin`. The `isAdmin` check below is a
 * cosmetic gate — every write goes through the backend `/admin/*` routes which
 * independently enforce admin status, so a non-admin reaching this page can't do
 * anything anyway.
 */
export default function AdminApp() {
  const router = useRouter();
  const pathname = usePathname();
  const devBanner = useDevBanner();
  const initAuth = useAuthStore((s) => s.init);
  const ready = useAuthStore((s) => s.ready);
  const adminReady = useAuthStore((s) => s.adminReady);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const subscribeConfig = useAppConfigStore((s) => s.subscribe);
  const subscribeAdminModelCosts = useAppConfigStore((s) => s.subscribeAdminModelCosts);
  const section = useAdminTab((s) => s.section);
  const configTab = useAdminTab((s) => s.configTab);
  const marketingTab = useAdminTab((s) => s.marketingTab);
  const communicationTab = useAdminTab((s) => s.communicationTab);
  const legalTab = useAdminTab((s) => s.legalTab);
  const ordersOpen = useAccountUiStore((s) => s.ordersOpen);
  const closeOrders = useAccountUiStore((s) => s.closeOrders);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const showHelp = useCallback(() => setHelpOpen(true), []);

  const initAccess = useAdminAccess((s) => s.init);
  const reloadAccess = useAdminAccess((s) => s.reload);
  const accessLoaded = useAdminAccess((s) => s.loaded);
  const accessError = useAdminAccess((s) => s.error);
  const canRead = useAdminAccess((s) => s.canRead);
  const me = useAdminAccess((s) => s.me);
  const isOwnerAccess = useAdminAccess((s) => s.isOwner());
  const viewAsUid = useAdminAccess((s) => s.viewAsUid);
  const setViewAsUid = useAdminAccess((s) => s.setViewAsUid);
  const previewAdmins = useAdminAccess((s) => s.admins);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  // Start the permissions request as soon as a real account is signed in — in
  // parallel with the `admins/{uid}` check above, not after it. The backend is
  // the authority on admin access (it 403s a non-admin, who never sees the
  // result: AccessDenied renders first), and this cuts one full round trip off
  // the "Verifying admin access…" → dashboard wait.
  const hasRealAccount = useAuthStore((s) => Boolean(s.user && !s.user.isAnonymous));
  useEffect(() => {
    if (hasRealAccount) void initAccess();
  }, [hasRealAccount, initAccess]);

  // Fetch the landing tab's code while auth and permissions are in flight, so it
  // is already on hand when access resolves instead of starting its download then.
  useEffect(() => {
    if (canonicalAdminPath(window.location.pathname) === adminHref("configuration", "overview")) {
      void import("./tabs/BusinessOverviewTab");
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    subscribeConfig("admin");
    subscribeAdminModelCosts();
    // No-op if the early request above is running or done; retries it if it failed.
    void initAccess();
  }, [isAdmin, subscribeConfig, subscribeAdminModelCosts, initAccess]);

  // Old bookmarks and partial URLs land on their canonical page and tab.
  const searchParams = useSearchParams();
  const search = searchParams.toString() ? `?${searchParams.toString()}` : "";
  useEffect(() => {
    const canonical = canonicalAdminUrl(pathname, search);
    if (canonical !== `${pathname}${search}`) router.replace(canonical, { scroll: false });
  }, [pathname, search, router]);

  // Admin-only look: neutral surfaces and a fixed accent that the public
  // Branding settings can't recolour. On <body> so dialogs (portals) get it too.
  useEffect(() => {
    document.body.classList.add("admin-theme");
    return () => document.body.classList.remove("admin-theme");
  }, []);

  // Compact density scales the whole admin (every size is in rem) a notch down.
  const density = useAdminPrefs((s) => s.density);
  useEffect(() => {
    document.body.classList.toggle("admin-compact", density === "compact");
    return () => document.body.classList.remove("admin-compact");
  }, [density]);

  const canOpen = useCallback(
    (v: ResolvedView) => (v.ownerOnly ? isOwnerAccess : !v.key || canRead(v.key)),
    // `me`/`viewAsUid` change what `canRead` answers without changing its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canRead, isOwnerAccess, me, viewAsUid],
  );

  const canonicalPath = canonicalAdminPath(pathname);
  const current = viewForPath(canonicalPath);
  const pageViews = current ? ADMIN_VIEWS.filter((v) => v.page === current.page && canOpen(v)) : [];

  // A page the admin can't open says so (with a way on) instead of silently
  // swapping to another page — that teleport was easy to mistake for a glitch.
  const blocked = isAdmin && accessLoaded && (!current || !canOpen(current));
  const fallbackView = blocked ? ADMIN_VIEWS.find(canOpen) : undefined;

  const visit = useAdminPrefs((s) => s.visit);
  useEffect(() => {
    if (current && !blocked) visit(current.href);
  }, [current, blocked, visit]);

  // The content pane starts at the top of each new page; the sidebar keeps its
  // own scroll position because the shell is no longer rebuilt on navigation.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [canonicalPath]);

  const collapsed = useAdminPrefs((s) => s.sidebarCollapsed);
  const setCollapsed = useAdminPrefs((s) => s.setSidebarCollapsed);
  const paletteActions = usePaletteActions({
    current,
    search,
    systemHref: adminHref("configuration", "system"),
    onShowShortcuts: showHelp,
  });
  const canOpenHref = useCallback(
    (href: string) => {
      const view = viewForPath(href);
      return Boolean(view && canOpen(view));
    },
    [canOpen],
  );
  const settingsSource = useSettingsSource(canOpenHref);
  const recordSource = useRecordSource(canOpenHref);
  const areaHref = useCallback(
    (area: AdminAreaDef) => ADMIN_VIEWS.find((v) => v.area === area && canOpen(v))?.href ?? null,
    [canOpen],
  );
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const toggleHelp = useCallback(() => setHelpOpen((o) => !o), []);
  const paletteSources = useMemo(() => [settingsSource, recordSource], [settingsSource, recordSource]);
  const ready_ = isAdmin && accessLoaded;

  // The sidebar eases between full width and the icon rail. The width comes
  // from the class (rem-based, so density applies); only the change is tweened.
  const asideRef = useRef<HTMLElement>(null);
  const asideWidth = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    gsap.killTweensOf(el);
    gsap.set(el, { clearProps: "width" });
    const to = el.offsetWidth;
    const from = asideWidth.current;
    asideWidth.current = to;
    if (from === null || from === to || !motionOn()) return;
    gsap.fromTo(el, { width: from }, { width: to, duration: dur(MOTION.base), ease: MOTION.easeInOut, clearProps: "width" });
  }, [collapsed, ready_]);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-canvas",
        devBanner ? "h-[calc(100vh-1.5rem)]" : "h-screen",
      )}
    >
      <AdminProgressBar />
      {isAdmin && <SandboxStrip systemHref={adminHref("configuration", "system")} />}
      <AdminTopBar showSearch={ready_} onSearch={() => setPaletteOpen(true)} onMenu={() => setNavOpen(true)} />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {!ready || !adminReady ? (
          <AdminStartup signedIn={ready} adminVerified={adminReady} permissionsLoaded={accessLoaded} />
        ) : !isAdmin ? (
          <AccessDenied onLeave={() => router.push("/studio")} />
        ) : !accessLoaded ? (
          accessError ? (
            <AccessLoadState error={accessError} onRetry={() => void reloadAccess()} />
          ) : (
            <AdminStartup signedIn adminVerified permissionsLoaded={false} />
          )
        ) : (
          <>
            <aside
              ref={asideRef}
              className={cn(
                "hidden shrink-0 overflow-hidden border-r border-ink-200/70 bg-ink-50/40 pt-3 lg:block",
                collapsed ? "w-14" : "w-60",
              )}
            >
              <AdminSidebarNav pathname={pathname} canOpen={canOpen} onOpenPalette={() => setPaletteOpen(true)} />
            </aside>

            <Drawer
              open={navOpen}
              onClose={() => setNavOpen(false)}
              side="left"
              title="Admin"
              widthClass="max-w-[17rem]"
            >
              <div className="h-[calc(100dvh-4rem)] py-2">
                <AdminSidebarNav
                  pathname={pathname}
                  canOpen={canOpen}
                  allowCollapse={false}
                  onOpenPalette={() => {
                    setNavOpen(false);
                    setPaletteOpen(true);
                  }}
                  onNavigate={() => setNavOpen(false)}
                />
              </div>
            </Drawer>

            <div ref={contentRef} className="min-w-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-7xl px-5 py-6 sm:px-8">
                {current && !blocked && <AdminPageHeader current={current} views={pageViews} search={search} />}

                {!blocked && <CurrencyCoverageBanner />}

                {viewAsUid && (
                  <div className="mb-5 flex items-center justify-between gap-3 rounded-lg bg-accent-50 px-4 py-2.5 text-sm text-accent-800 ring-1 ring-accent-100">
                    <span className="flex items-center gap-2">
                      <Eye className="size-4" />
                      Previewing as{" "}
                      <strong>
                        {previewAdmins.find((a) => a.uid === viewAsUid)?.email ?? viewAsUid}
                      </strong>{" "}
                      — every page renders read-only while this is on.
                    </span>
                    <Button variant="secondary" size="sm" onClick={() => setViewAsUid(null)}>
                      Exit preview
                    </Button>
                  </div>
                )}

                <PageReveal key={canonicalPath}>
                {blocked ? (
                  <NoAccess
                    fallbackHref={fallbackView?.href}
                    fallbackLabel={fallbackView?.page.label}
                  />
                ) : (
                  <>
                {section === "configuration" && (
                  <SectionGate permissionKey={`configuration.${configTab}`}>
                    <ConfigReady docs={configDocsForPage("configuration", configTab)}>
                      <ConfigTabPanel tab={configTab} />
                    </ConfigReady>
                  </SectionGate>
                )}
                {section === "analysis" && <AnalysisTab />}
                {section === "permissions" && isOwnerAccess && <PermissionsTab />}
                {section === "marketing" && (
                  <SectionGate permissionKey={`marketing.${marketingTab}`}>
                    <ConfigReady docs={configDocsForPage("marketing", marketingTab)}>
                      {marketingTab === "referrals" && <ReferralsTab />}
                      {marketingTab === "affiliates" && <AffiliatesTab />}
                      {marketingTab === "campaigns" && <CampaignsTab />}
                      {marketingTab === "coupons" && <CouponsTab />}
                      {marketingTab === "links" && <TrackedLinksTab />}
                      {marketingTab === "surveys" && <SurveysTab />}
                      {marketingTab === "homepage" && <HomepageTab />}
                      {marketingTab === "announcements" && <AnnouncementsTab />}
                      {marketingTab === "seo" && <SeoTab />}
                      {marketingTab === "blog" && <BlogTab />}
                      {marketingTab === "landingPages" && <LandingPagesTab />}
                      {marketingTab === "branding" && <BrandingTab />}
                      {marketingTab === "qrCodes" && <QrCodesTab />}
                    </ConfigReady>
                  </SectionGate>
                )}
                {section === "communication" && (
                  <SectionGate permissionKey={`communication.${communicationTab}`}>
                    <ConfigReady docs={configDocsForPage("communication", communicationTab)}>
                      {communicationTab === "contact" && <ContactInboxTab />}
                      {communicationTab === "transactional-emails" && <EmailTab />}
                      {communicationTab === "admin-slack" && <SlackTab />}
                    </ConfigReady>
                  </SectionGate>
                )}
                {section === "legal" && (
                  <SectionGate permissionKey={`legal.${legalTab}`}>
                    <ConfigReady docs={configDocsForPage("legal", legalTab)}>
                      {legalTab === "documents" && <LegalDocsTab />}
                      {legalTab === "cookies" && <CookieConsentTab />}
                      {legalTab === "gdpr" && <GdprTab />}
                    </ConfigReady>
                  </SectionGate>
                )}
                  </>
                )}
                </PageReveal>
              </div>
            </div>
          </>
        )}
      </main>

      <AuthDialog />
      <ContactDialog />
      <SettingsDialog />
      <PlansDialog />
      <SparksBadge walletOnly />
      <OrdersDialog open={ordersOpen} onClose={closeOrders} />
      {ready_ && <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} actions={paletteActions} extraSources={paletteSources} />}
      {ready_ && <SidebarShortcut collapsed={collapsed} setCollapsed={setCollapsed} />}
      {ready_ && <FindOnPage container={contentRef} />}
      {ready_ && <AdminShortcuts onOpenPalette={openPalette} onToggleHelp={toggleHelp} areaHref={areaHref} />}
      {ready_ && <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} areaHref={areaHref} />}
      <AdminConfirmHost />
      <AdminNavigationGuard />
    </div>
  );
}

function NoAccess({ fallbackHref, fallbackLabel }: { fallbackHref?: string; fallbackLabel?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 text-center" role="alert">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-ink-100 text-ink-500">
        <Lock className="size-6" />
      </span>
      <div>
        <h2 className="text-lg font-semibold text-ink-900">You don&apos;t have access to this page</h2>
        <p className="mt-1 max-w-sm text-sm text-ink-500">
          Ask the dashboard owner to grant it under Permissions, or pick another page from the menu.
        </p>
      </div>
      {fallbackHref && (
        <Link
          href={fallbackHref}
          className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50"
        >
          Go to {fallbackLabel ?? "an available page"}
        </Link>
      )}
    </div>
  );
}

function AccessDenied({ onLeave }: { onLeave: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-accent-100 text-accent-600">
        <ShieldAlert className="size-6" />
      </span>
      <div>
        <h2 className="text-lg font-semibold text-ink-900">Admin access required</h2>
        <p className="mt-1 max-w-sm text-sm text-ink-500">
          This area is restricted to administrators. Sign in with an admin account, or head back to
          the studio.
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={onLeave}>
        Back to studio
      </Button>
    </div>
  );
}
