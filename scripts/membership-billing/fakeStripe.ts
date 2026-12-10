/**
 * Stand-ins for the backend modules that reach Stripe, Firestore or the
 * environment, so the membership-billing invariants run the SHIPPED invoice
 * and plan-sync code offline. Each test sets `fake` to the Stripe state it needs.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface FakeStripeState {
  invoices: Record<string, any>;
  lineItems: Record<string, any[]>;
  taxRates: Record<string, { percentage: number; effective_percentage?: number | null }>;
  paymentIntents: Record<string, any>;
  prices: Record<string, any>;
  /** Fail `prices.create` for these currencies (lower-case). */
  failCreateFor: string[];
  log: string[];
  nextId: number;
}

export const fake: FakeStripeState = {
  invoices: {},
  lineItems: {},
  taxRates: {},
  paymentIntents: {},
  prices: {},
  failCreateFor: [],
  log: [],
  nextId: 1,
};

export function resetFake(): void {
  Object.assign(fake, {
    invoices: {},
    lineItems: {},
    taxRates: {},
    paymentIntents: {},
    prices: {},
    failCreateFor: [],
    log: [],
    nextId: 1,
  });
}

function notFound(id: string): Error {
  return Object.assign(new Error(`No such object: ${id}`), { code: "resource_missing" });
}

async function* iterate<T>(items: T[]): AsyncGenerator<T> {
  for (const item of items) yield item;
}

const stripe: any = {
  invoices: {
    retrieve: async (id: string) => {
      if (!fake.invoices[id]) throw notFound(id);
      return fake.invoices[id];
    },
    listLineItems: (id: string) => iterate(fake.lineItems[id] ?? []),
  },
  taxRates: {
    retrieve: async (id: string) => {
      if (!fake.taxRates[id]) throw notFound(id);
      return fake.taxRates[id];
    },
  },
  paymentIntents: {
    retrieve: async (id: string) => {
      if (!fake.paymentIntents[id]) throw notFound(id);
      return fake.paymentIntents[id];
    },
  },
  products: {
    create: async (p: any) => ({ id: `prod_${fake.nextId++}`, ...p }),
    update: async (id: string) => ({ id }),
  },
  prices: {
    retrieve: async (id: string) => {
      if (!fake.prices[id]) throw notFound(id);
      return fake.prices[id];
    },
    create: async (p: any) => {
      if (fake.failCreateFor.includes(p.currency)) throw new Error(`Stripe refused ${p.currency}`);
      const id = `price_new_${fake.nextId++}`;
      fake.prices[id] = { id, active: true, ...p };
      fake.log.push(`create ${id} ${p.currency} ${p.recurring.interval} ${p.unit_amount} ${p.tax_behavior}`);
      return fake.prices[id];
    },
    update: async (id: string, p: any) => {
      if (!fake.prices[id]) throw notFound(id);
      Object.assign(fake.prices[id], p);
      fake.log.push(`update ${id} active=${p.active}`);
      return fake.prices[id];
    },
    list: (q: { product: string }) => iterate(Object.values(fake.prices).filter((p: any) => p.product === q.product)),
  },
};

// ---- stripeClient ----
export const getStripe = () => stripe;
export const getStripeFor = () => stripe;
export const stripeConfigured = () => true;
export const stripeConfiguredFor = () => true;

// ---- storage / config ----
export const ensureAdmin = () => undefined;
export const blobBucket = () => {
  throw new Error("no storage in the invariants");
};
export const serverConfig = () => ({ stripe: { env: "sandbox" } });

// ---- appConfig ----
export const pricingState: { settings: any } = { settings: null };
export const getPricingSettings = async () => pricingState.settings;
export const getBrandingConfig = async () => ({ brandName: "Test" });
