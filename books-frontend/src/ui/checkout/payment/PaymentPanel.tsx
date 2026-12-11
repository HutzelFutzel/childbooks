"use client";

/**
 * The in-app payment step: Stripe's own payment fields inside our page.
 *
 * Everything that touches card data is Stripe's (the wallet buttons, the
 * payment form, the billing address and VAT id fields are Stripe Elements in
 * their own frames). This component only arranges them, words the button and
 * reports errors. It is mounted for a Checkout Session the server already
 * created, priced and checked against the quote, so it never decides an amount:
 * the total on the button is read from that session.
 *
 * After a successful payment Stripe sends the buyer to the session's return
 * URL, the same success URL the hosted page used, so the existing confirmation
 * opens exactly as before. A wallet, 3-D Secure or a bank redirect also come
 * back there.
 *
 * Used inline (the order checkout's third section) and inside `PaymentSheet`
 * (every other purchase). Shared on purpose: a new kind of purchase gets a
 * recap, never a fork of this (see `.claude/skills/product-changes`).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import {
  BillingAddressElement,
  CheckoutElementsProvider,
  ExpressCheckoutElement,
  PaymentElement,
  TaxIdElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import type {
  StripeCheckoutContact,
  StripeCheckoutExpressCheckoutElementOptions,
  StripeExpressCheckoutElementConfirmEvent,
} from "@stripe/stripe-js";
import { inPlaceOrder, trackPaymentStep, type InAppPayment } from "../../../platform/payments";
import { useCheckoutUiStore } from "../../../state/checkoutUiStore";
import { Button } from "../../components/Button";
import { useLegalT } from "../../i18n/legalT";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { BRAND_APPEARANCE, brandFonts, stripeFor } from "./stripeElements";
import { setPaymentInProgress, usePaymentInProgress } from "./beginPayment";
import { clearCheckoutDraft } from "../checkoutDraft";
import { BindingOrderNote } from "../ConsumerLawNotices";

export interface PaymentPanelProps {
  payment: InAppPayment;
  /**
   * The delivery address, for a printed book: offered as the billing address
   * too ("same as delivery"), so nobody types it twice.
   */
  deliveryAddress?: StripeCheckoutContact | null;
  /** Shown right above the pay button (personalised-goods note, terms). */
  legalNote?: ReactNode;
  /** Leave the payment step (back to the form). */
  onBack?: () => void;
  backLabel?: string;
  className?: string;
}

/** Every key is required by the type; undefined keeps Stripe's default. */
const EXPRESS_OPTIONS: StripeCheckoutExpressCheckoutElementOptions = {
  buttonHeight: 48,
  buttonTheme: { applePay: "black", googlePay: "black" },
  buttonType: undefined,
  layout: { maxRows: 1 },
  paymentMethodOrder: undefined,
  paymentMethods: undefined,
};

export function PaymentPanel(props: PaymentPanelProps) {
  const { locale } = useLegalT();
  const stripe = useMemo(() => stripeFor(props.payment.publishableKey, locale), [props.payment.publishableKey, locale]);
  const options = useMemo(
    () => ({
      clientSecret: props.payment.clientSecret,
      elementsOptions: { appearance: BRAND_APPEARANCE, fonts: brandFonts(), loader: "always" as const },
    }),
    [props.payment.clientSecret],
  );
  return (
    // A new session (the buyer went back and changed something) is a new form.
    <CheckoutElementsProvider key={props.payment.clientSecret} stripe={stripe} options={options}>
      <PaymentForm {...props} />
    </CheckoutElementsProvider>
  );
}

function PaymentForm({ payment, deliveryAddress, legalNote, onBack, backLabel = "Back", className }: PaymentPanelProps) {
  const state = useCheckoutElements();
  const { t } = useLegalT();
  const root = useRef<HTMLDivElement>(null);
  const [walletsShown, setWalletsShown] = useState(false);
  const [sameAsDelivery, setSameAsDelivery] = useState(Boolean(deliveryAddress));
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The method last picked, sent with "pay" (wallets pick theirs in the confirm event).
  const method = useRef<string | null>(null);

  // The step's moments, for the admin's payment-step analysis (see trackPaymentStep).
  useEffect(() => {
    trackPaymentStep(payment, "opened");
  }, [payment]);
  const loadFailed = state.type === "error";
  useEffect(() => {
    if (loadFailed) trackPaymentStep(payment, "loadFailed");
  }, [loadFailed, payment]);
  // While Stripe confirms, nothing may close this step or cancel its session.
  useEffect(() => {
    setPaymentInProgress(paying ? payment.clientSecret : null);
  }, [paying, payment.clientSecret]);
  useEffect(() => () => setPaymentInProgress(null), []);
  const pickMethod = (type: string | undefined) => {
    if (!type || type === method.current) return;
    method.current = type;
    trackPaymentStep(payment, "method", { method: type });
  };

  // One quiet entrance: the parts rise in order. Animates wrappers only (never
  // Stripe's frames or the button itself), and not at all for reduced motion.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-pay-reveal]", { y: 12, opacity: 0, duration: 0.5, ease: "power3.out", stagger: 0.07 });
    },
    { scope: root },
  );
  useGSAP(
    () => {
      if (!error || prefersReducedMotion()) return;
      gsap.fromTo("[data-pay-error]", { x: -6 }, { x: 0, duration: 0.45, ease: "elastic.out(1, 0.4)" });
    },
    { scope: root, dependencies: [error] },
  );

  const checkout = state.type === "success" ? state.checkout : null;
  const total = checkout?.total.total.amount ?? null;
  const button = payment.subscription
    ? total
      ? t("checkout.legal.subscribeNowPrice", { price: total })
      : t("checkout.legal.subscribeNow")
    : total
      ? t("checkout.legal.buyNowPrice", { price: total })
      : t("checkout.legal.buyNow");
  const billingFromDelivery = Boolean(deliveryAddress) && sameAsDelivery;
  const showBillingFields = payment.billingAddressRequired && !billingFromDelivery;

  async function confirm(expressEvent?: StripeExpressCheckoutElementConfirmEvent) {
    if (!checkout || paying) {
      // A wallet sheet waits for an answer; don't leave it spinning.
      expressEvent?.paymentFailed({ reason: "fail" });
      return;
    }
    setError(null);
    // Synchronously, not via the effect: the wallet sheet can close the step in the same tick.
    setPaymentInProgress(payment.clientSecret);
    setPaying(true);
    trackPaymentStep(payment, "pay", { method: expressEvent?.expressPaymentType ?? method.current });
    // A print order confirms in place when the method needs no redirect (a card,
    // a wallet): the confirmation opens over the book instead of reloading it.
    const inPlace = inPlaceOrder(payment);
    try {
      const result = await checkout.confirm({
        redirect: inPlace ? "if_required" : "always",
        ...(expressEvent ? { expressCheckoutConfirmEvent: expressEvent } : {}),
        ...(!expressEvent && billingFromDelivery && deliveryAddress ? { billingAddress: deliveryAddress } : {}),
      });
      // Success leaves the page for the return URL, unless it was confirmed in place.
      if (result.type === "success" && inPlace) {
        confirmInPlace(inPlace);
        return;
      }
      if (result.type === "error") {
        const e = result.error;
        trackPaymentStep(
          payment,
          e.code === "paymentFailed" ? "declined" : "formError",
          e.code === "paymentFailed" ? { declineCode: e.paymentFailed.declineCode } : { code: e.code },
        );
        setError(result.error.message || "The payment didn't go through. Nothing was charged.");
        setPaying(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The payment didn't go through. Nothing was charged.");
      setPaying(false);
    }
  }

  if (state.type === "error") {
    return (
      <div className={cn("rounded-2xl bg-danger-50 p-4 text-sm text-danger-800", className)} role="alert">
        <p className="font-medium">The payment form couldn't load.</p>
        <p className="mt-1">{state.error.message} Nothing has been charged. Please try again in a moment.</p>
        {onBack ? (
          <Button variant="secondary" size="sm" className="mt-3" onClick={onBack}>
            {backLabel}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={root} className={cn("space-y-5", className)} aria-busy={state.type === "loading" || undefined}>
      <div data-pay-reveal>
        <ExpressCheckoutElement
          options={EXPRESS_OPTIONS}
          onReady={(event) =>
            setWalletsShown(Object.values(event.availablePaymentMethods ?? {}).some(Boolean))
          }
          onConfirm={(event) => void confirm(event)}
        />
        {walletsShown ? (
          <div className="mt-5 flex items-center gap-3 text-xs text-ink-500" aria-hidden>
            <span className="h-px flex-1 bg-paper-400" />
            or pay another way
            <span className="h-px flex-1 bg-paper-400" />
          </div>
        ) : null}
      </div>

      <div data-pay-reveal>
        <PaymentElement
          onReady={() => trackPaymentStep(payment, "ready")}
          onChange={(event) => pickMethod(event.value?.type)}
          options={{
            layout: { type: "accordion", defaultCollapsed: false, radios: "always", spacedAccordionItems: true },
          }}
        />
      </div>

      {payment.billingAddressRequired || deliveryAddress ? (
        <div data-pay-reveal className="space-y-3">
          {deliveryAddress ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink-700">
              <input
                type="checkbox"
                className="size-4.5 accent-brand-600"
                checked={sameAsDelivery}
                onChange={(e) => setSameAsDelivery(e.target.checked)}
              />
              Billing address is the same as delivery
            </label>
          ) : null}
          {showBillingFields ? <BillingAddressElement /> : null}
        </div>
      ) : null}

      {payment.taxIdCollection ? (
        <div data-pay-reveal>
          <TaxIdElement options={{ visibility: "auto" }} />
        </div>
      ) : null}

      {error ? (
        <p
          data-pay-error
          role="alert"
          className="rounded-2xl bg-danger-50 px-4 py-3 text-sm text-danger-800 ring-1 ring-inset ring-danger-200"
        >
          {error}
        </p>
      ) : null}

      <div data-pay-reveal className="space-y-3 border-t-2 border-dashed border-paper-400 pt-5">
        {legalNote ? <div className="text-xs leading-relaxed text-ink-600">{legalNote}</div> : null}
        <BindingOrderNote button={button} inApp className="text-xs leading-relaxed text-ink-600" />
        <Button
          size="lg"
          className="w-full"
          loading={paying}
          disabled={!checkout}
          leftIcon={<Lock aria-hidden className="size-4.5" />}
          onClick={() => void confirm()}
        >
          {button}
        </Button>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-ink-600">
          <span>Encrypted and processed by Stripe. Card details never reach our servers.</span>
          {onBack ? (
            <Button variant="ghost" size="xs" onClick={onBack} disabled={paying}>
              {backLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** What the return URL would have done, without leaving the page. */
function confirmInPlace(order: { paymentId: string; projectId: string | null }): void {
  const url = new URL(window.location.href);
  url.searchParams.set("checkout", "success");
  url.searchParams.set("payment", order.paymentId);
  if (order.projectId) url.searchParams.set("project", order.projectId);
  // Kept in the address, so a refresh still finds the confirmation.
  window.history.replaceState(window.history.state, "", url.toString());
  // Paid: closing what is left of the pay step must not end this session (the
  // secret stays marked), but nothing is mid-payment any more.
  usePaymentInProgress.setState({ paying: false });
  if (order.projectId) clearCheckoutDraft(order.projectId);
  useCheckoutUiStore.getState().openConfirmation({ kind: "order", ...order });
}
