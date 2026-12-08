import "@fontsource/fraunces/600.css";
import "@fontsource/caveat/600.css";
import type { Metadata } from "next";
import { getBrandingConfig } from "../server/branding";
import { getLegalConfig } from "../server/legal";
import { Footer } from "../ui/marketing/Footer";
import { Nav } from "../ui/marketing/Nav";
import { LostPage } from "../ui/marketing/LostPage";

export const metadata: Metadata = { title: "Page not found" };

/** Any unknown URL, and every `notFound()` (a missing article, format or legal page). */
export default async function NotFound() {
  const [legal, branding] = await Promise.all([getLegalConfig(), getBrandingConfig()]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  return (
    <>
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <LostPage mascotUrl={branding.contactMascot?.imageUrl ?? null} />
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}
