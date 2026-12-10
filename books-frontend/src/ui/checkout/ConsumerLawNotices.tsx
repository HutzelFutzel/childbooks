"use client";

/**
 * EU consumer-law pieces of checkout (see `core/config/consumerLaw.ts`):
 *   - {@link DigitalWaiverCheckbox}: § 356(5) BGB consent before an ebook purchase;
 *   - {@link PersonalisedGoodsNote}: § 312g(2) no. 1 BGB note on printed books;
 *   - {@link BindingOrderNote}: says what the § 312j(3) order button does.
 * Links to the withdrawal notice and terms resolve through the admin-managed
 * legal documents and are left out while a document isn't live.
 */
import { liveLegalLinkByRole, legalHref, type LegalLink } from "../../core/config/legal";
import { euConsumerRulesApply } from "../../core/config/consumerLaw";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useLegalT } from "../i18n/legalT";

/** Whether the EU consumer-law UI applies for a buyer in `country` (when known). */
export function useEuConsumerRules(country?: string | null): boolean {
  const euMode = useAppConfigStore((s) => s.legal.euMode);
  return euConsumerRulesApply({ euMode, country });
}

function DocLink({ link, children }: { link: LegalLink; children: React.ReactNode }) {
  const legal = useAppConfigStore((s) => s.legal);
  const href = legalHref(legal, link);
  const external = link.source === "external";
  return (
    <a
      href={href}
      target="_blank"
      rel={external ? "noopener noreferrer" : "noopener"}
      className="font-medium underline underline-offset-2 hover:text-ink-900"
    >
      {children}
    </a>
  );
}

function useLegalDocLinks() {
  const legal = useAppConfigStore((s) => s.legal);
  return {
    withdrawal: liveLegalLinkByRole(legal, "withdrawal"),
    terms: liveLegalLinkByRole(legal, "terms"),
  };
}

/**
 * The unticked consent box for digital content. Controlled: the dialog keeps
 * the state and blocks its pay button until `checked`.
 */
export function DigitalWaiverCheckbox({
  checked,
  onChange,
  showRequired,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Show the "please tick" hint (after a blocked attempt). */
  showRequired?: boolean;
}) {
  const { t } = useLegalT();
  const { withdrawal } = useLegalDocLinks();
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-3 text-left text-xs leading-relaxed text-ink-700">
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 rounded border-ink-300 accent-ink-900"
          aria-describedby={showRequired && !checked ? "digital-waiver-required" : undefined}
        />
        <span>
          {t("checkout.legal.digitalWaiver")}
          {withdrawal && (
            <>
              {" "}
              <DocLink link={withdrawal}>{t("checkout.legal.withdrawalLink")}</DocLink>
            </>
          )}
        </span>
      </label>
      {showRequired && !checked && (
        <p id="digital-waiver-required" role="alert" className="mt-2 font-medium text-danger-600">
          {t("checkout.legal.digitalWaiverRequired")}
        </p>
      )}
    </div>
  );
}

/** Short note for personalised (print) books, linking the withdrawal notice. */
export function PersonalisedGoodsNote() {
  const { t } = useLegalT();
  const { withdrawal } = useLegalDocLinks();
  return (
    <p className="text-sm leading-relaxed text-ink-500">
      {t("checkout.legal.personalisedNote")}
      {withdrawal && (
        <>
          {" "}
          <DocLink link={withdrawal}>{t("checkout.legal.withdrawalLink")}</DocLink>
        </>
      )}
    </p>
  );
}

/**
 * The § 356(5) consent, restated next to the pay button of the in-app pay step
 * (the hosted page shows the same words as Stripe's `custom_text`).
 */
export function DigitalWaiverGivenNote() {
  const { t } = useLegalT();
  return <p className="text-xs leading-relaxed text-ink-600">{t("checkout.legal.digitalWaiverGiven")}</p>;
}

/**
 * "Clicking “Buy now” takes you to secure payment…" plus the terms link.
 * `inApp`: the button sits in our own pay step and charges directly, so the
 * note says it places the order rather than leading to payment.
 */
export function BindingOrderNote({
  button,
  inApp = false,
  className = "text-sm leading-relaxed text-ink-500",
}: {
  button: string;
  inApp?: boolean;
  className?: string;
}) {
  const { t } = useLegalT();
  const { terms } = useLegalDocLinks();
  return (
    <p className={className}>
      {t(inApp ? "checkout.legal.inAppBindingNote" : "checkout.legal.bindingOrderNote", { button })}
      {terms && (
        <>
          {" "}
          {t.rich("checkout.legal.termsApply", {
            terms: (chunks) => <DocLink link={terms}>{chunks}</DocLink>,
          })}
        </>
      )}
    </p>
  );
}
