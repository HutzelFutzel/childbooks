"use client";

/**
 * The payment step for every purchase that has no checkout page of its own:
 * Spark packs and gifts, memberships, the ebook, reorders and the guide's
 * one-tap top-ups. Mounted once in the root layout; opened by `beginPayment`.
 *
 * Stripe's scripts load only when it opens, so pages that never pay never
 * download them.
 */
import { BookOpen, Gift, Lock, Sparkles, Star } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonLink } from "../../components/Button";
import { Modal } from "../../components/Modal";
import { useCheckoutT } from "../../i18n/checkoutT";
import { useLegalT } from "../../i18n/legalT";
import { LazyPaymentPanel as PaymentPanel } from "./LazyPaymentPanel";
import { usePaymentSheet, type PaymentRecapKind } from "./beginPayment";
import { BindingOrderNote, DigitalWaiverGivenNote } from "../ConsumerLawNotices";

const ICONS: Record<PaymentRecapKind, ReactNode> = {
  order: <BookOpen aria-hidden className="size-5" />,
  ebook: <BookOpen aria-hidden className="size-5" />,
  sparks: <Sparkles aria-hidden className="size-5" />,
  gift: <Gift aria-hidden className="size-5" />,
  subscription: <Star aria-hidden className="size-5" />,
};

export function PaymentSheet() {
  const open = usePaymentSheet((s) => s.open);
  const close = usePaymentSheet((s) => s.close);
  const { t } = useLegalT();
  const tp = useCheckoutT("payment");
  return (
    <Modal
      open={Boolean(open)}
      onClose={close}
      size="max-w-xl"
      icon={open ? ICONS[open.recap.kind] : <Lock aria-hidden className="size-5" />}
      title={open?.recap.title ?? tp("title")}
      subtitle={
        open ? (
          <span className="flex flex-wrap items-center gap-x-2">
            {open.recap.detail ? <span>{open.recap.detail}</span> : null}
            <span className="inline-flex items-center gap-1 text-ink-600">
              <Lock aria-hidden className="size-3.5" />
              {tp("secure")}
            </span>
          </span>
        ) : null
      }
    >
      {open?.payment ? (
        <PaymentPanel
          payment={open.payment}
          legalNote={open.recap.legal === "digitalWaiverGiven" ? <DigitalWaiverGivenNote /> : undefined}
          onBack={close}
          backLabel={tp("cancel")}
        />
      ) : open?.hostedUrl ? (
        <HostedStep url={open.hostedUrl} waiverGiven={open.recap.legal === "digitalWaiverGiven"} label={t(open.recap.kind === "subscription" ? "checkout.legal.subscribeNow" : "checkout.legal.buyNow")} />
      ) : null}
    </Modal>
  );
}

/** Payment continues on Stripe's page: the binding button is ours, and leads there. */
function HostedStep({ url, label, waiverGiven }: { url: string; label: string; waiverGiven: boolean }) {
  const tp = useCheckoutT("payment");
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-600">{tp("hosted")}</p>
      {waiverGiven ? <DigitalWaiverGivenNote /> : null}
      <ButtonLink href={url} size="lg" className="w-full">
        <Lock aria-hidden className="size-4.5" />
        {label}
      </ButtonLink>
      <BindingOrderNote button={label} />
    </div>
  );
}
