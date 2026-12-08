import type { Metadata } from "next";
import { AdminShellClient } from "./AdminShellClient";

export const metadata: Metadata = {
  title: "Admin",
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * The admin dashboard is one persistent client shell. Every admin URL renders
 * an empty page (`[...segments]/page.tsx`); the shell reads the URL and shows
 * the matching screen, so navigating never rebuilds the dashboard.
 */
export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <AdminShellClient />
      {children}
    </>
  );
}
