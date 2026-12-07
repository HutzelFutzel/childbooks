import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/caveat/500.css";
import "@fontsource/caveat/600.css";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Clock, HeartHandshake, Mail, ShieldCheck } from "lucide-react";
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
import { ContactDesk } from "../../ui/contact/ContactDesk";
import { ContactJsonLd } from "../../ui/contact/ContactJsonLd";
import { ContactMascot } from "../../ui/contact/ContactMascot";

/**
 * /contact — "Write to Hugo".
 *
 * The canonical contact surface: the footer, the FAQ and the Organization
 * `ContactPoint` all point here, and it works as a shareable, deep-linkable URL
 * (`?topic=order`). The in-app `ContactDialog` stays for quick help from inside
 * the product; both share `ContactForm`.
 *
 * Reply-time and guarantee facts are plain server-rendered text so search and
 * AI answer engines can quote them.
 */
export const revalidate = 60;

const PATH = "/contact" as const;

const QUICK_LINKS = [
  { href: "/#how-it-works", label: "How personalized storybooks work" },
  { href: "/pricing", label: "Plans, memberships & sparks" },
  { href: "/print-pricing", label: "Print pricing, paper & formats" },
  { href: "/#faq", label: "Frequently asked questions" },
  { href: "/affiliates", label: "Affiliate program for creators" },
];

export async function generateMetadata(): Promise<Metadata> {
  const [seo, branding] = await Promise.all([getSeoConfig(), getBrandingConfig()]);
  return marketingPageMetadata(seo, PATH, branding);
}

export default async function ContactPage() {
  const [branding, legal, seo] = await Promise.all([
    getBrandingConfig(),
    getLegalConfig(),
    getSeoConfig(),
    getLandingFooterLinks(),
  ]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  const privacyUrl = legalUrlByRole(legal, "privacy") || undefined;
  const { title, description } = resolveSeoPage(seo, PATH);
  const brand = branding.brandName;
  const email = seo.organization.email || undefined;
  const mascotUrl = branding.contactMascot?.imageUrl ?? null;

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${seo.siteUrl}/` },
          { name: title, url: `${seo.siteUrl}${PATH}` },
        ]}
      />
      <ContactJsonLd
        siteUrl={seo.siteUrl}
        orgName={seo.organization.name || brand}
        email={email}
        description={description}
      />
      <Nav siteName={brand} logoUrl={logoUrl} />

      <MotionScope>
        <main className="overflow-x-clip">
          {/* ── Hero ─────────────────────────────────────────────── */}
          <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-16 pt-32 sm:pt-36 lg:grid-cols-[1.25fr_1fr] lg:pb-20">
            <div>
              <p data-rise className="mb-5 inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50/80 px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
                <StorybookSparkle className="size-3.5 text-brand-500" />
                Contact {brand}
              </p>
              <h1
                data-split
                className="font-editorial text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.02em] text-ink-900 sm:text-6xl lg:text-[4.25rem]"
              >
                Write to Hugo &amp; the team.
              </h1>
              <p data-rise className="mt-3 font-hand text-3xl text-brand-600 sm:text-4xl">
                Every note is read by a real person.
              </p>
              {/* Answer-first summary for search and AI answers. */}
              <p data-rise className="mt-6 max-w-xl text-lg leading-relaxed text-ink-600">
                You can reach the {brand} team with the letter below
                {email ? (
                  <>
                    {" "}or by email at{" "}
                    <a href={`mailto:${email}`} className="font-medium text-ink-900 underline decoration-brand-300 underline-offset-4 hover:decoration-brand-500">
                      {email}
                    </a>
                  </>
                ) : null}
                . We reply by email, usually within 2 to 4 hours on business days
                and always within 24 hours.
              </p>
              <ul className="mt-8 flex flex-wrap gap-3">
                {[
                  { icon: HeartHandshake, label: "Real humans, no bots" },
                  { icon: Clock, label: "Replies within 24h" },
                  { icon: ShieldCheck, label: "Print happiness guarantee" },
                ].map(({ icon: Icon, label }) => (
                  <li
                    data-rise
                    key={label}
                    className="inline-flex items-center gap-2 rounded-full border border-ink-900/[0.08] bg-white px-4 py-2 text-sm font-medium text-ink-700 shadow-soft"
                  >
                    <Icon className="size-4 text-brand-500" />
                    {label}
                  </li>
                ))}
              </ul>
            </div>

            {/* Hero art: Hugo at the post */}
            <div aria-hidden className="relative mx-auto h-80 w-full max-w-sm sm:h-[22rem]">
              <div className="absolute inset-x-4 bottom-6 top-10 rounded-[3rem] bg-gradient-to-br from-brand-50 via-accent-50 to-paper-200" />
              <BotanicalSprig className="absolute bottom-4 left-0 h-32 text-success-600/70" />
              <BotanicalSprig flip className="absolute bottom-10 right-0 h-24 text-brand-400/70" />

              {/* Floating envelope */}
              <div data-float className="absolute left-4 top-4 rotate-[-8deg]">
                <div className="relative h-20 w-28 overflow-hidden rounded-lg bg-paper-50 shadow-lifted">
                  <div className="airmail-border absolute inset-0 opacity-90" />
                  <div className="absolute inset-[5px] rounded-[5px] bg-paper-50" />
                  <svg viewBox="0 0 112 80" className="absolute inset-0" fill="none">
                    <path d="M6 8 L56 44 L106 8" stroke="var(--color-ink-900)" strokeOpacity="0.15" strokeWidth="2" />
                  </svg>
                  <span className="absolute bottom-3 left-4 h-1.5 w-12 rounded bg-ink-200" />
                  <span className="absolute bottom-6 left-4 h-1.5 w-8 rounded bg-ink-200" />
                </div>
              </div>

              {/* Stamp */}
              <div data-float className="stamp-edge absolute right-6 top-0 rotate-[10deg] bg-white p-1.5 shadow-soft">
                <div className="flex size-16 items-center justify-center bg-accent-200">
                  <StorybookSparkle className="size-8 text-accent-700" />
                </div>
              </div>

              <div className="absolute inset-x-0 bottom-6 flex justify-center">
                <ContactMascot mascotUrl={mascotUrl} size="xl" className="size-56 sm:size-64" />
              </div>

              {/* Dotted flight path of the letter */}
              <svg viewBox="0 0 200 120" className="absolute left-24 top-10 w-48" fill="none">
                <path data-draw d="M4 30 C 50 -10, 90 70, 140 30 S 190 40, 196 70" stroke="var(--color-brand-400)" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" />
              </svg>
            </div>
          </section>

          {/* ── The desk: pick a topic, then write ───────────────── */}
          <section aria-label="Write to us" className="bg-paper-100/70 py-16 lg:py-24">
            <div className="mx-auto max-w-6xl px-6">
              <ContactDesk privacyUrl={privacyUrl} mascotUrl={mascotUrl} />
            </div>
          </section>

          {/* ── Promises & other ways ────────────────────────────── */}
          <section aria-labelledby="other-ways" className="mx-auto max-w-6xl px-6 py-20 lg:py-24">
            <div data-reveal>
              <SectionEyebrow className="mb-5">Good to know</SectionEyebrow>
              <h2 id="other-ways" data-reveal-item className="max-w-2xl font-editorial text-4xl font-semibold tracking-[-0.015em] text-ink-900 sm:text-5xl">
                How we look after you
              </h2>
            </div>

            <div data-reveal className="mt-12 grid gap-6 lg:grid-cols-3">
              <div data-reveal-item className="rounded-3xl border border-ink-900/[0.07] bg-white p-7 shadow-soft">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-success-50 text-success-700 ring-1 ring-success-100">
                  <Clock className="size-6" strokeWidth={1.75} />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold text-ink-900">Friendly human replies</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-600">
                  We read and answer every message ourselves. Most questions get a reply within
                  2 to 4 hours on business days, and always within 24 hours.
                </p>
                {email && (
                  <a href={`mailto:${email}`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
                    <Mail className="size-4" />
                    {email}
                  </a>
                )}
              </div>

              <div data-reveal-item className="rounded-3xl border border-ink-900/[0.07] bg-white p-7 shadow-soft">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <ShieldCheck className="size-6" strokeWidth={1.75} />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold text-ink-900">Print happiness guarantee</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-600">
                  If your hardcover or paperback arrives with a print defect or shipping damage,
                  we&apos;ll reprint and reship it at no cost, or refund you promptly.
                </p>
              </div>

              <div data-reveal-item className="rounded-3xl border border-ink-900/[0.07] bg-paper-50 p-7">
                <h3 className="font-hand text-2xl text-ink-700">Looking for a quick answer?</h3>
                <ul className="mt-3 divide-y divide-ink-900/[0.07]">
                  {QUICK_LINKS.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="group flex items-center justify-between py-3 text-[15px] font-medium text-ink-700 transition hover:text-brand-600"
                      >
                        {l.label}
                        <ArrowRight className="size-4 text-ink-300 transition-transform group-hover:translate-x-1 group-hover:text-brand-600" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </main>
      </MotionScope>

      <Footer siteName={brand} logoUrl={logoUrl} legal={legal} />
    </>
  );
}
