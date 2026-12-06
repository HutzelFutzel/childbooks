import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isDev } from "../../../platform/runtime";
import { MotionGallery } from "../../../ui/guide/edit/MotionGallery";

/**
 * The motion gallery: every kind of change the guide can make, played side by
 * side with the studio's own choreographer, and every skill listed under the
 * kind it declares. The page to review the motion language as a whole
 * (docs/MOTION.md) and to check a new kind before it ships.
 *
 * Not part of the product: only on development environments.
 */
export const metadata: Metadata = {
  title: "Motion gallery",
  robots: { index: false, follow: false },
};

export default function MotionGalleryPage() {
  if (!isDev()) notFound();
  return <MotionGallery />;
}
