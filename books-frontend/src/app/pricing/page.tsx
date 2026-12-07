import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getBrandingConfig } from "../../server/branding";
import { getLegalConfig } from "../../server/legal";
import { getSeoConfig } from "../../server/seo";
import { marketingPageMetadata } from "../../server/pageSeo";
import { resolveSeoPage } from "../../core/config/seo";
import { getPublicPlans } from "../../server/plans";
import { getPricingSettings, getPublicProducts } from "../../server/products";
import { offerablePublicProducts } from "../../core/config/products";
import { Nav } from "../../ui/marketing/Nav";
import { Footer } from "../../ui/marketing/Footer";
import { BreadcrumbJsonLd } from "../../ui/marketing/BreadcrumbJsonLd";
import { BotanicalSprig, StorybookSparkle } from "../../ui/marketing/BotanicalSprigs";
import { FaqAccordion } from "../../ui/marketing/FaqAccordion";
import { SectionEyebrow } from "../../ui/marketing/SectionEyebrow";
import { PriceTable } from "../../ui/pricing/PriceTable";
import { PricingJsonLd } from "../../ui/pricing/PricingJsonLd";
import { pricingFaq } from "../../ui/pricing/faq";
import { formatMoney, requestedCurrency, requestedPlanId } from "../../ui/pricing/format";
import { MembershipChapter } from "../../ui/pricing/story/MembershipChapter";
import { PricingMotion } from "../../ui/pricing/story/PricingMotion";
import { PrintSentence } from "../../ui/pricing/story/PrintSentence";
import { pricingSummary } from "../../ui/pricing/story/summary";
import "../../ui/pricing/story/pricing-story.css";

/**
 * `/pricing` — told as a short book in three chapters:
 *
 *   I.   Making your book costs nothing.
 *   II.  Hold it in your hands — the print calculator, written as a sentence.
 *   III. Keep the sparks coming — memberships.
 *
 * then the questions. The page answers "what does it cost?" in its first
 * paragraph, in plain words and real numbers, before any interaction: that's
 * what search snippets and answer engines quote. Every figure on the page comes
 * from the public catalog and plans, so prose, calculator, table, FAQ and
 * structured data can't disagree. All copy is server HTML; GSAP only animates
 * it in.
 *
 * Server-rendered per request for the latest catalog and plan changes without redeploy.
 */
export const dynamic = "force-dynamic";

const PATH = "/pricing" as const;

export async function generateMetadata(): Promise<Metadata> {
  const [seo, branding] = await Promise.all([getSeoConfig(), getBrandingConfig()]);
  return marketingPageMetadata(seo, PATH, branding);
}

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ currency?: string; plan?: string; interval?: string }>;
}) {
  const [{ currency: askedCurrency, plan: askedPlan }, branding, legal, seo, catalog, settings, plans] =
    await Promise.all([
      searchParams,
      getBrandingConfig(),
      getLegalConfig(),
      getSeoConfig(),
      getPublicProducts(),
      getPricingSettings(),
      getPublicPlans(),
    ]);

  const logoUrl = branding.logo?.imageUrl ?? null;
  const products = offerablePublicProducts(catalog.products);
  const currency = requestedCurrency(settings, askedCurrency);
  const planId = requestedPlanId(plans.plans, askedPlan);
  const faq = pricingFaq(products, settings, currency, {
    plans: plans.plans,
    page: "pricing",
    templates: seo.pricingFaq,
  });
  const summary = pricingSummary(products, settings, plans.plans, currency);
  const { title, description } = resolveSeoPage(seo, PATH);
  const updated = catalog.projectedAt > 0 ? new Date(catalog.projectedAt) : null;

  const cheapest = summary.print[0] ?? null;
  const hardcover = summary.print.find((p) => p.label === "hardcover") ?? null;
  const membershipFrom = summary.membership
    ? formatMoney(summary.membership.amount, summary.membership.currency)
    : null;

  // The answer, first, in one paragraph. Written from live numbers so it is
  // always true; this is the sentence a search snippet or an assistant quotes.
  const answer = [
    "Creating and previewing your personalised picture book is free — no account or card needed.",
    cheapest
      ? `A printed ${cheapest.label} starts at ${formatMoney(cheapest.price, currency)}${
          hardcover && hardcover !== cheapest ? `, a hardcover at ${formatMoney(hardcover.price, currency)}` : ""
        }, plus delivery.`
      : null,
    membershipFrom ? `Memberships for regular storytellers start at ${membershipFrom} a month, and are optional.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const contents = [
    { numeral: "I", label: "Making your book", value: "Free", href: "#free" },
    cheapest
      ? { numeral: "II", label: "A printed copy", value: `from ${formatMoney(cheapest.price, currency)}`, href: "#print-calculator" }
      : null,
    membershipFrom
      ? { numeral: "III", label: "Memberships", value: `from ${membershipFrom} / month`, href: "#memberships" }
      : null,
    faq.length > 0 ? { numeral: "?", label: "Questions, answered", value: `${faq.length} answers`, href: "#faq" } : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${seo.siteUrl}/` },
          { name: title, url: `${seo.siteUrl}${PATH}` },
        ]}
      />
      <PricingJsonLd
        name={`${branding.brandName} pricing & memberships`}
        description={description}
        url={`${seo.siteUrl}${PATH}`}
        faq={faq}
        dateModified={updated?.toISOString()}
        summary={answer}
      />
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />

      <PricingMotion className="overflow-x-clip bg-canvas">
        <main>
          {/* ---- Hero: the answer, then a contents page ---------------------- */}
          <header className="relative mx-auto max-w-6xl px-6 pb-16 pt-32 sm:pt-40 lg:pb-24">
            <BotanicalSprig className="pointer-events-none absolute right-4 top-28 hidden h-40 text-brand-300/60 lg:block" />
            <BotanicalSprig flip className="pointer-events-none absolute right-24 top-40 hidden h-28 text-accent-300/60 lg:block" />
            <StorybookSparkle className="pointer-events-none absolute left-[46%] top-28 hidden size-6 text-accent-400 lg:block" />

            <div className="grid gap-14 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-7">
                <div data-hero-fade>
                  <SectionEyebrow>Pricing</SectionEyebrow>
                </div>
                <h1 className="text-editorial-h1 mt-8 font-semibold text-ink-900">
                  <SplitWords text="What a bedtime story" />
                  <br />
                  <SplitWords text="really costs." className="italic text-brand-600" />
                </h1>
                <p data-hero-fade className="text-editorial-body mt-7 max-w-xl text-ink-700">
                  {answer}
                </p>
                <div data-hero-fade className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <Link
                    href="/studio"
                    className="group inline-flex items-center gap-2 rounded-full bg-brand-600 px-6 py-3.5 text-[15px] font-semibold text-white shadow-soft transition hover:bg-brand-700"
                  >
                    Start your story — free
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                  <a href="#print-calculator" className="text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                    Price a printed book
                  </a>
                </div>
              </div>

              {/* Contents page: each chapter with its price where the page number would be */}
              <nav aria-label="On this page" className="lg:col-span-5 lg:pt-16">
                <p data-hero-fade className="font-hand text-2xl text-brand-600">
                  Contents
                </p>
                <ol className="mt-3">
                  {contents.map((c) => (
                    <li key={c.href} data-hero-fade>
                      <a
                        href={c.href}
                        className="group flex items-baseline gap-3 border-b border-paper-400 py-4 transition-colors hover:border-brand-300"
                      >
                        <span className="font-editorial w-7 shrink-0 text-lg italic text-brand-600">{c.numeral}</span>
                        <span className="font-editorial shrink-0 text-lg text-ink-900 group-hover:text-brand-700 sm:text-xl">
                          {c.label}
                        </span>
                        <span
                          aria-hidden
                          data-leader
                          className="mx-1 h-px flex-1 origin-left translate-y-[-0.3em] border-b-2 border-dotted border-ink-200"
                        />
                        <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink-700">{c.value}</span>
                      </a>
                    </li>
                  ))}
                </ol>
                {updated && (
                  <p data-hero-fade className="mt-4 text-xs text-ink-400">
                    Prices last updated{" "}
                    <time dateTime={updated.toISOString()}>
                      {updated.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
                    </time>
                    .
                  </p>
                )}
              </nav>
            </div>
          </header>

          {/* ---- Chapter I: free ---------------------------------------------- */}
          <section id="free" aria-labelledby="free-title" className="py-editorial-section scroll-mt-20">
            <div className="mx-auto max-w-6xl px-6">
              <ChapterHead numeral="I" eyebrow="Chapter one" id="free-title" title="Making your book costs nothing." />
              <div className="mt-10 grid gap-10 lg:grid-cols-12">
                <p data-reveal className="text-editorial-body text-ink-700 lg:col-span-5">
                  Write the story, pick an art style and watch every page come to life — then read the
                  whole book online, as many times as you like. You only pay if you decide to hold it in
                  your hands.
                </p>
                <dl className="grid gap-8 sm:grid-cols-3 lg:col-span-7">
                  {[
                    ["No account needed", "Start straight away. Sign up only when you want to save or order."],
                    ["The complete book", "Every page written and illustrated, previewed in full before you spend a thing."],
                    ["Every word is yours", "Edit sentences, re-imagine illustrations and add siblings or pets."],
                  ].map(([term, detail]) => (
                    <div key={term} data-reveal className="border-t border-paper-400 pt-5">
                      <dt className="font-editorial text-lg font-semibold text-ink-900">{term}</dt>
                      <dd className="mt-2 text-[15px] leading-relaxed text-ink-600">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </section>

          {/* ---- Chapter II: print -------------------------------------------- */}
          <section id="print-calculator" aria-labelledby="print-title" className="py-editorial-section scroll-mt-20 bg-blush-band">
            <div className="mx-auto max-w-6xl px-6">
              <ChapterHead numeral="II" eyebrow="Chapter two" id="print-title" title="Hold it in your hands." />
              <p data-reveal className="text-editorial-body mt-6 max-w-2xl text-ink-700">
                Printed on heavyweight archival paper, bound to last and shipped to your door. Order one copy
                or one for every grandparent — no membership needed. Finish the sentence and see the real price.
              </p>

              <div className="mt-12">
                <PrintSentence
                  products={products}
                  settings={settings}
                  plans={plans.plans}
                  currency={currency}
                  planId={planId}
                />
              </div>

              {/* At a glance: the facts in a list answer engines can lift as-is */}
              {summary.print.length > 0 && (
                <div className="mt-16 grid gap-10 lg:grid-cols-12">
                  <h3 data-reveal className="text-editorial-h3 font-semibold text-ink-900 lg:col-span-4">
                    Print prices at a glance
                  </h3>
                  <dl className="grid gap-x-10 sm:grid-cols-2 lg:col-span-8">
                    {summary.print.map((p) => (
                      <GlanceRow
                        key={p.label}
                        term={`${capitalize(p.label)} (${p.trim})`}
                        value={`from ${formatMoney(p.price, currency)}`}
                        note={`${p.minPages}–${p.maxPages} pages, per copy`}
                      />
                    ))}
                    <GlanceRow
                      term="Pricing by length"
                      value="in page brackets"
                      note="Pages within a bracket cost the same"
                    />
                    <GlanceRow
                      term="Delivery"
                      value="charged separately"
                      note={summary.markets > 0 ? `${summary.markets} countries, quoted at checkout` : "Quoted at checkout"}
                    />
                    <GlanceRow
                      term="Tax"
                      value={summary.taxInclusive ? "VAT included" : "added at checkout"}
                      note="Where it applies"
                    />
                  </dl>
                </div>
              )}

              {products.length > 0 && (
                <details data-reveal className="group mt-14 border-y border-paper-500">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5">
                    <span className="font-editorial text-lg font-semibold text-ink-900">
                      Every format, every page bracket
                    </span>
                    <span
                      aria-hidden
                      className="flex size-8 items-center justify-center rounded-full border border-ink-200 text-ink-600 transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <div className="pb-8">
                    <p className="mb-5 max-w-2xl text-[15px] leading-relaxed text-ink-600">
                      Prices for one copy in {currency}. Printing is charged in page brackets, so adding pages
                      within a bracket does not change the price.
                    </p>
                    <PriceTable products={products} settings={settings} currency={currency} />
                  </div>
                </details>
              )}
            </div>
          </section>

          {/* ---- Chapter III: memberships ------------------------------------- */}
          <section id="memberships" aria-labelledby="memberships-title" className="py-editorial-section scroll-mt-20">
            <div className="mx-auto max-w-6xl px-6">
              <ChapterHead
                numeral="III"
                eyebrow="Chapter three"
                id="memberships-title"
                title="Keep the sparks coming."
              />
              <p data-reveal className="text-editorial-body mt-6 max-w-2xl text-ink-700">
                For families who make a new story every week. A membership brings a monthly allowance of
                Sparks — the credits that write and illustrate — and a discount on every printed book.
                Entirely optional.
              </p>
              <div className="mt-12">
                <MembershipChapter plans={plans.plans} currency={currency} />
              </div>
            </div>
          </section>

          {/* ---- Questions ------------------------------------------------------ */}
          {faq.length > 0 && (
            <section id="faq" aria-labelledby="pricing-faq" className="py-editorial-section scroll-mt-20 bg-blush-band">
              <div className="mx-auto max-w-6xl px-6">
                <SectionEyebrow>Questions</SectionEyebrow>
                <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-14">
                  <div className="lg:col-span-4">
                    <div className="lg:sticky lg:top-28">
                      <h2 id="pricing-faq" data-reveal className="text-editorial-h2 font-bold text-ink-900">
                        Pricing, plainly answered.
                      </h2>
                      <p data-reveal className="text-editorial-body mt-5 max-w-sm text-ink-700">
                        Everything about what you pay, when, and for what. Something else on your mind?
                      </p>
                      <Link
                        data-reveal
                        href="/contact"
                        className="mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                      >
                        Ask us anything →
                      </Link>
                    </div>
                  </div>
                  <FaqAccordion
                    idPrefix="pricing-faq"
                    items={faq.map((f) => ({ q: f.question, a: f.answer }))}
                    className="lg:col-span-8"
                  />
                </div>
              </div>
            </section>
          )}
        </main>
      </PricingMotion>

      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}

/** A chapter opener: roman numeral, small label with a drawn rule, serif title. */
function ChapterHead({
  numeral,
  eyebrow,
  id,
  title,
}: {
  numeral: string;
  eyebrow: string;
  id: string;
  title: string;
}) {
  return (
    <div className="flex items-start gap-5 sm:gap-8">
      <span
        aria-hidden
        data-numeral
        className="font-editorial -mt-2 shrink-0 text-[clamp(3.5rem,6vw,5.5rem)] font-semibold italic leading-none text-brand-500/80"
      >
        {numeral}.
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <SectionEyebrow>{eyebrow}</SectionEyebrow>
        <h2 id={id} data-reveal className="text-editorial-h2 mt-4 font-bold text-ink-900">
          {title}
        </h2>
      </div>
    </div>
  );
}

function GlanceRow({ term, value, note }: { term: string; value: string; note: string }) {
  return (
    <div data-reveal className="flex items-baseline justify-between gap-4 border-b border-paper-500 py-4">
      <dt>
        <span className="block text-[15px] font-semibold text-ink-900">{term}</span>
        <span className="block text-sm text-ink-500">{note}</span>
      </dt>
      <dd className="font-editorial shrink-0 text-lg text-brand-700">{value}</dd>
    </div>
  );
}

/** Words wrapped for a line-mask reveal; the text stays plain, readable HTML. */
function SplitWords({ text, className }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <span className={className}>
      {words.map((word, i) => (
        <Fragment key={i}>
          {i > 0 ? " " : null}
          <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
            <span data-hero-word className="inline-block">
              {word}
            </span>
          </span>
        </Fragment>
      ))}
    </span>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
