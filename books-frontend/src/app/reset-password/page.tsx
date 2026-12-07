import type { Metadata } from "next";
import { ResetPasswordPage } from "../../ui/auth/ResetPasswordPage";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

/** Target of the branded "reset your password" email (see functions/src/passwordReset.ts). */
export default function Page() {
  return <ResetPasswordPage />;
}
