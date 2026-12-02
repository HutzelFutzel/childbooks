"use client";

import { BookOpen, CreditCard, Download, LogOut, Package, Settings, Shield, Users } from "lucide-react";
import { useAuthStore, userLabel, userSecondaryLine } from "../../../state/authStore";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useOrdersStore } from "../../../state/ordersStore";
import { unseenDownloadCount, useDownloadsStore } from "../../../state/downloadsStore";
import { PanelDivider, PanelHead, PanelRow, PanelSection } from "./panel";

/**
 * The account menu — the same on the landing page and in the workspace, and
 * the same list in the phone sheet. Short on purpose: your things, your
 * settings, sign out. Help, legal and cookies live in Help; Sparks has its
 * own item.
 */
export function AccountMenu({ close, children }: { close: () => void; /** Shown under the head (the phone sheet puts Sparks here). */ children?: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const signOutUser = useAuthStore((s) => s.signOutUser);
  const referralEnabled = useAppConfigStore((s) => s.referral.enabled);
  const ordersNeedAttention = useOrdersStore((s) =>
    s.orders.some((o) => o.stage === "onHold" || o.stage === "error"),
  );
  const unseenDownloads = useDownloadsStore((s) => unseenDownloadCount(s.downloads));

  return (
    <div>
      <PanelHead title={userLabel(user)} subtitle={userSecondaryLine(user) ?? "Signed in"} />
      {children}
      <PanelDivider />
      <PanelSection>
        <PanelRow icon={<BookOpen />} label="Your library" href="/studio" onClick={close} />
        <PanelRow icon={<Package />} label="Orders" href="/account/orders" attention={ordersNeedAttention} onClick={close} />
        <PanelRow icon={<Download />} label="Downloads" href="/account/downloads" count={unseenDownloads} onClick={close} />
      </PanelSection>
      <PanelDivider />
      <PanelSection>
        <PanelRow icon={<CreditCard />} label="Membership" href="/account/membership" onClick={close} />
        <PanelRow icon={<Settings />} label="Settings" href="/account/settings" onClick={close} />
        {referralEnabled && accessLevel !== "guest" && (
          <PanelRow icon={<Users />} label="Invite friends" href="/account/invites" onClick={close} />
        )}
        {isAdmin && <PanelRow icon={<Shield />} label="Admin" href="/admin" tone="strong" onClick={close} />}
      </PanelSection>
      <PanelDivider />
      <PanelSection>
        <PanelRow
          icon={<LogOut />}
          label="Sign out"
          tone="danger"
          onClick={() => {
            close();
            void signOutUser();
          }}
        />
      </PanelSection>
    </div>
  );
}
