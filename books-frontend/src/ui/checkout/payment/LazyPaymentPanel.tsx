"use client";

/**
 * `PaymentPanel`, loaded on first use: Stripe.js and the Elements bindings are
 * only downloaded by a buyer who reaches the pay step.
 */
import dynamic from "next/dynamic";
import { Skeleton } from "../../components/Skeleton";

export const LazyPaymentPanel = dynamic(() => import("./PaymentPanel").then((m) => m.PaymentPanel), {
  ssr: false,
  loading: () => (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-12 w-full" rounded="full" />
      <Skeleton className="h-40 w-full" rounded="2xl" />
      <Skeleton className="h-13 w-full" rounded="full" />
    </div>
  ),
});
