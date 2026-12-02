"use client";

import { HelpButton } from "../contact/HelpButton";
import { EndpaperMenu } from "../components/UserMenu";
import { SparksBadge } from "./SparksBadge";
import { dockDivider, dockTrack } from "./chrome";

/**
 * The right end of the app bar: everything that is about *you* rather than
 * the book, in one capsule — help (always first, so it never moves), Sparks
 * (violet, the AI currency), and the
 * account (monogram + first name, or Sign in for a guest). Built from the
 * same track and paper chip as the book bar's Preview | Edit, so both bars
 * speak one control language. Each item opens its own panel.
 */
export function AccountDock({ sparks = true }: { /** Show the Sparks item (economy on and the screen wants it). */ sparks?: boolean }) {
  return (
    <div className={dockTrack} role="group" aria-label="Your account">
      <HelpButton docked />
      <span aria-hidden className={dockDivider} />
      {sparks && (
        <>
          <SparksBadge docked />
          <span aria-hidden className={dockDivider} />
        </>
      )}
      <EndpaperMenu surface="workspace" docked />
    </div>
  );
}
