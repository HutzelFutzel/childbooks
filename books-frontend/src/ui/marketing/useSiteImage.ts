"use client";

import { useAppConfigStore } from "@/state/appConfigStore";
import type { SiteImageSlot } from "@/core/config/siteImages";
import type { SiteImagesMap } from "./content";

/**
 * The URL currently set for an image slot (a live admin upload wins over the
 * server-rendered one), or null. Lets a section decide to draw its own artwork
 * instead of the dashed "upload here" placeholder, which visitors must never see.
 */
export function useSiteImageUrl(slot: SiteImageSlot, images: SiteImagesMap | undefined): string | null {
  const live = useAppConfigStore((s) => s.siteImages.images[slot]?.imageUrl);
  return live ?? images?.[slot]?.imageUrl ?? null;
}
