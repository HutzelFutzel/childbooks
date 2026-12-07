"use client";

import { ContactDialog } from "../contact/ContactDialog";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/600.css";
import { useEffect, useMemo, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { useDownloadsStore } from "../../state/downloadsStore";
import { useOrdersStore } from "../../state/ordersStore";
import { usePaymentsStore } from "../../state/paymentsStore";
import { useProfileStore } from "../../state/profileStore";
import { useSparksStore } from "../../state/sparksStore";
import { useSubscriptionStore } from "../../state/subscriptionStore";
import { AuthDialog } from "../auth/AuthDialog";
import { AccountDock } from "../layout/AccountDock";
import { Button } from "../components/Button";
import { PurchaseConfirmation } from "../checkout/PurchaseConfirmation";
import { SparksBadge } from "../layout/SparksBadge";
import { TopBar } from "../layout/TopBar";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { AccountSheet } from "./AccountSheet";
import { Bookplate } from "./Bookplate";
import { ContentsChips, ContentsNav, type ContentsItem } from "./ContentsNav";
import { SparksAccountContent } from "./SparksAccountContent";
import { DownloadsSection } from "./sections/DownloadsSection";
import { InvitesSection } from "./sections/InvitesSection";
import { MembershipSection } from "./sections/MembershipSection";
import { OrdersSection } from "./sections/OrdersSection";
import { SettingsSection } from "./sections/SettingsSection";

type AccountSection = "settings" | "sparks" | "membership" | "orders" | "downloads" | "invites";

interface AccountNavItem {
  id: AccountSection;
  label: string;
  /** The chapter heading on the sheet. */
  title: string;
  description: string;
  fullAccountOnly?: boolean;
  referralOnly?: boolean;
}

const ACCOUNT_NAV: AccountNavItem[] = [
  {
    id: "settings",
    label: "Settings",
    title: "Settings",
    description: "Your account and creative preferences.",
  },
  {
    id: "sparks",
    label: "Sparks",
    title: "Your Sparks",
    description: "Balance, top-ups and activity.",
  },
  {
    id: "membership",
    label: "Membership",
    title: "Membership",
    description: "Plans, benefits and billing.",
    fullAccountOnly: true,
  },
  {
    id: "orders",
    label: "Orders",
    title: "Orders & payments",
    description: "Printed books, payments and receipts.",
    fullAccountOnly: true,
  },
  {
    id: "downloads",
    label: "Downloads",
    title: "Your downloads",
    description: "Your digital books, ready anytime.",
    fullAccountOnly: true,
  },
  {
    id: "invites",
    label: "Invite friends",
    title: "Invite friends",
    description: "Share your link and follow rewards.",
    referralOnly: true,
  },
];

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

export default function AccountApp() {
  const pathname = usePathname();
  const router = useRouter();
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const uid = user?.uid ?? null;
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const referralEnabled = useAppConfigStore((s) => s.referral.enabled);
  const configLoaded = useAppConfigStore((s) => s.loaded);
  const subscribeConfig = useAppConfigStore((s) => s.subscribe);
  const watchProfile = useProfileStore((s) => s.watch);
  const stopProfile = useProfileStore((s) => s.stop);
  const watchSparks = useSparksStore((s) => s.watch);
  const stopSparks = useSparksStore((s) => s.stop);
  const watchOrders = useOrdersStore((s) => s.watch);
  const stopOrders = useOrdersStore((s) => s.stop);
  const watchPayments = usePaymentsStore((s) => s.watch);
  const stopPayments = usePaymentsStore((s) => s.stop);
  const watchDownloads = useDownloadsStore((s) => s.watch);
  const stopDownloads = useDownloadsStore((s) => s.stop);
  const watchSubscriptions = useSubscriptionStore((s) => s.watch);
  const stopSubscriptions = useSubscriptionStore((s) => s.stop);

  useEffect(() => {
    subscribeConfig("account");
  }, [subscribeConfig]);

  useEffect(() => {
    if (!uid || accessLevel === "loading") {
      stopProfile();
      stopSparks();
      return;
    }
    watchProfile();
    watchSparks();
    return () => {
      stopProfile();
      stopSparks();
    };
  }, [accessLevel, stopProfile, stopSparks, uid, watchProfile, watchSparks]);

  useEffect(() => {
    if (!uid || accessLevel !== "full") {
      stopOrders();
      stopPayments();
      stopDownloads();
      stopSubscriptions();
      return;
    }
    watchOrders();
    watchPayments();
    watchDownloads();
    watchSubscriptions();
    return () => {
      stopOrders();
      stopPayments();
      stopDownloads();
      stopSubscriptions();
    };
  }, [
    accessLevel,
    stopDownloads,
    stopOrders,
    stopPayments,
    stopSubscriptions,
    uid,
    watchDownloads,
    watchOrders,
    watchPayments,
    watchSubscriptions,
  ]);

  const visibleNav = useMemo(
    () =>
      ACCOUNT_NAV.filter(
        (item) =>
          (!item.fullAccountOnly || accessLevel === "full") &&
          (!item.referralOnly || !configLoaded || referralEnabled),
      ),
    [accessLevel, configLoaded, referralEnabled],
  );

  const requestedSection = pathname.split("/")[2] as AccountSection | undefined;
  const active = visibleNav.find((item) => item.id === requestedSection) ?? visibleNav[0];

  useEffect(() => {
    if (!ready || !user || accessLevel === "loading" || !active) return;
    if (requestedSection !== active.id) router.replace(`/account/${active.id}`);
  }, [accessLevel, active, ready, requestedSection, router, user]);

  const signedIn = Boolean(user && !user.isAnonymous);
  const contents: ContentsItem[] = useMemo(
    () => visibleNav.map((item, i) => ({ id: item.id, label: item.label, numeral: NUMERALS[i] ?? String(i + 1) })),
    [visibleNav],
  );
  const activeNumeral = contents.find((item) => item.id === active?.id)?.numeral ?? "I";
  const showAccount = ready && accessLevel !== "loading" && signedIn && Boolean(active);

  // The opening: the bookplate is set down, then the contents ink in line by line.
  const asideRef = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const aside = asideRef.current;
      if (!showAccount || !aside || prefersReducedMotion()) return;
      gsap
        .timeline({ defaults: { ease: "power3.out" } })
        .from("[data-account-plate]", { y: -18, rotate: -9, autoAlpha: 0, duration: 0.7, ease: "back.out(1.6)" })
        .from("[data-account-greeting]", { x: -8, autoAlpha: 0, duration: 0.45 }, 0.2)
        .from("[data-toc-heading], [data-toc-item]", { x: -10, autoAlpha: 0, duration: 0.45, stagger: 0.05 }, 0.25);
    },
    { dependencies: [showAccount], scope: asideRef },
  );

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        crumbs={[
          { label: "Library", href: "/studio" },
          { label: active ? `Account · ${active.label}` : "Account" },
        ]}
        right={<AccountDock sparks={false} />}
      />

      {/* `accessLevel` stays "loading" while nobody is signed in (this page never
          mints a guest), so gate the spinner on an actual user: a signed-out
          visitor must get the sign-in prompt, not an endless spinner. */}
      {!ready || (user && accessLevel === "loading") ? (
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 className="size-6 animate-spin text-brand-600" />
        </div>
      ) : !signedIn ? (
        <main className="mx-auto flex min-h-[72vh] max-w-md flex-col items-center justify-center px-6 text-center">
          <div
            aria-hidden
            className="w-24 -rotate-3 rounded-lg bg-white p-1.5 shadow-lifted ring-1 ring-paper-400"
          >
            <div className="flex aspect-[4/5] flex-col items-center justify-center rounded-[5px] border border-brand-300 outline outline-1 -outline-offset-4 outline-brand-200">
              <span className="text-[7.5px] font-semibold tracking-[0.2em] text-brand-700">EX LIBRIS</span>
              <span className="mt-1 font-hand text-2xl leading-none text-brand-600">you?</span>
            </div>
          </div>
          <h1 className="mt-7 font-editorial text-3xl font-semibold tracking-[-0.015em] text-ink-900">Your account</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-500">
            Sign in to manage Sparks, orders, downloads and invitations.
          </p>
          <Button className="mt-6" onClick={() => openAuthDialog(undefined, { mode: "signin" })}>
            Sign in
          </Button>
        </main>
      ) : active && user ? (
        <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 sm:px-6 sm:pt-10 lg:px-8 lg:pt-14">
          <div className="mb-6 lg:hidden">
            <Bookplate user={user} className="mb-5" />
            <ContentsChips items={contents} active={active.id} />
          </div>

          <div className="grid items-start gap-12 lg:grid-cols-[14.5rem_minmax(0,1fr)] xl:gap-16">
            <aside ref={asideRef} className="sticky top-24 hidden lg:block">
              <Bookplate user={user} />
              <p data-toc-heading className="mt-9 mb-2 font-editorial text-[15px] text-ink-500 italic">
                Contents
              </p>
              <ContentsNav items={contents} active={active.id} />
            </aside>

            <AccountSheet
              chapterKey={active.id}
              numeral={activeNumeral}
              title={active.title}
              lede={active.description}
            >
              <AccountSectionContent section={active.id} />
            </AccountSheet>
          </div>
        </main>
      ) : null}

      <AuthDialog />
      {/* Opened by Settings → Help and the order list's "contact us" links. */}
      <ContactDialog />
      <SparksBadge walletOnly />
      <PurchaseConfirmation />
    </div>
  );
}

function AccountSectionContent({ section }: { section: AccountSection }) {
  switch (section) {
    case "settings":
      return <SettingsSection />;
    case "sparks":
      return <SparksAccountContent />;
    case "membership":
      return <MembershipSection />;
    case "orders":
      return <OrdersSection />;
    case "downloads":
      return <DownloadsSection />;
    case "invites":
      return <InvitesSection />;
  }
}
