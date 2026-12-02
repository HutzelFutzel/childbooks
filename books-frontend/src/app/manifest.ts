import type { MetadataRoute } from "next";
import { getBrandingConfig } from "../server/branding";
import { getSeoConfig } from "../server/seo";

/**
 * Web app manifest (`/manifest.webmanifest`) from the branding kit: name,
 * description, theme color and the square icon, so browsers, "Add to home
 * screen" and crawlers that read it see the same identity as the page.
 */
export const revalidate = 3600;

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [branding, seo] = await Promise.all([getBrandingConfig(), getSeoConfig()]);
  const icon = branding.icon?.imageUrl ?? branding.favicon?.imageUrl;
  return {
    name: seo.siteName || branding.brandName,
    short_name: branding.brandName,
    description: seo.description,
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: branding.colors.primary,
    ...(icon ? { icons: [{ src: icon, sizes: "any", purpose: "any" }] } : {}),
  };
}
