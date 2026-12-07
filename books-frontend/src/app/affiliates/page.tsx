import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/500.css";
import "@fontsource/caveat/600.css";
import type { Metadata } from "next";
import { ArrowDown, ArrowRight, Check, X } from "lucide-react";
import { getBrandingConfig } from "../../server/branding";
import { getLegalConfig } from "../../server/legal";
import { getSeoConfig } from "../../server/seo";
import { getLandingFooterLinks } from "../../server/landingPages";
import { marketingPageMetadata } from "../../server/pageSeo";
import { resolveSeoPage } from "../../core/config/seo";
import { legalUrlByRole } from "../../core/config/legal";
import { Nav } from "../../ui/marketing/Nav";
import { Footer } from "../../ui/marketing/Footer";
import { BreadcrumbJsonLd } from "../../ui/marketing/BreadcrumbJsonLd";
import { SectionEyebrow } from "../../ui/marketing/SectionEyebrow";
import { BotanicalSprig, StorybookSparkle } from "../../ui/marketing/BotanicalSprigs";
import { MotionScope } from "../../ui/letters/MotionScope";
import { AffiliateApplyForm } from "../../ui/affiliates/AffiliateApplyForm";
import { AffiliateFaq } from "../../ui/affiliates/AffiliateFaq";
import { AffiliateJsonLd } from "../../ui/affiliates/AffiliateJsonLd";
import { ReferralPath } from "../../ui/affiliates/ReferralPath";
import { AFFILIATE_FAQ } from "../../ui/affiliates/faq";
import {
  AFTER_YOU_APPLY,
  GOOD_FIT,
  NOT_A_FIT,
  PROGRAM_FACTS,
  referralSteps,
} from "../../ui/affiliates/content";

/**
 * Public affiliate program landing + application form — "Pass the story on".
 *
 * Server-rendered so every word of the pitch, the steps and the FAQ is in the
 * HTML for crawlers, AI answer engines and guests; `MotionScope` and
 * `ReferralPath` only add the GSAP choreography on top. Applications go to
 * Firestore + Slack; partners are created in Rewardful only after manual approval.
 */
export const revalidate = 60;

const PATH = "/affiliates" as const;

export async function generateMetadata(): Promise<Metadata> {
  const [seo, branding] = await Promise.all([getSeoConfig(), getBrandingConfig()]);
  return marketingPageMetadata(seo, PATH, branding);
}

export default async function AffiliatesPage() {
  const [branding, legal, seo] = await Promise.all([
    getBrandingConfig(),
    getLegalConfig(),
    getSeoConfig(),
    getLandingFooterLinks(),
  ]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  const privacyUrl = legalUrlByRole(legal, "privacy") || undefined;
  const { title } = resolveSeoPage(seo, PATH);
  const brand = branding.brandName;
  const rider = branding.affiliateMascot ?? branding.contactMascot;
  const host = (() => {
    try {
      return new URL(seo.siteUrl).host;
    } catch {
      return "yoursite.com";
    }
  })();

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${seo.siteUrl}/` },
          { name: title, url: `${seo.siteUrl}${PATH}` },
        ]}
      />
      <AffiliateJsonLd faq={AFFILIATE_FAQ} />
      <Nav siteName={brand} logoUrl={logoUrl} />

      <MotionScope>
        <main className="overflow-x-clip">
          {/* ── Hero ─────────────────────────────────────────────── */}
          <section className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-32 sm:pt-36 lg:grid-cols-[1.2fr_1fr] lg:gap-10 lg:pb-28">
            <div>
              <p data-rise className="mb-5 inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50/80 px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
                <StorybookSparkle className="size-3.5 text-brand-600" />
                {brand} affiliate program
              </p>
              <h1
                data-split
                className="font-editorial text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.02em] text-ink-900 sm:text-6xl lg:text-[3.9rem] xl:text-[4.25rem]"
              >
                Pass the story on.
              </h1>
              <p data-rise className="mt-3 font-hand text-3xl text-brand-600 sm:text-4xl">
                …and get paid when a family makes a book.
              </p>
              {/* Answer-first summary: the sentence search and AI answers quote. */}
              <p data-rise className="mt-6 max-w-xl text-lg leading-relaxed text-ink-600">
                The {brand} affiliate program pays creators a commission on purchases
                made by the families they refer to our personalized children&apos;s
                books. It&apos;s free to join, there&apos;s no minimum audience, and we
                approve every partner by hand.
              </p>
              <div data-rise className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href="#apply"
                  className="group inline-flex h-13 items-center gap-2 rounded-2xl bg-gradient-to-b from-brand-600 to-brand-700 px-7 font-display text-base font-semibold text-(--color-brand-foreground) shadow-soft transition hover:from-brand-700 hover:to-brand-800"
                >
                  Apply to join
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </a>
                <a
                  href="#how-it-works"
                  className="inline-flex h-13 items-center gap-2 rounded-2xl px-5 font-display text-base font-medium text-ink-700 transition hover:bg-ink-900/[0.05]"
                >
                  How it works
                  <ArrowDown className="size-4" />
                </a>
              </div>
              <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2.5">
                {PROGRAM_FACTS.map((fact) => (
                  <li data-rise key={fact} className="flex items-center gap-2 text-sm font-medium text-ink-700">
                    <span className="flex size-5 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                    {fact}
                  </li>
                ))}
              </ul>
            </div>

            {/* Hero art: your link becomes a family's book */}
            <div aria-hidden className="relative mx-auto h-[23rem] w-full max-w-md sm:h-[26rem]">
              <div className="absolute inset-6 rounded-[3rem] bg-gradient-to-br from-accent-100 via-brand-50 to-paper-200" />
              <BotanicalSprig className="absolute -left-2 bottom-6 h-36 text-accent-600/70" />
              <BotanicalSprig flip className="absolute -right-1 top-2 h-28 text-brand-400/70" />

              {/* Link card */}
              <div data-float className="absolute left-0 top-10 w-64 rotate-[-4deg] rounded-2xl border border-ink-900/10 bg-white p-4 shadow-lifted sm:left-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">Your link</p>
                <p className="mt-2 truncate rounded-xl bg-paper-100 px-3 py-2 font-mono text-[13px] text-ink-800">
                  {host}/?via=<span className="text-brand-600">you</span>
                </p>
                <div className="mt-3 flex items-center justify-between text-xs text-ink-500">
                  <span>Clicks this week</span>
                  <span className="flex h-6 items-end gap-0.5">
                    {[8, 12, 9, 16, 14, 22, 19].map((h, i) => (
                      <span key={i} className="w-1.5 rounded-sm bg-brand-400" style={{ height: h }} />
                    ))}
                  </span>
                </div>
              </div>

              {/* Book */}
              <div data-float className="absolute bottom-8 right-2 w-44 rotate-[5deg] sm:right-6 sm:w-48">
                <div className="relative aspect-[4/5] overflow-hidden rounded-r-2xl rounded-l-md bg-gradient-to-br from-ink-800 to-ink-900 p-4 shadow-lifted">
                  <span className="absolute inset-y-0 left-2 w-px bg-white/15" />
                  <StorybookSparkle className="size-5 text-accent-300" />
                  <p className="mt-6 font-editorial text-xl font-semibold leading-tight text-white">
                    Mia and the Moonlit Garden
                  </p>
                  <p className="mt-2 font-hand text-lg text-accent-200">a story for Mia</p>
                  <svg viewBox="0 0 120 40" className="absolute bottom-3 left-4 right-4 text-accent-300/70" fill="none">
                    <path d="M2 34 C 22 10, 40 30, 60 18 S 100 4, 118 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
              </div>

              {/* Commission stamp */}
              <div data-float className="stamp-edge absolute right-4 top-4 rotate-[8deg] bg-white p-1.5 shadow-soft sm:right-10">
                <div className="flex size-20 flex-col items-center justify-center bg-accent-200 text-center">
                  <span className="font-editorial text-[26px] font-bold leading-none text-accent-800">%</span>
                  <span className="mt-1 font-display text-[10px] font-semibold uppercase tracking-wider text-accent-800">
                    Commission
                  </span>
                </div>
              </div>

            </div>
          </section>

          {/* ── How it works ─────────────────────────────────────── */}
          <section id="how-it-works" aria-labelledby="how-heading" className="relative scroll-mt-24 bg-paper-100/70 py-20 lg:py-28">
            <div className="mx-auto max-w-6xl px-6">
              <div data-reveal className="mx-auto mb-16 max-w-2xl text-center lg:mb-20">
                <SectionEyebrow className="mx-auto mb-5 max-w-xs">How it works</SectionEyebrow>
                <h2 id="how-heading" data-reveal-item className="font-editorial text-4xl font-semibold tracking-[-0.015em] text-ink-900 sm:text-5xl">
                  From your link to a child&apos;s bookshelf
                </h2>
                <p data-reveal-item className="mt-4 text-lg leading-relaxed text-ink-600">
                  Four steps, one story. Follow Hugo down the page.
                </p>
              </div>
              <ReferralPath steps={referralSteps(brand)} riderUrl={rider?.imageUrl ?? null} riderAlt={rider?.alt} />
            </div>
          </section>

          {/* ── Who we approve ───────────────────────────────────── */}
          <section aria-labelledby="fit-heading" className="mx-auto max-w-6xl px-6 py-20 lg:py-28">
            <div data-reveal className="grid items-start gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
              <div data-reveal-item>
                <SectionEyebrow className="mb-5">Who we approve</SectionEyebrow>
                <h2 id="fit-heading" className="font-editorial text-4xl font-semibold leading-tight tracking-[-0.015em] text-ink-900 sm:text-5xl">
                  Fit matters more than follower count.
                </h2>
                <p className="mt-5 text-lg leading-relaxed text-ink-600">
                  We look for people with a genuine connection to parenting, kids,
                  gifts or storytelling, on channels that feel safe for families.
                  There&apos;s no minimum audience size.
                </p>
                <p className="mt-6 font-hand text-2xl text-brand-600 -rotate-1">
                  10 loyal readers beat 10,000 bots.
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div data-reveal-item className="rounded-3xl border border-brand-200 bg-brand-50 p-7 shadow-soft">
                  <h3 className="font-display text-lg font-semibold text-brand-700">A great fit</h3>
                  <ul className="mt-4 space-y-3">
                    {GOOD_FIT.map((item) => (
                      <li key={item} className="flex gap-3 text-[15px] leading-snug text-ink-700">
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
                          <Check className="size-3" strokeWidth={3} />
                        </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                <div data-reveal-item className="rounded-3xl border border-ink-900/[0.08] bg-white p-7 sm:mt-10">
                  <h3 className="font-display text-lg font-semibold text-ink-800">Not a fit</h3>
                  <ul className="mt-4 space-y-3">
                    {NOT_A_FIT.map((item) => (
                      <li key={item} className="flex gap-3 text-[15px] leading-snug text-ink-600">
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-ink-200 text-ink-600">
                          <X className="size-3" strokeWidth={3} />
                        </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>

          {/* ── FAQ ──────────────────────────────────────────────── */}
          <section aria-labelledby="affiliate-faq" className="bg-blush-band py-20 lg:py-28">
            <div className="mx-auto max-w-6xl px-6">
              <div data-reveal className="mb-12 max-w-2xl">
                <SectionEyebrow className="mb-5">Questions</SectionEyebrow>
                <h2 id="affiliate-faq" data-reveal-item className="font-editorial text-4xl font-semibold tracking-[-0.015em] text-ink-900 sm:text-5xl">
                  Frequently asked questions
                </h2>
              </div>
              <div data-reveal>
                <AffiliateFaq items={AFFILIATE_FAQ} />
              </div>
            </div>
          </section>

          {/* ── Apply ────────────────────────────────────────────── */}
          <section id="apply" aria-labelledby="apply-heading" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-20 lg:py-28">
            <div className="grid items-start gap-12 lg:grid-cols-[1fr_1.35fr] lg:gap-16">
              <div data-reveal className="lg:sticky lg:top-28">
                <SectionEyebrow className="mb-5">Apply to join</SectionEyebrow>
                <h2 id="apply-heading" data-reveal-item className="font-editorial text-4xl font-semibold leading-tight tracking-[-0.015em] text-ink-900 sm:text-5xl">
                  Write us a short letter.
                </h2>
                <p data-reveal-item className="mt-5 text-lg leading-relaxed text-ink-600">
                  Tell us who you are and where you share. If it looks like a match,
                  we&apos;ll email you next steps to get set up.
                </p>
                <ol className="mt-9 space-y-5">
                  {AFTER_YOU_APPLY.map((s, i) => (
                    <li data-reveal-item key={s.title} className="flex gap-4">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-brand-200 bg-white font-editorial text-sm font-bold text-brand-600">
                        {i + 1}
                      </span>
                      <div>
                        <p className="font-display font-semibold text-ink-900">{s.title}</p>
                        <p className="text-sm leading-relaxed text-ink-600">{s.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
              <div data-reveal>
                <div data-reveal-item>
                  <AffiliateApplyForm privacyUrl={privacyUrl} brand={brand} />
                </div>
              </div>
            </div>
          </section>
        </main>
      </MotionScope>

      <Footer siteName={brand} logoUrl={logoUrl} legal={legal} />
    </>
  );
}
