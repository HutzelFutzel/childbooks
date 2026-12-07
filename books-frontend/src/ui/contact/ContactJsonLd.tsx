/**
 * Structured data for /contact: a `ContactPage` whose subject is the site's
 * Organization (same `@id` as the home page's graph in `marketing/JsonLd`), with
 * the support `ContactPoint` repeated here so the page stands on its own for
 * search and AI answer engines asked "how do I contact …?".
 *
 * Only facts the page itself shows: no phone number, no hours we don't publish.
 */
export function ContactJsonLd({
  siteUrl,
  orgName,
  email,
  description,
}: {
  siteUrl: string;
  orgName: string;
  email?: string;
  description: string;
}) {
  const base = siteUrl.replace(/\/$/, "");
  const data = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    "@id": `${base}/contact#page`,
    url: `${base}/contact`,
    name: `Contact ${orgName}`,
    description,
    about: {
      "@type": "Organization",
      "@id": `${base}/#organization`,
      name: orgName,
      url: base,
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        url: `${base}/contact`,
        ...(email ? { email } : {}),
      },
    },
  };

  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
