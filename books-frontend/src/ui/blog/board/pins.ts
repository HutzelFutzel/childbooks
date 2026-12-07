import { topicSlug, type BlogTopic } from "../../../core/config/blog";

/**
 * Deterministic "hand-pinned" placement: every card gets the same small tilt
 * and magnet spot on every visit and on the server, so nothing jumps on
 * hydration and the board looks the same for everyone.
 */

export type MagnetColor = "coral" | "amber" | "peach" | "cream" | "ink";

/** Magnet colours handed to topics in order (most-used topic gets coral). */
export const MAGNET_COLORS: MagnetColor[] = ["coral", "amber", "peach", "cream", "ink"];

/** FNV-1a: a tiny stable hash of a string. */
function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A value in [-1, 1] derived from the key and a salt. */
function unit(key: string, salt: string): number {
  return ((hash(`${salt}:${key}`) % 2001) - 1000) / 1000;
}

export interface PinPlacement {
  /** Rotation of the card in degrees. */
  tilt: number;
  /** Horizontal magnet position, % from the left. */
  magnetX: number;
}

export function pinPlacement(key: string, maxTilt = 2.6): PinPlacement {
  const tilt = Math.round(unit(key, "tilt") * maxTilt * 10) / 10;
  // Keep a visible lean: a card that hangs dead straight looks printed, not pinned.
  const leaned = Math.abs(tilt) < 0.6 ? (tilt < 0 ? -0.8 : 0.8) : tilt;
  return { tilt: leaned, magnetX: Math.round(44 + unit(key, "magnet") * 10) };
}

/** Topic slug → magnet colour, by topic order. */
export function magnetColors(topics: BlogTopic[]): Record<string, MagnetColor> {
  const out: Record<string, MagnetColor> = {};
  topics.forEach((t, i) => {
    out[t.slug] = MAGNET_COLORS[i % MAGNET_COLORS.length];
  });
  return out;
}

/** The magnet colour for a post: its first tag's colour, coral when untagged. */
export function postMagnet(tags: string[], colors: Record<string, MagnetColor>): MagnetColor {
  const first = tags[0];
  return (first && colors[topicSlug(first)]) || "coral";
}
