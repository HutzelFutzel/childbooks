"use client";

import dynamic from "next/dynamic";

/**
 * The admin shell, loaded once by `app/admin/layout.tsx`.
 *
 * It lives in the layout — not in the `[...segments]` page — because Next.js
 * keys a page by its URL value: every admin navigation used to throw the whole
 * dashboard away and rebuild it, which reset the sidebar's scroll position,
 * dropped in-page state and flashed a full-screen loader. A layout survives
 * navigation, so the shell is built once and only the content changes.
 */
const AdminApp = dynamic(() => import("@/ui/admin/AdminApp"), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-screen flex-col items-center justify-center gap-3 bg-canvas text-ink-500"
      role="status"
      aria-live="polite"
    >
      <div className="size-7 animate-spin rounded-full border-2 border-brand-200 border-t-brand-500" />
      <p className="text-sm font-medium">Loading admin dashboard…</p>
    </div>
  ),
});

export function AdminShellClient() {
  return <AdminApp />;
}
