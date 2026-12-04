"use client";

/**
 * Placeholders where pictures will be, while they are drawn.
 *
 * A page being drawn keeps its words, layout and everything else on show; only
 * the frame its picture will fill says what is happening there (`ArtSlot` in
 * the guide). The book previews ask `useArtSlot` per page and hand the result
 * to `PageStage` (`artBusy` keeps the frame, `artSlot` fills it).
 *
 * The placeholder itself comes from context, so only the surfaces that want it
 * (the book in the Chat studio) show it; the admin's viewer and thumbnails don't.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../../core/types";
import type { ArtBusySpec } from "../design/PageStage";
import { isDrawing, useUnitDrawState, type UnitDrawState } from "../guide/book/useUnitDrawState";

export interface ArtSlotProps {
  unitId: string;
  state: UnitDrawState;
  /** The picture has just landed: play the reveal, then call `onArrived`. */
  arriving: boolean;
  onArrived: () => void;
}

export const ArtSlotContext = createContext<ComponentType<ArtSlotProps> | null>(null);

/** Longest a reveal may hold the placeholder after the picture landed. */
const ARRIVAL_MAX_MS = 2_500;

/**
 * The frame state for one page or cover: `spec` for `PageStage.artBusy`, `node`
 * for `PageStage.artSlot`, both absent when nothing is to be shown. `hasArt`
 * is whether the page's picture is ready to draw.
 */
export function useArtSlot(unitId: string, hasArt: boolean): { spec?: ArtBusySpec; node?: ReactNode } {
  const Slot = useContext(ArtSlotContext);
  const state = useUnitDrawState(unitId, hasArt);
  const [arriving, setArriving] = useState(false);
  const waited = useRef(false);
  const drawing = isDrawing(state);

  useEffect(() => {
    if (!hasArt && (drawing || state.kind === "failed")) {
      waited.current = true;
      return;
    }
    if (hasArt && waited.current) {
      waited.current = false;
      setArriving(true);
      const timer = window.setTimeout(() => setArriving(false), ARRIVAL_MAX_MS);
      return () => window.clearTimeout(timer);
    }
  }, [hasArt, drawing, state.kind]);

  const show = Boolean(Slot) && (arriving || (!hasArt && state.kind !== "idle"));
  if (!show || !Slot) return {};
  return {
    spec: {
      action: unitId === COVER_FRONT_ID || unitId === COVER_BACK_ID ? "coverIllustration" : "pageIllustration",
      quiet: true,
    },
    node: <Slot unitId={unitId} state={state} arriving={arriving} onArrived={() => setArriving(false)} />,
  };
}
