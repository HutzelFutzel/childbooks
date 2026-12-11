"use client";

/**
 * Translator for the checkout's interface copy (`checkout.*` in
 * `messages/{en,de}.json`), usable without a `NextIntlClientProvider`.
 *
 * Same language rule as {@link useLegalT}: the browser's language when that
 * locale is PUBLISHED, English otherwise, and English for any key a draft
 * catalogue lacks. So German copy shows up the day `de` is published, and an
 * unreviewed translation never does before that.
 *
 *   const t = useCheckoutT("order");
 *   t("title");                       // checkout.order.title
 *   t("addPages", { count: 2 });
 *   t.rich("alreadyOwn", { name: (c) => <strong>{c}</strong> });
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import en from "../../../messages/en.json";
import { legalUiLocale, translatorFor } from "./legalT";

export type CheckoutNamespace = keyof (typeof en)["checkout"];

function namespaced<NS extends CheckoutNamespace>(locale: string, ns: NS) {
  const t = translatorFor(locale);
  const prefix = `checkout.${ns}` as const;
  const fn = ((key: string, values?: Record<string, unknown>) =>
    (t as unknown as (k: string, v?: unknown) => string)(`${prefix}.${key}`, values)) as unknown as CheckoutT<NS>;
  const loose = t as unknown as { rich: (k: string, v?: unknown) => ReactNode };
  fn.rich = (key, values) => loose.rich(`${prefix}.${key}`, values);
  fn.has = (key) => t.has(`${prefix}.${key}` as never);
  fn.locale = locale;
  return fn;
}

/** Dotted paths to the string leaves under a namespace ("title", "axis.paper.label"). */
type Leaves<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Leaves<T[K]>}`;
}[keyof T & string];

export type CheckoutKey<NS extends CheckoutNamespace> = Leaves<(typeof en)["checkout"][NS]>;

type Values = Record<string, string | number | Date | null | undefined>;
type RichValues = Record<
  string,
  string | number | Date | null | undefined | ((chunks: ReactNode) => ReactNode)
>;

export interface CheckoutT<NS extends CheckoutNamespace> {
  (key: CheckoutKey<NS>, values?: Values): string;
  rich(key: CheckoutKey<NS>, values?: RichValues): ReactNode;
  has(key: string): boolean;
  locale: string;
}

/** A translator for `checkout.<ns>`. English on the server and first render. */
export function useCheckoutT<NS extends CheckoutNamespace>(ns: NS): CheckoutT<NS> {
  // Reading `navigator` during render would mismatch on hydration.
  const [locale, setLocale] = useState("en");
  useEffect(() => setLocale(legalUiLocale()), []);
  return useMemo(() => namespaced(locale, ns), [locale, ns]);
}

/**
 * The same translator outside a component (an event handler, a status
 * formatter called from client code). Not for module scope or a server render:
 * it reads the browser's language at call time.
 */
export function checkoutT<NS extends CheckoutNamespace>(ns: NS): CheckoutT<NS> {
  return namespaced(legalUiLocale(), ns);
}
