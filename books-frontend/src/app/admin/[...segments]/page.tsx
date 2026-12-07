/**
 * Every admin URL resolves here. The page itself renders nothing: the admin
 * shell in `../layout.tsx` reads the URL and draws the matching screen, and
 * because it lives in the layout it survives navigation between admin pages.
 */
export default function AdminDeepLinkPage() {
  return null;
}
