import type { Metadata } from "next";
import { AccountShell } from "./AccountShell";

export const metadata: Metadata = {
  title: "Account",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AccountLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <AccountShell />
      {children}
    </>
  );
}
