import type { CSSProperties } from "react";

/**
 * Wood moulding shared by every framed object on the site: the hung
 * {@link PhotoFrame} and the blog's chalkboard. Each bar is a trapezoid clipped
 * from a strip of a CC0 oak or walnut veneer scan (see
 * `public/textures/LICENSE.md`), lit from the top left, so all frames read as
 * the same joinery. No hooks: safe in server and client components.
 */

/** Wood the moulding is made of. Both are photographic CC0 scans (see `public/textures/LICENSE.md`). */
export type PhotoFrameWood = "walnut" | "oak";

export interface WoodSpec {
  /** Short strip with the grain running left to right (top and bottom bars). */
  h: string;
  /** Short strip with the grain running top to bottom (side bars). */
  v: string;
  /** Multiplied over the scan to set the stain. */
  stain: string;
  /** Shows through the hairline mitre joints. */
  joint: string;
}

export const WOODS: Record<PhotoFrameWood, WoodSpec> = {
  walnut: {
    h: "/textures/walnut-frame-h.jpg",
    v: "/textures/walnut-frame-v.jpg",
    stain: "#c8a07c",
    joint: "#24130a",
  },
  oak: {
    h: "/textures/oak-frame-h.jpg",
    v: "/textures/oak-frame-v.jpg",
    stain: "#f1cfa4",
    joint: "#3d2610",
  },
};

/** Paper fibre for the mat: fine fractal noise, tinted warm, almost invisible but it kills the flat-CSS look. */
export const PAPER_FIBRE = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .42 0 0 0 0 .32 0 0 0 0 .2 0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>",
)}")`;

export type Side = "top" | "right" | "bottom" | "left";


/**
 * Cross-section of the moulding, laid across one bar from its outer edge to
 * its inner edge, lit from the top left. Faces that point up or left catch the
 * light (top and left bars' outer chamfer, bottom and right bars' inner lip);
 * the opposite faces fall into shade.
 */
function profile(side: Side): string {
  const lit = side === "top" || side === "left";
  const dir = { top: "180deg", bottom: "0deg", left: "90deg", right: "270deg" }[side];
  const outer = lit
    ? "rgba(255,238,208,0.42) 0%, rgba(255,238,208,0.16) 9%, rgba(255,238,208,0) 17%"
    : "rgba(0,0,0,0.40) 0%, rgba(0,0,0,0.20) 9%, rgba(0,0,0,0) 17%";
  const inner = lit
    ? "rgba(20,8,0,0.30) 80%, rgba(20,8,0,0.46) 100%"
    : "rgba(255,226,186,0.30) 80%, rgba(255,226,186,0.44) 100%";
  // A gentle roll across the face, then a dark groove where the lip begins.
  const face = lit
    ? "rgba(255,240,215,0.10) 34%, rgba(255,240,215,0) 58%"
    : "rgba(0,0,0,0.04) 34%, rgba(0,0,0,0.12) 58%";
  return `linear-gradient(${dir}, ${outer}, ${face}, rgba(0,0,0,0) 66%, rgba(0,0,0,0.34) 71%, rgba(0,0,0,0) 77%, ${inner})`;
}

/** Brightness of the whole bar: bars facing the light are a little warmer, the others sit back. */
function bias(side: Side): string {
  return side === "top" || side === "left"
    ? "linear-gradient(rgba(255,232,196,0.05), rgba(255,232,196,0.05))"
    : "linear-gradient(rgba(0,0,0,0.13), rgba(0,0,0,0.13))";
}

/** Varnish: a long soft highlight across the whole frame, not per bar. */
const VARNISH = "linear-gradient(125deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 38%)";

/**
 * Clip each bar to a trapezoid so neighbours meet on a 45° mitre. The top and
 * bottom bars are pulled in by half a pixel at the joint, leaving a hairline of
 * dark backing where two real pieces of wood would meet.
 */
function mitre(side: Side, t: string): string {
  const g = "0.5px";
  switch (side) {
    case "top":
      return `polygon(0 0, 100% 0, calc(100% - ${t} - ${g}) 100%, calc(${t} + ${g}) 100%)`;
    case "bottom":
      return `polygon(calc(${t} + ${g}) 0, calc(100% - ${t} - ${g}) 0, 100% 100%, 0 100%)`;
    case "left":
      return `polygon(0 0, 100% ${t}, 100% calc(100% - ${t}), 0 100%)`;
    case "right":
      return `polygon(0 ${t}, 100% 0, 100% 100%, 0 calc(100% - ${t}))`;
  }
}

/** Where on the strip each bar samples, so the four bars don't show the same piece of grain. */
const GRAIN_AT: Record<Side, string> = {
  top: "24% 12%",
  bottom: "78% 70%",
  left: "14% 30%",
  right: "74% 82%",
};

export function MouldingBar({
  side,
  wood,
  thickness = "var(--pf-wood)",
  grain = "150cqw",
}: {
  side: Side;
  wood: WoodSpec;
  /** CSS length of the bar's width across the moulding. */
  thickness?: string;
  /** Displayed length of the grain strip (scales the grain with the frame). */
  grain?: string;
}) {
  const horizontal = side === "top" || side === "bottom";
  const box: CSSProperties = horizontal
    ? { left: 0, right: 0, height: thickness, [side]: 0 }
    : { top: 0, bottom: 0, width: thickness, [side]: 0 };
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute"
      style={{
        ...box,
        clipPath: mitre(side, thickness),
        backgroundColor: wood.stain,
        backgroundImage: [profile(side), bias(side), VARNISH, `url(${horizontal ? wood.h : wood.v})`].join(", "),
        backgroundBlendMode: "normal, normal, normal, multiply",
        // The strip is ~1000px long; sized in cqw so the grain scales with the frame.
        backgroundSize: horizontal ? `auto, auto, auto, ${grain} auto` : `auto, auto, auto, auto ${grain}`,
        backgroundPosition: `0 0, 0 0, 0 0, ${GRAIN_AT[side]}`,
        backgroundRepeat: "no-repeat, no-repeat, no-repeat, repeat",
      }}
    />
  );
}
