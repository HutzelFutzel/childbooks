"use client";

import { usePathname } from "next/navigation";
import { CircleHelp, MessageCircleQuestion, PenLine } from "lucide-react";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useConsentStore } from "../../../state/consentStore";
import { useSupportUiStore } from "../../../state/supportUiStore";
import { legalHref, visibleLegalLinks } from "../../../core/config/legal";
import { useLegalT } from "../../i18n/legalT";
import { PanelDivider, PanelFoot, PanelHead, PanelRow, PanelSection } from "./panel";

/**
 * Help: a small way in before the full contact form. Answers first, then a
 * person; the legal colophon lives in its foot (moved out of the account menu).
 * From the workspace, site pages open in a new tab so the book stays open.
 */
export function HelpMenu({ close, workspace }: { close: () => void; workspace: boolean }) {
  const openContact = useSupportUiStore((s) => s.openContact);
  const legal = useAppConfigStore((s) => s.legal);
  const cookieEnabled = useAppConfigStore((s) => s.cookieConfig.enabled);
  const openPreferences = useConsentStore((s) => s.openPreferences);
  const links = visibleLegalLinks(legal, "footer");
  const { t } = useLegalT();
  const pathname = usePathname();

  return (
    <div>
      <PanelHead icon={<CircleHelp />} title="Help" subtitle="We typically reply within 24 hours" />
      <PanelDivider />
      <PanelSection>
        <PanelRow
          icon={<MessageCircleQuestion />}
          label="Common questions"
          href="/#faq"
          external={workspace}
          onClick={(e) => {
            // Already on the landing page: glide down instead of reloading.
            if (!workspace && pathname === "/") {
              const faq = document.getElementById("faq");
              if (faq) {
                e?.preventDefault();
                faq.scrollIntoView({ behavior: "smooth", block: "start" });
                history.replaceState(null, "", "#faq");
              }
            }
            close();
          }}
        />
        <PanelRow
          icon={<PenLine />}
          label="Write to us"
          hint="About a book, an order or your account"
          tone="strong"
          onClick={() => {
            close();
            openContact();
          }}
        />
      </PanelSection>
      {(links.length > 0 || cookieEnabled) && (
        <PanelFoot className="flex-wrap justify-start gap-x-3 gap-y-1">
          {links.map((l) => (
            <a key={l.id} href={legalHref(legal, l)} target="_blank" rel="noreferrer" onClick={close} className="transition hover:text-ink-900">
              {l.label}
            </a>
          ))}
          {legal.euMode && (
            <a href="/cancel" target="_blank" rel="noreferrer" onClick={close} className="transition hover:text-ink-900">
              {t("contracts.footerLink")}
            </a>
          )}
          {cookieEnabled && (
            <button
              type="button"
              onClick={() => {
                close();
                openPreferences();
              }}
              className="transition hover:text-ink-900"
            >
              Cookie settings
            </button>
          )}
        </PanelFoot>
      )}
    </div>
  );
}
