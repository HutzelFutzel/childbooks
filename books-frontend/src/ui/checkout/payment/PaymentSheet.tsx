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
import { Modal } from "../../components/Modal";
import { LazyPaymentPanel as PaymentPanel } from "./LazyPaymentPanel";
import { usePaymentSheet, type PaymentRecapKind } from "./beginPayment";
import { DigitalWaiverGivenNote } from "../ConsumerLawNotices";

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
  return (
    <Modal
      open={Boolean(open)}
      onClose={close}
      size="max-w-xl"
      icon={open ? ICONS[open.recap.kind] : <Lock aria-hidden className="size-5" />}
      title={open?.recap.title ?? "Payment"}
      subtitle={
        open ? (
          <span className="flex flex-wrap items-center gap-x-2">
            {open.recap.detail ? <span>{open.recap.detail}</span> : null}
            <span className="inline-flex items-center gap-1 text-ink-600">
              <Lock aria-hidden className="size-3.5" />
              Secure payment
            </span>
          </span>
        ) : null
      }
    >
      {open ? <PaymentPanel
          payment={open.payment}
          legalNote={open.recap.legal === "digitalWaiverGiven" ? <DigitalWaiverGivenNote /> : undefined}
          onBack={close}
          backLabel="Cancel"
        /> : null}
    </Modal>
  );
}
