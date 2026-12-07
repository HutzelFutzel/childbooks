/**
 * The affiliate FAQ as plain, always-open markup — same rationale as
 * `ui/pricing/PricingFaq`: the answers are the page's indexable content, and
 * content hidden behind a click is content a crawler (and a skimming reader)
 * has to work harder for. Pairs with the FAQPage JSON-LD in `AffiliateJsonLd`.
 *
 * Styled as a pinboard of index cards; `data-reveal-item` lets the page's
 * `MotionScope` stagger them in.
 */
import type { AffiliateFaqItem } from "./faq";

const TILTS = ["sm:-rotate-[0.6deg]", "sm:rotate-[0.5deg]", "sm:rotate-[0.3deg]", "sm:-rotate-[0.4deg]"];
const TAPES = ["bg-brand-200/70", "bg-accent-200/80", "bg-ink-200/70", "bg-success-100"];

export function AffiliateFaq({ items }: { items: AffiliateFaqItem[] }) {
  if (items.length === 0) return null;
  return (
    <dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item, i) => (
        <div
          key={item.question}
          data-reveal-item
          className={`relative rounded-2xl border border-ink-900/[0.07] bg-white px-6 pb-6 pt-7 shadow-soft transition-transform duration-300 hover:-translate-y-1 hover:rotate-0 ${TILTS[i % TILTS.length]}`}
        >
          <span aria-hidden className={`absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 -rotate-2 rounded-sm ${TAPES[i % TAPES.length]}`} />
          <dt className="flex gap-3 font-editorial text-lg font-semibold leading-snug text-ink-900">
            <span aria-hidden className="tabular-nums text-brand-500">{String(i + 1).padStart(2, "0")}</span>
            <span>{item.question}</span>
          </dt>
          <dd className="mt-2.5 pl-9 text-[14.5px] leading-relaxed text-ink-600">{item.answer}</dd>
        </div>
      ))}
    </dl>
  );
}
