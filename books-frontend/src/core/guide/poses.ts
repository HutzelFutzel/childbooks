/**
 * The guide character's poses: one full-body image per state of the Chat
 * studio, uploaded in the admin dashboard (Guide → Persona) into the
 * `guidePose*` branding slots.
 *
 * Every pose shares one canvas and one ground line, so switching poses is a
 * crossfade in place rather than a jump. The app animates everything around
 * the character (breathing, hops, thought dots, sparkles, the shadow), so the
 * images themselves stay clean: no background, no effects, no text.
 *
 * The spec and prompts here are shown in the admin panel ("Copy prompt") and
 * are the single source of truth for producing new pose images.
 */
import type { BrandAssetSlot, BrandingConfig } from "../config/branding";
import type { GuideActivity } from "./activity";

export type GuidePose =
  | "idle"
  | "listening"
  | "thinking"
  | "writing"
  | "drawing"
  | "celebrating"
  | "oops";

export const GUIDE_POSES: readonly GuidePose[] = [
  "idle",
  "listening",
  "thinking",
  "writing",
  "drawing",
  "celebrating",
  "oops",
];

export const GUIDE_POSE_SLOT: Record<GuidePose, BrandAssetSlot> = {
  idle: "guidePoseIdle",
  listening: "guidePoseListening",
  thinking: "guidePoseThinking",
  writing: "guidePoseWriting",
  drawing: "guidePoseDrawing",
  celebrating: "guidePoseCelebrating",
  oops: "guidePoseOops",
};

/**
 * Optional animated loops of the same poses (animated WebP). Where one exists
 * the studio plays it at medium sizes and up; the still pose stays the
 * fallback while it loads, at small sizes and for readers who turn motion off.
 */
export const GUIDE_POSE_MOTION_SLOT: Record<GuidePose, BrandAssetSlot> = {
  idle: "guidePoseMotionIdle",
  listening: "guidePoseMotionListening",
  thinking: "guidePoseMotionThinking",
  writing: "guidePoseMotionWriting",
  drawing: "guidePoseMotionDrawing",
  celebrating: "guidePoseMotionCelebrating",
  oops: "guidePoseMotionOops",
};

/** The pose canvas. Width ÷ height; images are drawn `object-contain` in it. */
export const GUIDE_POSE_CANVAS = { width: 1024, height: 1280 } as const;
export const GUIDE_POSE_ASPECT = GUIDE_POSE_CANVAS.width / GUIDE_POSE_CANVAS.height;
/** Where the feet stand, as a fraction of the canvas height (the app's shadow sits here). */
export const GUIDE_POSE_GROUND = 0.92;
/** Upload budget; larger files still work but slow the first paint of the chat. */
export const GUIDE_POSE_MAX_BYTES = 400 * 1024;
/** Budget for one animated loop: it is only fetched when its pose is shown. */
export const GUIDE_POSE_MOTION_MAX_BYTES = 600 * 1024;

export interface GuidePoseMeta {
  label: string;
  /** When the studio shows it. */
  when: string;
  /** What the image shows, added to the shared prompt. */
  prompt: string;
  /** What the animated loop does, for whoever animates it. */
  motion: string;
}

export const GUIDE_POSE_META: Record<GuidePose, GuidePoseMeta> = {
  idle: {
    label: "Idle",
    when: "Opening screen, waiting for the parent's answer. Fallback for every other pose.",
    prompt:
      "Pose: standing relaxed and friendly, both feet planted, paws loosely clasped in front of the belly. Warm closed-mouth smile, eyes looking at the viewer. This is the base pose: every other pose keeps the same feet position, size and framing.",
    motion: "Gentle breathing, one slow blink, a small look to the side and back. Calm; nothing that pulls attention from the conversation.",
  },
  listening: {
    label: "Listening",
    when: "While the parent is typing a message.",
    prompt:
      "Pose: leaning slightly toward the viewer's right, head tilted about 10 degrees, one paw cupped near the ear, the other paw resting on the belly. Curious, attentive eyes and a small smile. Feet stay planted.",
    motion: "Head tilts a little further and back, ear paw twitches once, one blink. Attentive, still.",
  },
  thinking: {
    label: "Thinking",
    when: "Reading the parent's message, reading the story, planning pages, estimating.",
    prompt:
      "Pose: one paw on the chin, the other paw on the hip, eyes looking up and to the viewer's left, a small pondering mouth. Calm and clever, not worried. No thought bubble.",
    motion: "Taps the chin twice, eyes drift up and back, a slow blink. Unhurried.",
  },
  writing: {
    label: "Writing",
    when: "Writing or revising the story.",
    prompt:
      "Pose: holding a short pencil in one paw and a small open notebook in the other at chest height, looking down at the notebook, concentrated and happy, tip of the tongue optional. Notebook and pencil stay close to the body, inside the safe area.",
    motion: "The pencil moves in short strokes across the notebook, eyes follow it, a small nod at the end of a line.",
  },
  drawing: {
    label: "Drawing",
    when: "Drawing portraits, preparing the book, drawing pages.",
    prompt:
      "Pose: holding a paintbrush raised toward the viewer's right as if painting on an invisible canvas, the other paw holding a small round palette at the hip, delighted focused look. No easel, no canvas, no paint splashes. The raised arm stays inside the safe area.",
    motion: "Two or three brush strokes in the air, a quick look at the palette, a pleased little nod.",
  },
  celebrating: {
    label: "Celebrating",
    when: "Milestones: story approved, portraits done, book finished.",
    prompt:
      "Pose: both arms raised in a happy cheer, big open smile, eyes squeezed shut with joy. Both feet still on the ground line (the app adds the jump). No confetti, no stars.",
    motion: "A small hop with both arms up, landing back on the ground line; scarf ends bounce. The loop ends in the start pose.",
  },
  oops: {
    label: "Oops",
    when: "Something went wrong or is blocked.",
    prompt:
      "Pose: one paw scratching the back of the head, sheepish apologetic smile, eyebrows raised, a small shrug. Friendly and reassuring, never sad, scared or angry. No sweat drops or symbols.",
    motion: "Scratches the back of the head twice, sheepish shrug, small smile. Never sad.",
  },
};

/** Shared rules for every pose, prepended to each pose prompt. */
export const GUIDE_POSE_BASE_PROMPT = [
  "Character sheet image of Hugo, the guide of a children's picture-book studio: a small, round, friendly hedgehog with a cream face and belly, soft dark blue-gray quills, rosy cheeks, big shiny dark eyes and a red-orange knitted scarf. Use the attached reference image as the single source of truth for his look; match proportions, colors and scarf exactly.",
  "Style: warm storybook illustration, soft watercolor texture with fine pencil outlines, gentle light from the upper left, matching the reference.",
  "Framing: full body from the tips of the quills to the feet, nothing cropped. Portrait canvas 1024×1280 px (4:5). Character centered horizontally, about 75–80% of the canvas height, feet resting on an invisible ground line at 92% of the height (about y=1178 px), at least 10% empty space on the left and right. Three-quarter view, body and face turned slightly toward the viewer's right.",
  "Same size, same scale and same feet position as the idle pose. Do not zoom in or out for emotion.",
  "Background: fully transparent (alpha). No floor, no cast shadow, no scenery, no frame, no vignette.",
  "Clean, crisp outer edges with no white halo or glow. Simple shapes and a clear expression that still reads when the image is shown 48 px tall.",
  "Do not add: text, letters, logos, speech or thought bubbles, sparkles, stars, confetti, motion lines, sweat drops, other characters, or extra props beyond the ones described.",
].join("\n");

/** The full prompt for one pose, ready to paste into an image generator. */
export function guidePosePrompt(pose: GuidePose): string {
  return `${GUIDE_POSE_BASE_PROMPT}\n\n${GUIDE_POSE_META[pose].prompt}`;
}

/** The export rules shown beside the upload buttons. */
export const GUIDE_POSE_FILE_SPEC = [
  "1024×1280 px (4:5 portrait), the same canvas for every pose",
  "Transparent background, WebP (quality ≈ 90) or PNG with alpha",
  `Under ${Math.round(GUIDE_POSE_MAX_BYTES / 1024)} KB per file`,
  `Feet on the ground line at ${Math.round(GUIDE_POSE_GROUND * 100)}% of the height, character centered`,
  "No shadow, sparkles or text: the studio animates those",
] as const;

/** The export rules for the animated loops. */
export const GUIDE_POSE_MOTION_SPEC = [
  "Animated WebP with a transparent background (not GIF: GIF has hard, jagged edges and banding)",
  "The same 1024×1280 canvas, centering and ground line as the still pose; the first frame matches it",
  "A seamless loop of 1–3 seconds at 12–15 fps",
  `Under ${Math.round(GUIDE_POSE_MOTION_MAX_BYTES / 1024)} KB per file; export at 512×640 if it is too large`,
  "Played at medium sizes and up; small sizes and reduced motion keep the still pose",
] as const;

/** Uploaded animated loops by pose; a missing loop is absent. */
export function guidePoseMotionUrls(branding: BrandingConfig): Partial<Record<GuidePose, string>> {
  const out: Partial<Record<GuidePose, string>> = {};
  for (const pose of GUIDE_POSES) {
    const url = branding[GUIDE_POSE_MOTION_SLOT[pose]]?.imageUrl;
    if (url) out[pose] = url;
  }
  return out;
}

/** Uploaded pose URLs by pose; a missing pose is absent. */
export function guidePoseUrls(branding: BrandingConfig): Partial<Record<GuidePose, string>> {
  const out: Partial<Record<GuidePose, string>> = {};
  for (const pose of GUIDE_POSES) {
    const url = branding[GUIDE_POSE_SLOT[pose]]?.imageUrl;
    if (url) out[pose] = url;
  }
  return out;
}

/** What the guide is doing while the studio works on something. */
export function poseForActivity(activity: GuideActivity | null | undefined): GuidePose {
  switch (activity?.id) {
    case "writingStory":
    case "revisingStory":
      return "writing";
    case "drawingPeople":
    case "drawingPages":
    case "preparingBook":
      return "drawing";
    case "understanding":
    case "readingStory":
    case "planningPages":
    case "estimating":
    case "startingBook":
      return "thinking";
    default:
      return "idle";
  }
}
