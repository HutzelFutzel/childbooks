"use client";

import { CircleHelp } from "lucide-react";
import { cn } from "../lib/cn";
import { dockItem } from "../layout/chrome";
import { useSupportUiStore } from "../../state/supportUiStore";

/**
 * Opens the in-app help and contact modal. In the app bar it is the first
 * item of the account dock (`docked`), so it sits in the same place whether
 * or not the Sparks item is shown.
 */
export function HelpButton({ docked = false }: { docked?: boolean } = {}) {
  const openContact = useSupportUiStore((s) => s.openContact);
  return (
    <button
      type="button"
      onClick={openContact}
      aria-label="Help and contact"
      title="Help and contact"
      className={cn(
        docked
          ? cn(dockItem, "w-8 justify-center px-0 text-ink-500")
          : "flex size-9 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-ink-900/[0.05] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900",
      )}
    >
      <CircleHelp aria-hidden className={docked ? "size-4" : "size-[18px]"} />
    </button>
  );
}
