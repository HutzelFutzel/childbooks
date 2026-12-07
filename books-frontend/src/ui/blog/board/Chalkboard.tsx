import "./board.css";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../lib/cn";
import { MouldingBar, WOODS } from "../../components/woodMoulding";
import { WoodShelf } from "../../components/WoodShelf";

/**
 * A wall-mounted chalkboard: indigo slate in a mitred light-oak frame, with an
 * oak ledge underneath holding chalk and a felt eraser.
 *
 * Same joinery as {@link PhotoFrame} (the moulding bars are shared) and the
 * same board as the library's {@link WoodShelf}, so the Journal reads as part
 * of the furniture the rest of the product lives on.
 *
 * Decorative layers are `aria-hidden`; `children` render on the slate as
 * normal content. Server component: no hooks, no client JS.
 */

/** Bar width of the frame: grows with the viewport, stops on wide screens. */
const FRAME_VARS = {
  "--cb-wood": "clamp(12px, 1.5vw, 22px)",
  containerType: "inline-size",
} as CSSProperties;

const OAK = WOODS.oak;

export function Chalkboard({
  children,
  className,
  innerClassName,
  ledge = true,
  as: Tag = "div",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  /** Classes for the slate area (padding, layout). */
  innerClassName?: string;
  /** Draw the oak ledge with chalk and eraser under the board. */
  ledge?: boolean;
  as?: "div" | "section" | "header";
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
}) {
  return (
    <Tag className={cn("relative", className)} {...rest}>
      <div
        className="relative rounded-[3px]"
        style={{
          ...FRAME_VARS,
          padding: "var(--cb-wood)",
          backgroundColor: OAK.joint,
          boxShadow:
            "0 1px 1px rgba(40,22,8,0.3), 0 10px 18px -6px rgba(40,22,8,0.32), 0 30px 50px -24px rgba(20,22,58,0.4)",
        }}
      >
        <div className={cn("slate relative overflow-hidden", innerClassName)}>{children}</div>
        <MouldingBar side="left" wood={OAK} thickness="var(--cb-wood)" grain="max(150cqw, 900px)" />
        <MouldingBar side="right" wood={OAK} thickness="var(--cb-wood)" grain="max(150cqw, 900px)" />
        <MouldingBar side="top" wood={OAK} thickness="var(--cb-wood)" grain="max(110cqw, 900px)" />
        <MouldingBar side="bottom" wood={OAK} thickness="var(--cb-wood)" grain="max(110cqw, 900px)" />
      </div>
      {ledge && <ChalkLedge />}
    </Tag>
  );
}

/** The oak ledge under the board, with a few sticks of chalk and an eraser on it. */
function ChalkLedge() {
  return (
    <div
      aria-hidden
      className="pointer-events-none relative mx-[clamp(6px,1vw,14px)] -mt-px"
      style={{ "--shelf-top": "clamp(7px, 1vw, 12px)", "--shelf-front": "clamp(12px, 1.6vw, 20px)", "--shelf-overhang": "clamp(4px, 1vw, 14px)" } as CSSProperties}
    >
      <WoodShelf />
      {/* Objects sit on the ledge's top face, so they hang above it. */}
      <div className="absolute inset-x-0 bottom-[calc(var(--shelf-front)+var(--shelf-top)*0.45)] h-0">
        <ChalkStick color="#f7f4ec" className="left-[9%] w-[clamp(34px,4vw,54px)] -rotate-3" />
        <ChalkStick color="color-mix(in srgb, var(--color-brand-300) 80%, white)" className="left-[calc(9%+clamp(40px,4.6vw,62px))] w-[clamp(22px,2.6vw,34px)] rotate-6" />
        <ChalkStick color="color-mix(in srgb, var(--color-accent-200) 85%, white)" className="right-[24%] w-[clamp(28px,3.2vw,44px)] rotate-2" />
        <Eraser className="right-[7%]" />
      </div>
    </div>
  );
}

function ChalkStick({ color, className }: { color: string; className?: string }) {
  return (
    <span
      className={cn("absolute bottom-0 h-[clamp(7px,0.8vw,10px)] rounded-[3px]", className)}
      style={{
        background: `linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0) 40%, rgba(0,0,0,0.14)), ${color}`,
        boxShadow: "0 2px 2px rgba(60,30,8,0.35), inset -3px 0 0 rgba(0,0,0,0.06)",
      }}
    />
  );
}

/** Felt eraser on a wooden back, dusted with chalk. */
function Eraser({ className }: { className?: string }) {
  return (
    <span
      className={cn("absolute bottom-0 block h-[clamp(16px,2vw,24px)] w-[clamp(52px,6.5vw,86px)]", className)}
      style={{ transform: "rotate(-2deg)" }}
    >
      {/* Wooden back */}
      <span
        className="absolute inset-x-0 top-0 h-[58%] rounded-t-[4px]"
        style={{
          backgroundColor: "#e9c493",
          backgroundImage:
            "linear-gradient(180deg, rgba(255,255,255,0.45), rgba(255,255,255,0) 45%, rgba(110,60,20,0.22)), url(/textures/oak-frame-h.jpg)",
          backgroundSize: "auto, 220px auto",
          backgroundBlendMode: "normal, multiply",
        }}
      />
      {/* Felt, chalky */}
      <span
        className="absolute inset-x-[2px] bottom-0 h-[42%] rounded-b-[3px]"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,0.28), rgba(255,255,255,0.05)), #3a3f55",
          boxShadow: "0 3px 3px rgba(60,30,8,0.35)",
        }}
      />
    </span>
  );
}
