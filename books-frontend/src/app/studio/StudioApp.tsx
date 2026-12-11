"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MotionConfig } from "framer-motion";
import { Button } from "@/ui/components/Button";
import { cn } from "@/ui/lib/cn";
import { useDevBanner } from "@/ui/layout/DevBannerProvider";
import { AccountDock } from "@/ui/layout/AccountDock";
import { CoverChip, SaveState } from "@/ui/layout/BookCrumb";
import { AuthDialog } from "@/ui/auth/AuthDialog";
import { GuestMigrationDialog } from "@/ui/auth/GuestMigrationDialog";
import { VerifyEmailBanner } from "@/ui/auth/VerifyEmailBanner";
import { Dashboard } from "@/ui/dashboard/Dashboard";
import { StorybookLoader } from "@/ui/library/StorybookLoader";
import { clientLog } from "@/platform/clientLogger";
import { TopBar } from "@/ui/layout/TopBar";
import { forgetLastBook, readLastBook, rememberLastBook } from "@/ui/layout/lastBook";
import { LowSparksBanner } from "@/ui/layout/LowSparksBanner";
import { SparksWelcome } from "@/ui/layout/SparksWelcome";
import { JobProgress } from "@/ui/layout/JobProgress";
import { ProjectConflictBanner, RecoveredChangesNotice, SaveFailureBanner } from "@/ui/layout/ProjectConflictBanner";
import { OrdersDialog } from "@/ui/checkout/OrdersDialog";
import { ContactDialog } from "@/ui/contact/ContactDialog";
import { SettingsDialog } from "@/ui/settings/SettingsDialog";
import { SparksShortfallDialog } from "@/ui/layout/SparksShortfallDialog";
import { ProjectWorkspace } from "@/ui/project/ProjectWorkspace";
import { flushProjectSaves, useProjectsStore } from "@/state/projectsStore";
import { useSettingsStore } from "@/state/settingsStore";
import { useAuthStore } from "@/state/authStore";
import { useJobsStore } from "@/state/jobsStore";
import { useOrdersStore } from "@/state/ordersStore";
import { usePaymentsStore } from "@/state/paymentsStore";
import { useDownloadsStore } from "@/state/downloadsStore";
import { DownloadsDialog } from "@/ui/checkout/DownloadsDialog";
import { useProfileStore } from "@/state/profileStore";
import { useAppConfigStore } from "@/state/appConfigStore";
import { useSparksStore } from "@/state/sparksStore";
import { rememberResumeDraw } from "@/state/chatStudio";
import { usePriceOverridesStore } from "@/state/priceOverridesStore";
import { useSubscriptionStore } from "@/state/subscriptionStore";
import { PlansDialog } from "@/ui/billing/PlansDialog";
import { useAccountUiStore } from "@/state/accountUiStore";
import { useCheckoutUiStore, type PurchaseKind } from "@/state/checkoutUiStore";
import { PurchaseConfirmation } from "@/ui/checkout/PurchaseConfirmation";
import { claimPendingReferral, rememberReferralCode } from "@/platform/referrals";
import { ARRIVAL_QUERY_KEYS, captureArrival } from "@/platform/acquisition";
import { checkoutReturnStatus } from "@/platform/payments";
import { useConsentStore } from "@/state/consentStore";
import { SessionTracker } from "@/ui/analytics/SessionTracker";
import { InviteFriendsDialog } from "@/ui/referrals/InviteFriendsDialog";
import { useCheckoutReturn } from "../../state/checkoutReturn";
import { clearCheckoutDraft } from "../../ui/checkout/checkoutDraft";
import { notify } from "@/ui/lib/notify";
import {
  parseStudioPath,
  studioPath,
} from "@/ui/studio/studioRoutes";
import { useChatStudio } from "@/state/chatStudio";

/** Past this, a library that still hasn't arrived counts as failed and offers "Try again". */
const LIBRARY_LOAD_TIMEOUT_MS = 20_000;

export default function StudioApp() {
  const router = useRouter();
  const pathname = usePathname();
  const devBanner = useDevBanner();
  const route = useMemo(() => parseStudioPath(pathname), [pathname]);
  const projects = useProjectsStore((s) => s.projects);
  const loadProjects = useProjectsStore((s) => s.load);
  const loadSingleProject = useProjectsStore((s) => s.loadSingleProject);
  const loadSettings = useSettingsStore((s) => s.load);
  const projectsLoaded = useProjectsStore((s) => s.loaded);
  const currentId = useProjectsStore((s) => s.currentId);
  const pendingEntryId = useProjectsStore((s) => s.pendingEntryId);
  const clearPendingEntry = useProjectsStore((s) => s.clearPendingEntry);
  const currentTitle = useProjectsStore(
    (s) => s.projects.find((project) => project.id === s.currentId)?.title,
  );
  const createProject = useProjectsStore((s) => s.createProject);
  const openProject = useProjectsStore((s) => s.openProject);
  const closeProject = useProjectsStore((s) => s.closeProject);
  const initAuth = useAuthStore((s) => s.init);
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const watchJobs = useJobsStore((s) => s.watch);
  const stopJobs = useJobsStore((s) => s.stop);
  const watchOrders = useOrdersStore((s) => s.watch);
  const stopOrders = useOrdersStore((s) => s.stop);
  const watchPayments = usePaymentsStore((s) => s.watch);
  const stopPayments = usePaymentsStore((s) => s.stop);
  const watchDownloads = useDownloadsStore((s) => s.watch);
  const stopDownloads = useDownloadsStore((s) => s.stop);
  const watchProfile = useProfileStore((s) => s.watch);
  const stopProfile = useProfileStore((s) => s.stop);
  const recordSession = useProfileStore((s) => s.recordSession);
  const subscribeConfig = useAppConfigStore((s) => s.subscribe);
  const watchSparks = useSparksStore((s) => s.watch);
  const stopSparks = useSparksStore((s) => s.stop);
  const loadPriceOverrides = usePriceOverridesStore((s) => s.load);
  const resetPriceOverrides = usePriceOverridesStore((s) => s.reset);
  const watchSubs = useSubscriptionStore((s) => s.watch);
  const stopSubs = useSubscriptionStore((s) => s.stop);
  const sparksEnabled = useAppConfigStore((s) => s.sparks.enabled);
  const ordersOpen = useAccountUiStore((s) => s.ordersOpen);
  const closeOrders = useAccountUiStore((s) => s.closeOrders);
  const downloadsOpen = useAccountUiStore((s) => s.downloadsOpen);
  const closeDownloads = useAccountUiStore((s) => s.closeDownloads);
  const inviteOpen = useAccountUiStore((s) => s.inviteOpen);
  const closeInvite = useAccountUiStore((s) => s.closeInvite);
  const openInvite = useAccountUiStore((s) => s.openInvite);
  const openConfirmation = useCheckoutUiStore((s) => s.openConfirmation);
  const closeGuide = useChatStudio((s) => s.close);
  const [projectsOwnerUid, setProjectsOwnerUid] = useState<string | null>(null);
  const rejectedBookRef = useRef<string | null>(null);
  const [libraryLoadFailed, setLibraryLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    initAuth();
  }, [initAuth]);

  // Live, world-readable global config (models, art-style examples, model costs).
  useEffect(() => {
    subscribeConfig();
  }, [subscribeConfig]);

  // Persistence is per-user (Firestore/Storage), so (re)load whenever the
  // signed-in user changes. Guest-first means a uid appears shortly after mount.
  // Closing first ensures a previous identity's open project never leaks across.
  useEffect(() => {
    if (!uid) return;
    const loadingUid = uid;
    setProjectsOwnerUid(null);
    setLibraryLoadFailed(false);
    closeProject();
    const initialRoute = parseStudioPath(window.location.pathname);
    if (initialRoute.kind === "project") {
      // Fast-path direct `/studio/{bookId}` entry: fetch the single requested
      // book first so the workspace can mount without waiting for the entire
      // library list to download and parse. If it fails, the full load below
      // is the one that reports the problem.
      void loadSingleProject(initialRoute.bookId)
        .then((found) => {
          if (found && useAuthStore.getState().user?.uid === loadingUid) {
            setProjectsOwnerUid(loadingUid);
          }
        })
        .catch(() => {});
    }
    let settled = false;
    const startedAt = Date.now();
    // A load that neither resolves nor rejects (a request the network never
    // answers, a local database that never opens) would otherwise leave the
    // spinner up for good — and a refresh lands in the same stall. Give up
    // after a while, say which step hung, and offer "Try again".
    const watchdog = window.setTimeout(() => {
      if (settled || useAuthStore.getState().user?.uid !== loadingUid) return;
      const listed = useProjectsStore.getState().loaded;
      clientLog.error({
        domain: "studio",
        event: "library.load.stalled",
        message: "The library did not finish loading in time.",
        context: { step: listed ? "recover-unsaved" : "list-books", waitedMs: Date.now() - startedAt },
      });
      setLibraryLoadFailed(true);
    }, LIBRARY_LOAD_TIMEOUT_MS);
    void loadProjects()
      .then(() => {
        settled = true;
        if (useAuthStore.getState().user?.uid === loadingUid) {
          setProjectsOwnerUid(loadingUid);
          // It got there after all: drop a stall message the watchdog put up.
          setLibraryLoadFailed(false);
        }
      })
      .catch((error: unknown) => {
        settled = true;
        // Without this the studio would sit on "Loading your library…" forever.
        if (useAuthStore.getState().user?.uid === loadingUid) {
          clientLog.error({
            domain: "studio",
            event: "library.load.failed",
            message: "The library could not be loaded.",
            error,
            context: { waitedMs: Date.now() - startedAt },
          });
          setLibraryLoadFailed(true);
        }
      })
      .finally(() => window.clearTimeout(watchdog));
    void loadSettings().catch(() => {});
    return () => window.clearTimeout(watchdog);
  }, [uid, loadAttempt, closeProject, loadProjects, loadSingleProject, loadSettings]);

  // The route is the source of truth for both the active book and workflow
  // destination. A route id is never trusted on its own: it can only select a
  // book returned from the active identity's UID-scoped Firestore collection.
  useEffect(() => {
    if (
      !uid ||
      accessLevel === "loading" ||
      projectsOwnerUid !== uid
    ) {
      return;
    }

    if (route.kind === "invalid") {
      closeProject();
      router.replace("/studio", { scroll: false });
      return;
    }

    if (route.kind === "library") {
      if (!projectsLoaded) return;
      rejectedBookRef.current = null;
      // Creation opens the book before navigation completes. Keep that book
      // selected and show the route loader instead of briefly rendering its
      // new card in the library.
      if (pendingEntryId && currentId === pendingEntryId) return;
      if (currentId) closeProject();
      return;
    }

    const project = projects.find((candidate) => candidate.id === route.bookId);
    if (!project) {
      if (!projectsLoaded) return;
      closeProject();
      if (rejectedBookRef.current !== route.bookId) {
        rejectedBookRef.current = route.bookId;
        notify.info("Book not found", "That storybook is unavailable or belongs to another account.");
      }
      router.replace("/studio", { scroll: false });
      return;
    }

    rejectedBookRef.current = null;
    if (pendingEntryId === project.id) clearPendingEntry();
    if (currentId !== project.id) openProject(project.id);

    if (!route.canonical) {
      // An old `/studio/{id}/{destination}` link. Keep the query: a Stripe
      // return can land on one, and rewriting the path bare would throw away
      // the `payment` id the confirmation screen needs to survive a refresh.
      const search = typeof window === "undefined" ? "" : window.location.search;
      router.replace(`${studioPath(project.id)}${search}`, { scroll: false });
    }
  }, [
    accessLevel,
    clearPendingEntry,
    closeProject,
    currentId,
    openProject,
    pendingEntryId,
    projects,
    projectsLoaded,
    projectsOwnerUid,
    route,
    router,
    uid,
  ]);

  // Drop the guided studio's conversation whenever no book is open. Changing
  // identity closes the project first, so this covers a guest→account switch too:
  // a transcript is one reader's own words and must never survive into another's
  // session, even for the moment before the new one loads.
  useEffect(() => {
    if (!currentId) closeGuide();
  }, [currentId, closeGuide]);

  // Track (and reconcile) the open project's generation jobs. This surfaces
  // background progress and applies results that finished while away.
  useEffect(() => {
    if (!uid || !currentId) {
      stopJobs();
      return;
    }
    watchJobs(currentId);
    return () => stopJobs();
  }, [uid, currentId, watchJobs, stopJobs]);

  // Mirror the user's order history (only full accounts can place orders, and
  // orders are owner-readable). Restart on identity change so they never leak.
  useEffect(() => {
    if (!uid || accessLevel !== "full") {
      stopOrders();
      stopPayments();
      stopDownloads();
      return;
    }
    watchOrders();
    watchPayments();
    watchDownloads();
    watchSubs();
    return () => {
      stopOrders();
      stopPayments();
      stopDownloads();
      stopSubs();
    };
  }, [
    uid,
    accessLevel,
    watchOrders,
    stopOrders,
    watchPayments,
    stopPayments,
    watchDownloads,
    stopDownloads,
    watchSubs,
    stopSubs,
  ]);

  // Mirror the Spark balance for EVERY signed-in identity — guests hold a small
  // starter balance too. Restarting on access-level changes also re-claims the
  // grant ladder, so the signup/verify bonuses land the moment they're earned.
  useEffect(() => {
    if (!uid || accessLevel === "loading") {
      stopSparks();
      return;
    }
    watchSparks();
    return () => stopSparks();
  }, [uid, accessLevel, watchSparks, stopSparks]);

  // Campaign price overrides are per-identity and, unlike everything else a
  // Spark quote needs, not world-readable — so they're fetched rather than
  // subscribed, and dropped on identity change so one account's promotion can
  // never price another's renders.
  useEffect(() => {
    if (!uid || accessLevel === "loading") {
      resetPriceOverrides();
      return;
    }
    loadPriceOverrides();
    return () => resetPriceOverrides();
  }, [uid, accessLevel, loadPriceOverrides, resetPriceOverrides]);

  // Surface the result of a Stripe Checkout redirect. A SUCCESS opens the
  // confirmation screen and leaves its params in place, so a refresh comes
  // straight back to it (the screen clears them when dismissed). Only the
  // cancellations — where there is nothing to follow — are toasts, and only
  // those params are stripped here.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout");
    const subscription = params.get("subscription");
    const sparks = params.get("sparks");
    const gift = params.get("gift");
    const ebook = params.get("ebook");
    const paymentId = params.get("payment");
    const projectId = params.get("project");
    const ref = params.get("ref");
    const hero = params.get("hero");
    const invite = params.get("invite");
    // A referral landing (`?ref=CODE`) is remembered until there's an identity to
    // attach it to (see the claim effect below).
    if (ref) rememberReferralCode(ref);
    // A QR scan or campaign link (`?qr=`, `?lt=`, `?utm_*`) is parked the same
    // way and for the same reason — see `platform/acquisition`. Must happen
    // HERE, not only in root `ArrivalInit`: this effect strips those params,
    // and child effects run first, so waiting for the layout would lose the
    // token on a `/studio?qr=` landing. Separate from `?ref=`: that says who
    // invited them, this says where they came from, and an auto-applied coupon
    // keys on the second.
    const consent = useConsentStore.getState();
    const capturedArrival = captureArrival({
      storage: consent.analytics || consent.marketing,
      marketing: consent.marketing,
    });
    // `?invite=1` — where the "invite someone else" button in our own emails lands.
    if (invite) openInvite();
    // A landing-page on-ramp (`?hero=Name`) is remembered until the guest
    // session + project list are ready, then a storybook is created for them.
    if (hero) {
      try {
        sessionStorage.setItem("pendingHeroName", hero.slice(0, 40));
      } catch {
        /* storage unavailable — they just land on the library */
      }
    }
    if (
      !checkout &&
      !subscription &&
      !sparks &&
      !gift &&
      !ebook &&
      !ref &&
      !hero &&
      !invite &&
      !capturedArrival
    ) {
      return;
    }

    const success: PurchaseKind | null =
      checkout === "success"
        ? "order"
        : ebook === "success"
          ? "ebook"
          : sparks === "success"
            ? "sparks"
            : gift === "success"
              ? "gift"
              : subscription === "success"
                ? "subscription"
                : null;

    const draw = params.get("draw");
    const returnedSession = params.get("session_id");
    const RETURN_KEYS = ["checkout", "subscription", "sparks", "gift", "ebook", "payment", "project", "session_id", "draw"];
    // Rewrite the address from what it is NOW (this may run after the replace below).
    const dropFromAddress = (keys: string[]) => {
      const now = new URLSearchParams(window.location.search);
      for (const key of keys) now.delete(key);
      const q = now.toString();
      router.replace(pathname + (q ? `?${q}` : ""), { scroll: false });
    };
    const showSuccess = (kind: PurchaseKind, late: boolean) => {
      if (kind === "sparks" && draw) {
        // Bought for a specific action: it starts by itself once the Sparks land.
        rememberResumeDraw(draw);
        notify.success("Payment received", "Your book starts drawing as soon as the Sparks arrive.");
        if (late) dropFromAddress(["sparks", "payment", "draw", "session_id"]);
        else for (const key of ["sparks", "payment", "draw"]) params.delete(key);
      } else {
        // Ordered: the address typed for it is not kept for the next order.
        if (kind === "order" && projectId) clearCheckoutDraft(projectId);
        openConfirmation({ kind, paymentId, projectId });
      }
    };
    if (success && returnedSession) {
      // In-app payments come back here after a cancelled PayPal/Klarna/bank
      // redirect as well: only a completed session gets the success screen.
      void checkoutReturnStatus(returnedSession).then((status) => {
        if (status === "open" || status === "expired") {
          notify.info("Payment not completed", "Nothing was charged. You can try again anytime.");
          if (success === "order") useCheckoutReturn.getState().askReopen();
          dropFromAddress(RETURN_KEYS);
        } else {
          showSuccess(success, true);
        }
      });
    } else if (success) {
      showSuccess(success, false);
    } else if (
      checkout === "cancel" ||
      ebook === "cancel" ||
      sparks === "cancel" ||
      gift === "cancel" ||
      subscription === "cancel"
    ) {
      notify.info("Checkout canceled", "No charge was made. You can try again anytime.");
      // Back on the book: the print checkout opens again, as it was left.
      if (checkout === "cancel") useCheckoutReturn.getState().askReopen();
    }

    // The confirmation screen owns its own params (it needs them to survive a
    // refresh) and clears them on dismiss, so only the rest are cleaned up here.
    if (!success) {
      for (const key of RETURN_KEYS) {
        params.delete(key);
      }
    }
    params.delete("ref");
    params.delete("hero");
    params.delete("invite");
    // Stripped once parked. A tracking parameter left in the address bar rides
    // along into any link this person shares, which would attribute the
    // recipient to a poster they never saw.
    for (const key of ARRIVAL_QUERY_KEYS) {
      params.delete(key);
    }
    const qs = params.toString();
    router.replace(pathname + (qs ? `?${qs}` : ""), { scroll: false });
  }, [openConfirmation, openInvite, pathname, router]);

  // Fulfil the landing-page on-ramp: once the (guest) session and project list
  // are ready, create the promised storybook and drop the visitor straight into
  // it. One-shot — the stored name is cleared before creating, so a failure or
  // refresh can't spawn duplicates.
  useEffect(() => {
    if (!uid || !projectsLoaded || accessLevel === "loading") return;
    let heroName: string | null = null;
    try {
      heroName = sessionStorage.getItem("pendingHeroName");
      if (heroName) {
        sessionStorage.removeItem("pendingHeroName");
      }
    } catch {
      return;
    }
    if (!heroName) return;
    void createProject(`${heroName}'s Storybook`, true)
      .then((projectId) => {
        router.replace(studioPath(projectId), { scroll: false });
      })
      .catch(() => {
        notify.errorWithDescription("Couldn't start your storybook", "Please try again from “New book” in your library.");
      });
  }, [uid, projectsLoaded, accessLevel, createProject, router]);

  // Attach a remembered referral code to whatever identity exists NOW — guest
  // included. Attribution has to happen while the invite link is still the reason
  // this person is here; the reward triggers are what stay gated on proof. Re-runs
  // on every identity change (guest → account) until the backend gives a final
  // answer, which is what makes a two-session signup still count.
  useEffect(() => {
    if (!uid || accessLevel === "loading") return;
    void claimPendingReferral().then((outcome) => {
      if (outcome === "attributed") {
        notify.success("Invite accepted", "Your friend's invitation is linked to your account.");
      }
    });
  }, [uid, accessLevel]);

  // Mirror the profile + saved address book for every signed-in identity.
  // Session metadata stays a full-account stamp.
  useEffect(() => {
    if (!uid || accessLevel === "loading") {
      stopProfile();
      return;
    }
    watchProfile();
    if (accessLevel === "full") {
      const user = useAuthStore.getState().user;
      void recordSession({
        displayName: user?.displayName ?? null,
        email: user?.email ?? null,
        photoURL: user?.photoURL ?? null,
        signupSource: user?.providerData?.[0]?.providerId ?? (user?.isAnonymous ? "guest" : null),
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 400) : null,
      });
    }
    return () => stopProfile();
  }, [uid, accessLevel, watchProfile, stopProfile, recordSession]);

  // The studio is open to every signed-in identity — guests included (they
  // draft and generate with their granted Sparks; purchases and premium tier
  // stay account-gated). Unverified accounts see a reminder banner instead of
  // a hard gate. `loading` still blocks so a stale currentId from a previous
  // identity can never leak in before auth resolves.
  const routedProject =
    route.kind === "project"
      ? projects.find((project) => project.id === route.bookId) ?? null
      : null;
  const inProject =
    route.kind === "project" &&
    currentId === route.bookId &&
    routedProject !== null &&
    projectsOwnerUid === uid &&
    accessLevel !== "loading";
  const enteringProject =
    route.kind === "library" &&
    pendingEntryId !== null &&
    currentId === pendingEntryId;
  const resolvingRoute =
    accessLevel === "loading" ||
    route.kind === "invalid" ||
    enteringProject ||
    (route.kind === "project" && !inProject) ||
    (uid !== null && !inProject && (!projectsLoaded || projectsOwnerUid !== uid));

  // The Chat studio shows work and Sparks in the conversation itself.
  const chatStudio = inProject;

  // Remember the open book on this device so marketing chrome can offer
  // "Continue <title>"; forget it once the library shows it is gone.
  useEffect(() => {
    if (inProject && uid && currentId && currentTitle) {
      rememberLastBook({ uid, id: currentId, title: currentTitle });
    }
  }, [inProject, uid, currentId, currentTitle]);
  useEffect(() => {
    if (!uid || !projectsLoaded || projectsOwnerUid !== uid) return;
    const last = readLastBook(uid);
    if (last && !projects.some((project) => project.id === last.id)) forgetLastBook();
  }, [uid, projectsLoaded, projectsOwnerUid, projects]);

  const navigateLibrary = useCallback(() => {
    void flushProjectSaves().finally(() => {
      router.push("/studio", { scroll: false });
    });
  }, [router]);

  const resolvingLabel =
    accessLevel === "loading"
      ? "Preparing your workspace…"
      : enteringProject || route.kind === "project"
        ? "Opening your storybook…"
        : "Loading your library…";

  return (
    <MotionConfig reducedMotion="user">
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-canvas",
        // Leaves room for the dev-environment banner (`h-6`) above it instead
        // of overflowing past the viewport — see ui/layout/DevEnvironmentBanner.
        devBanner ? "h-[calc(100vh-1.5rem)]" : "h-screen",
      )}
    >
      {/* Cookieless device/session beacon — see SessionTracker for the privacy
          reasoning. Mounted here rather than in the root layout because this is
          the shell every authenticated identity (guests included) passes
          through, and the beacon needs an identity to attribute to. */}
      <SessionTracker />
      <TopBar
        center={chatStudio ? undefined : <JobProgress />}
        crumbs={
          inProject
            ? [
                { label: "Library", onClick: navigateLibrary },
                {
                  label: currentTitle || "Untitled Story",
                  leading: currentId ? <CoverChip projectId={currentId} /> : undefined,
                  trailing: currentId ? <SaveState projectId={currentId} /> : undefined,
                },
              ]
            : [{ label: "Library" }]
        }
        right={
          <AccountDock sparks={accessLevel !== "loading" && sparksEnabled} quietSparks={chatStudio} />
        }
      />

      <ProjectConflictBanner />
      <SaveFailureBanner />
      <RecoveredChangesNotice />
      {accessLevel === "unverified" && <VerifyEmailBanner />}
      <SparksWelcome />
      {!chatStudio && <LowSparksBanner />}

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-canvas">
        {libraryLoadFailed && !inProject ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
            <p className="text-base font-semibold text-ink-800">We couldn&apos;t load your books.</p>
            <p className="max-w-sm text-sm text-ink-500">
              Your books are safe — this is usually a connection hiccup. Check your connection and try again.
            </p>
            <Button onClick={() => setLoadAttempt((n) => n + 1)}>Try again</Button>
          </div>
        ) : resolvingRoute ? (
          <StorybookLoader label={resolvingLabel} />
        ) : inProject ? (
          <ProjectWorkspace />
        ) : (
          <Dashboard />
        )}
      </main>

      <AuthDialog />
      <ContactDialog />
      <GuestMigrationDialog />
      <PlansDialog />
      {accessLevel === "full" && <OrdersDialog open={ordersOpen} onClose={closeOrders} />}
      {accessLevel === "full" && <DownloadsDialog open={downloadsOpen} onClose={closeDownloads} />}
      {/* Unverified accounts see the offer too — the dialog explains what they
          still need to do rather than hiding the feature until they do it. */}
      {accessLevel !== "loading" && accessLevel !== "guest" && (
        <InviteFriendsDialog open={inviteOpen} onClose={closeInvite} />
      )}
      <SettingsDialog />
      <SparksShortfallDialog />
      <PurchaseConfirmation />
    </div>
    </MotionConfig>
  );
}
