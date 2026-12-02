import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";

/**
 * A single light-oak shelf board, seen straight on: a thin lit top face and a
 * thicker front lip, with a soft shadow on the wall beneath. Standing objects
 * (books, frames, plants) sit on the top face; the board itself is decoration.
 *
 * ## Texture
 * The grain is photographic: two crops of the CC0 "Oak Veneer 03" scan from
 * Poly Haven (see `public/textures/LICENSE.md`). The crops tile horizontally,
 * so a board of any width gets continuous fine grain without stretching.
 * A honey multiply tint warms the pale scan, and gradients add the light.
 *
 * ## Usage
 * Put {@link SHELF_SCOPE_STYLE} on the element that contains the shelf and the
 * things standing on it, then give the standing things a bottom inset of
 * {@link SHELF_STAND}. The board is `aria-hidden` and ignores pointer events.
 *
 * ```tsx
 * <div style={SHELF_SCOPE_STYLE} className="grid grid-cols-3">
 *   <WoodShelf className="col-span-full row-start-1 self-end" />
 *   <div className="relative z-10 row-start-1" style={{ paddingBottom: SHELF_STAND }}>
 *     …book…
 *   </div>
 * </div>
 * ```
 *
 * Because the board is a plain block, it also works as an absolutely placed
 * strip (`className="absolute inset-x-0 bottom-0"`), or on its own as a wall
 * ledge. Sizes come from CSS variables, so a parent can override
 * `--shelf-top`, `--shelf-front` or `--shelf-overhang` for a bigger board.
 */

/** Board size tokens. Scale with the viewport, then stop growing on wide screens. */
export const SHELF_SCOPE_STYLE = {
  /** Visible depth of the top face. */
  "--shelf-top": "clamp(5px, 0.85vw, 10px)",
  /** Height of the front lip. */
  "--shelf-front": "clamp(13px, 2.1vw, 25px)",
  /** How far the board sticks out past each side of its container. */
  "--shelf-overhang": "clamp(8px, 2.2vw, 44px)",
} as CSSProperties;

/**
 * Bottom inset that makes a standing object's base land partway onto the top
 * face (45% in from its back edge), the way books sit on a real shelf.
 */
export const SHELF_STAND = "calc(var(--shelf-front, 20px) + var(--shelf-top, 8px) * 0.55)";

/** Tint multiplied over the pale scan to get honey oak. */
const HONEY = "#f8d8b0";

const GRAIN_WIDTH = "1600px auto";

export function WoodShelf({ className, style, ...rest }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none relative z-0 overflow-hidden rounded-[3px]", className)}
      style={{
        marginInline: "calc(var(--shelf-overhang, 24px) * -1)",
        boxShadow:
          "0 1px 1px rgba(70,40,12,0.35), 0 6px 8px -3px rgba(70,40,12,0.28), 0 16px 22px -10px rgba(70,40,12,0.3)",
        ...style,
      }}
      {...rest}
    >
      {/* Top face: catches the light, so it reads brighter than the lip. */}
      <div
        style={{
          height: "var(--shelf-top, 8px)",
          backgroundColor: HONEY,
          backgroundImage: [
            "linear-gradient(180deg, rgba(255,255,255,0.1), rgba(255,250,240,0.38))",
            "url(/textures/oak-shelf-top.jpg)",
            "url(/textures/oak-shelf-top.jpg)",
          ].join(", "),
          backgroundSize: `auto, ${GRAIN_WIDTH}, ${GRAIN_WIDTH}`,
          backgroundRepeat: "no-repeat, repeat-x, repeat-x",
          backgroundPosition: "0 0, 0 -34px, 0 -34px",
          backgroundBlendMode: "normal, multiply, overlay",
        }}
      />
      {/* Front lip: upper edge catches a highlight, the underside falls into shade. */}
      <div
        style={{
          height: "var(--shelf-front, 20px)",
          backgroundColor: HONEY,
          backgroundImage: [
            "linear-gradient(180deg, rgba(255,255,255,0.7) 0, rgba(255,246,228,0.32) 2px, rgba(255,240,215,0) 28%, rgba(120,66,22,0) 60%, rgba(120,66,22,0.2) 100%)",
            "linear-gradient(90deg, rgba(110,60,20,0.3), transparent 1.2%, transparent 98.8%, rgba(110,60,20,0.3))",
            "url(/textures/oak-shelf-front.jpg)",
            "url(/textures/oak-shelf-front.jpg)",
          ].join(", "),
          backgroundSize: `auto, auto, ${GRAIN_WIDTH}, ${GRAIN_WIDTH}`,
          backgroundRepeat: "no-repeat, no-repeat, repeat-x, repeat-x",
          backgroundPosition: "0 0, 0 0, 0 -26px, 0 -26px",
          backgroundBlendMode: "normal, normal, multiply, overlay",
          boxShadow: "inset 0 -1px 0 rgba(110,60,20,0.38)",
        }}
      />
    </div>
  );
}
