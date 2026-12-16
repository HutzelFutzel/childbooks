"use client";

/**
 * Every kind of change, played by the studio's own choreographer (./stage.ts)
 * on small sample pages and cards, with the skills that declare it. Nothing
 * here is drawn specially for the gallery: if a kind looks wrong here, it
 * looks wrong in the studio. A new skill appears under its kind by itself.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GenerationQuote } from "../../../core/billing/generationQuote";
import type { SparkPack } from "../../../core/config/sparks";
import { SparkPackPicker } from "../chat/SparkPackPicker";
import { CoversFirstOption, FrozenPagesNote } from "../chat/CoversFirst";
import { GuideIntl } from "../intl";
import { WorkingCard } from "../chat/WorkingCard";
import { StoryPolishPage, StoryStreamPage } from "../book/story/StoryStreamPage";
import { getBookLanguage } from "../../../core/config/bookLanguages";
import type { StreamStep } from "../../../state/storyStream";
import type { NormRect } from "../../../core/design";
import type { EditEvent } from "../../../core/guide/edit/events";
import { GUIDE_COMMAND_IDS, type GuideCommandId } from "../../../core/guide/agent/ids";
import { GUIDE_COMMANDS } from "../../../core/guide/agent/registry";
import { MOTION_DESCRIPTIONS, type EditMotionKind } from "../../../core/guide/agent/motion";
import { cn } from "../../lib/cn";
import { DURATION, EDIT_TONE } from "../motion";
import { capture, playEdits } from "./stage";
import { EditStage } from "./EditStage";
import { useEditStage } from "../../../state/editStage";
import { useProjectsStore } from "../../../state/projectsStore";
import { useSparksStore } from "../../../state/sparksStore";
import { DockSparks } from "../../layout/dock/DockSparks";
import { dockTrack } from "../../layout/chrome";
import { Button } from "../../components/Button";
import type { Project } from "../../../core/types";

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// --- a sample page, drawn on a canvas like the real ones ---------------------------

interface Scene {
  paper: string;
  art: string;
  text: { rect: NormRect; words: string; size: number; align: CanvasTextAlign };
  bubble?: NormRect;
}

const BASE: Scene = {
  paper: "#fbf6ec",
  art: "#c9b8f0",
  text: { rect: { x: 0.1, y: 0.68, w: 0.8, h: 0.12 }, words: "Maya ran down to the sea.", size: 15, align: "left" },
};

function draw(canvas: HTMLCanvasElement, scene: Scene): void {
  const ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = scene.paper;
  ctx.fillRect(0, 0, w, h);
  const art = ctx.createLinearGradient(0, 0, w, h * 0.6);
  art.addColorStop(0, scene.art);
  art.addColorStop(1, "#f5d0b5");
  ctx.fillStyle = art;
  ctx.beginPath();
  ctx.roundRect(w * 0.1, h * 0.08, w * 0.8, h * 0.52, 8);
  ctx.fill();
  const t = scene.text;
  ctx.fillStyle = "#24213a";
  ctx.font = `600 ${t.size}px ui-serif, Georgia, serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = t.align;
  const x = t.align === "center" ? (t.rect.x + t.rect.w / 2) * w : t.rect.x * w;
  ctx.fillText(t.words, x, (t.rect.y + t.rect.h / 2) * h, t.rect.w * w);
  if (scene.bubble) {
    const b = scene.bubble;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#24213a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(b.x * w, b.y * h, b.w * w, b.h * h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#24213a";
    ctx.font = `500 12px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.fillText("Look!", (b.x + b.w / 2) * w, (b.y + b.h / 2) * h);
  }
}

interface PageDemo {
  page: true;
  before: Scene;
  after: Scene;
  event: Omit<EditEvent, "id" | "source">;
}

interface DomDemo {
  page: false;
  event: Omit<EditEvent, "id" | "source">;
}

const TEXT_ID = "words";
const UNIT = "sample";

function textBox(before: Scene, after: Scene) {
  return [{ unit: UNIT, id: TEXT_ID, from: before.text.rect, to: after.text.rect }];
}

const bigger: Scene = { ...BASE, text: { ...BASE.text, size: 20, rect: { x: 0.1, y: 0.66, w: 0.8, h: 0.16 } } };
const moved: Scene = { ...BASE, text: { ...BASE.text, align: "center", rect: { x: 0.1, y: 0.84, w: 0.8, h: 0.1 } } };
const blue: Scene = { ...BASE, paper: "#e6f0fb" };
const rewritten: Scene = { ...BASE, text: { ...BASE.text, words: "Maya danced along the sea." } };
const withBubble: Scene = { ...BASE, bubble: { x: 0.58, y: 0.14, w: 0.26, h: 0.12 } };
const repainted: Scene = { ...BASE, art: "#9fd3c7" };

const DEMOS: Partial<Record<EditMotionKind, PageDemo | DomDemo>> = {
  property: { page: true, before: BASE, after: bigger, event: { kind: "property", part: "pageText", units: [UNIT], boxes: textBox(BASE, bigger) } },
  reflow: { page: true, before: BASE, after: moved, event: { kind: "reflow", part: "pageText", units: [UNIT], boxes: textBox(BASE, moved) } },
  surface: { page: true, before: BASE, after: blue, event: { kind: "surface", part: "paper", units: [UNIT], boxes: textBox(BASE, blue) } },
  words: { page: true, before: BASE, after: rewritten, event: { kind: "words", part: "pageWords", units: [UNIT], boxes: textBox(BASE, rewritten) } },
  element: {
    page: true,
    before: BASE,
    after: withBubble,
    event: { kind: "element", part: "elements", units: [UNIT], boxes: [{ unit: UNIT, id: "bubble", to: withBubble.bubble! }] },
  },
  picture: { page: true, before: BASE, after: repainted, event: { kind: "picture", part: "art", units: [UNIT] } },
  structure: { page: false, event: { kind: "structure", part: "cast", units: ["c3"] } },
  review: { page: false, event: { kind: "review", part: "story", units: [] } },
  fact: { page: false, event: { kind: "fact", part: "person", units: ["c1"] } },
  choice: { page: false, event: { kind: "choice", part: "style", units: [] } },
  rewind: { page: true, before: bigger, after: BASE, event: { kind: "rewind", part: "pageText", units: [UNIT], boxes: textBox(bigger, BASE) } },
};

const ORDER: EditMotionKind[] = [
  "property", "reflow", "surface", "words", "element", "structure", "picture", "review", "fact", "choice", "rewind", "navigate", "none",
];

function skillsOf(kind: EditMotionKind): { id: GuideCommandId; part?: string; why?: string }[] {
  return GUIDE_COMMAND_IDS.filter((id) => GUIDE_COMMANDS[id].motion.kind === kind).map((id) => {
    const motion = GUIDE_COMMANDS[id].motion;
    return { id, ...("part" in motion ? { part: motion.part } : {}), ...(motion.kind === "none" ? { why: motion.why } : {}) };
  });
}

// --- the gallery --------------------------------------------------------------------------

export function MotionGallery() {
  const [reduced, setReduced] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <main className="min-h-screen bg-canvas px-6 py-10 text-ink-900 sm:px-10">
      <header className="mx-auto mb-10 flex max-w-6xl flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Motion gallery</h1>
          <p className="mt-2 text-base leading-relaxed text-ink-600">
            Every change the guide can make to the book, played by the studio&apos;s own choreographer. Each one reads the
            same way: a violet sweep while the guide works, the change in the way of its kind, and a coral ring that holds
            for {DURATION.settle}s. Undo and redo play in violet. The language is <code>docs/MOTION.md</code>.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-ink-500">
            <Swatch color={EDIT_TONE.working} label="Working, rewind" />
            <Swatch color={EDIT_TONE.landed} label="Landed" />
            <span>
              fast {DURATION.fast}s · base {DURATION.base}s · slow {DURATION.slow}s · travel {DURATION.travel}s · settle{" "}
              {DURATION.settle}s
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} />
            Reduced motion
          </label>
          <button
            type="button"
            onClick={() => setRound((n) => n + 1)}
            className="rounded-full bg-ink-900 px-4 py-2 text-sm font-medium text-white hover:bg-ink-800"
          >
            Play all
          </button>
        </div>
      </header>
      <StudioPath reduced={reduced} />
      <WaitRow />
      <ShortRow />
      <SparksArrivingRow round={round} />
      <ThinkingRow round={round} />
      <PolishRow round={round} />
      <div className="mx-auto grid max-w-6xl gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {ORDER.map((kind, index) => (
          <KindCard key={kind} kind={kind} reduced={reduced} round={round} delay={index * DURATION.base} />
        ))}
      </div>
    </main>
  );
}

/**
 * The story's polish, after the first draft: the steps that work on it side by
 * side, each pill rising in as its step starts and taking its check when it
 * ends, as a real run sends them (the editor, the age check, every line, the
 * rhymes; one step skipped after a failure). Replays with "Play all".
 */
const POLISH_SCRIPT: { at: number; step: StreamStep["step"]; state: StreamStep["state"] }[] = [
  { at: 0, step: "critique", state: "running" },
  { at: 60, step: "review", state: "running" },
  { at: 120, step: "lineEdit", state: "running" },
  { at: 180, step: "verse", state: "running" },
  { at: 2200, step: "review", state: "done" },
  { at: 3400, step: "verse", state: "failed" },
  { at: 4600, step: "lineEdit", state: "done" },
  { at: 6200, step: "critique", state: "done" },
];

function PolishRow({ round }: { round: number }) {
  const [steps, setSteps] = useState<StreamStep[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setSteps([]);
    const timers = POLISH_SCRIPT.map(({ at, step, state }) =>
      setTimeout(
        () =>
          setSteps((prev) =>
            prev.some((s) => s.step === step) ? prev.map((s) => (s.step === step ? { step, state } : s)) : [...prev, { step, state }],
          ),
        at,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [round]);
  return (
    <section className="mx-auto mb-5 max-w-6xl rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <h2 className="font-display text-lg font-semibold">The story's polish</h2>
      <p className="mt-1 text-sm text-ink-600">
        After the first draft, the editor, the age check, every line and the rhymes work at the same time. Each step shows
        while it works and takes its check when it is done.
      </p>
      <GuideIntl>
        <div ref={scroller} className="mt-10 rounded-2xl bg-paper-50 pb-6 pt-10">
          <StoryPolishPage
            previous={"Pip the snail had a house on her back,\nand a very long way to the garden shack.\nShe counted the stones and she counted the trees,\nshe counted the ants and the bumblebees."}
            reason="critique"
            steps={steps}
            language={getBookLanguage("en-US")}
            scrollerRef={scroller}
          />
        </div>
      </GuideIntl>
    </section>
  );
}

const THOUGHTS = ["Picturing Pip's long way home", "Finding a rhyme for garden", "Shaping the turn at the gate"];

/** Before its first words, the writer's own line about what it is working on (English readers only). */
function ThinkingRow({ round }: { round: number }) {
  const [thought, setThought] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setThought("");
    const timers = THOUGHTS.map((line, i) => setTimeout(() => setThought(line), 400 + i * 2200));
    return () => timers.forEach(clearTimeout);
  }, [round]);
  return (
    <section className="mx-auto mb-5 max-w-6xl rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <h2 className="font-display text-lg font-semibold">The writer thinking</h2>
      <p className="mt-1 text-sm text-ink-600">
        A rhyming book can think for minutes before its first word. Until then, one line says what the writer is working on, from
        the model's own summary of its thinking.
      </p>
      <GuideIntl>
        <div ref={scroller} className="mt-6 rounded-2xl bg-paper-50 pb-2 pt-8">
          <StoryStreamPage text="" thought={thought} language={getBookLanguage("en-US")} scrollerRef={scroller} />
        </div>
      </GuideIntl>
    </section>
  );
}

/**
 * The chat's working card on a timed wait: just started, halfway, and past
 * nine in ten recent waits. The usual time is a stand-in for the recent waits
 * the studio reads.
 */
/** Short of Sparks for the book: have / needs / missing, the packs, and "Start with the cover". */
/**
 * Sparks arriving in the navbar: the real pill, full (library) and quiet
 * (inside a book), fed a fair-price refund through the wallet store the way a
 * ledger line would. Replays with "Play all".
 */
function SparksArrivingRow({ round }: { round: number }) {
  const fullRef = useRef<HTMLButtonElement>(null);
  const quietRef = useRef<HTMLButtonElement>(null);
  const play = useCallback(() => {
    const before = useSparksStore.getState().balance || 118;
    useSparksStore.setState({
      loading: false,
      // The balance can land before the ledger line; the pill starts from the line.
      balance: before + 327,
      arrivals: [
        {
          id: `gallery-${Date.now()}`,
          ids: ["gallery"],
          amount: 327,
          label: "Returned: “Hush at the Fence” cost less than estimated",
          balanceBefore: before,
          at: Date.now(),
          queuedAt: Date.now(),
        },
      ],
    });
  }, []);
  useEffect(() => {
    const t = setTimeout(play, 400);
    return () => clearTimeout(t);
  }, [round, play]);
  return (
    <section className="mx-auto mb-5 max-w-6xl rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Sparks arriving</h2>
        <Button variant="ghost" size="xs" onClick={play}>
          Play
        </Button>
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-2" data-gallery-sparks>
        <div className="flex items-center gap-3 rounded-2xl bg-canvas p-3">
          <span className="text-xs text-ink-500">Library</span>
          <span className={dockTrack}>
            <DockSparks quiet={false} open={false} low={false} triggerProps={{ ref: fullRef }} />
          </span>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-canvas p-3">
          <span className="text-xs text-ink-500">Inside a book</span>
          <span className={dockTrack}>
            <DockSparks quiet open={false} low={false} triggerProps={{ ref: quietRef }} />
          </span>
        </div>
      </div>
    </section>
  );
}

function ShortRow() {
  const [now] = useState(() => Date.now());
  const packs: SparkPack[] = [
    { id: "small", label: "Small", sparks: 100, bonusSparks: 0, prices: { EUR: 2.99 }, active: true, sortOrder: 0 },
    { id: "medium", label: "Medium", sparks: 300, bonusSparks: 30, prices: { EUR: 7.99 }, active: true, sortOrder: 1 },
    { id: "large", label: "Large", sparks: 800, bonusSparks: 120, prices: { EUR: 17.99 }, active: true, sortOrder: 2 },
  ];
  const quote: GenerationQuote = {
    id: "sample",
    projectId: "sample",
    purpose: "book",
    tier: "standard" as GenerationQuote["tier"],
    configRevision: "r",
    units: [
      { id: "leo", action: "anchorImage", kind: "fresh" },
      { id: "cover-front", action: "coverIllustration", kind: "fresh" },
      { id: "cover-back", action: "coverIllustration", kind: "fresh" },
      ...Array.from({ length: 24 }, (_, i) => ({ id: `s${i}`, action: "pageIllustration" as const, kind: "fresh" as const })),
    ],
    byKey: { anchorImage: 25, coverIllustration: 35, pageIllustration: 16 },
    maximumSparks: 25 + 70 + 24 * 16,
    balanceBefore: 405,
    balanceAfter: 405 - 479,
    issuedAt: now,
    expiresAt: now + 30 * 60_000,
  };
  return (
    <section className="mx-auto mb-5 max-w-6xl rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <h2 className="font-display text-lg font-semibold">Short of Sparks</h2>
      <GuideIntl>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-2xl bg-canvas p-3">
            <SparkPackPicker packs={packs} currency="EUR" needed={quote.maximumSparks - 405} balance={405} cost={quote.maximumSparks} perPicture={16} busy={false} onBuy={() => {}} />
            <CoversFirstOption quote={quote} balance={405} starting={false} onStart={() => {}} />
          </div>
          <div className="flex flex-col gap-3 rounded-2xl bg-canvas p-3">
            {/* Enough for the whole book: the cover first is still offered, under the button. */}
            <CoversFirstOption alongside quote={quote} balance={600} starting={false} onStart={() => {}} />
            <FrozenPagesNote pages={24} sparks={384} until={now + 12 * 60 * 60_000} />
          </div>
        </div>
      </GuideIntl>
    </section>
  );
}

function WaitRow() {
  const [now] = useState(() => Date.now());
  const estimate = { typicalMs: 150_000, upperMs: 210_000 };
  const waits = [
    { label: "Just asked", since: now },
    { label: "Halfway", since: now - 75_000 },
    { label: "Longer than usual", since: now - 215_000 },
  ];
  return (
    <section className="mx-auto mb-5 max-w-6xl rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <h2 className="font-display text-lg font-semibold">Waits</h2>
      <p className="mt-1 text-sm text-ink-600">
        Planning the pages, usually 2 min 30 s here. The line fills towards the usual time and never ends while the work runs.
      </p>
      <GuideIntl>
        <div className="mt-4 grid gap-5 sm:grid-cols-3">
          {waits.map((wait) => (
            <div key={wait.label} className="rounded-2xl bg-canvas p-3">
              <p className="mb-2 text-xs font-medium text-ink-500">{wait.label}</p>
              <WorkingCard activity={{ id: "planningPages", waits: ["screenplay"], since: wait.since }} estimate={estimate} />
            </div>
          ))}
        </div>
      </GuideIntl>
    </section>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

function KindCard({ kind, reduced, round, delay }: { kind: EditMotionKind; reduced: boolean; round: number; delay: number }) {
  const demo = DEMOS[kind];
  const skills = skillsOf(kind);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useRef<gsap.core.Timeline | null>(null);
  const [after, setAfter] = useState(false);

  useLayoutEffect(() => {
    if (demo?.page && canvas.current) draw(canvas.current, after ? demo.after : demo.before);
  }, [after, demo]);

  const play = useCallback(async () => {
    if (!demo || !root.current || !layer.current) return;
    running.current?.progress(1);
    setAfter(false);
    await frame();
    await frame();
    const snapshot = capture(root.current);
    setAfter(true);
    await frame();
    await frame();
    running.current = playEdits(root.current, layer.current, [{ ...demo.event, id: `${kind}-${Date.now()}`, source: { undo: true } }], {
      snapshot,
      direction: kind === "rewind" ? "rewind" : "forward",
      reduced,
    });
  }, [demo, kind, reduced]);

  useEffect(() => {
    if (round === 0) return;
    const timer = window.setTimeout(() => void play(), delay * 1000);
    return () => window.clearTimeout(timer);
    // Only when "Play all" is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-soft ring-1 ring-ink-900/5">
      <div ref={root} className="relative flex h-64 items-center justify-center bg-paper-200">
        {demo?.page && (
          <div data-edit-page={UNIT} className="relative h-[13.5rem] w-[10rem] shadow-[0_10px_24px_-14px_rgb(20_22_58/0.45)]">
            <canvas ref={canvas} className="absolute inset-0 size-full" />
          </div>
        )}
        {demo && !demo.page && <DomSample kind={kind} after={after} />}
        {!demo && (
          <p className="max-w-[16rem] px-4 text-center text-sm text-ink-500">
            {kind === "navigate" ? "Played by the book itself: the page turn or the tab change." : "Nothing on the book moves."}
          </p>
        )}
        <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">{kind}</h2>
          {demo && (
            <button
              type="button"
              onClick={() => void play()}
              className="rounded-full px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-900/10 hover:bg-ink-50"
            >
              Play
            </button>
          )}
        </div>
        <p className="text-sm leading-relaxed text-ink-600">{MOTION_DESCRIPTIONS[kind]}</p>
        <ul className="mt-1 flex flex-wrap gap-1">
          {skills.map((s) => (
            <li
              key={s.id}
              title={s.why}
              className="rounded-md bg-ink-50 px-1.5 py-0.5 font-mono text-xs text-ink-600"
            >
              {s.id}
              {s.part ? <span className="text-ink-400"> · {s.part}</span> : null}
            </li>
          ))}
          {skills.length === 0 && <li className="text-xs text-ink-400">Facts the guide hears use it.</li>}
        </ul>
      </div>
    </section>
  );
}

/** Cards like the studio's, hooked the same way (`data-edit`). */
function DomSample({ kind, after }: { kind: EditMotionKind; after: boolean }) {
  if (kind === "structure") {
    const order = after ? ["c1", "c3", "c2", "c4"] : ["c1", "c2", "c3", "c4"];
    return (
      <ul className="flex gap-2">
        {order.map((id) => (
          <li
            key={id}
            data-edit={`${id}:cast`}
            className={cn("flex h-24 w-16 items-end justify-center rounded-xl bg-white pb-2 text-xs text-ink-600 shadow-soft ring-1 ring-ink-900/5")}
          >
            {id === "c3" ? "Leo" : id === "c1" ? "Maya" : id === "c2" ? "Grandpa" : "Bo"}
          </li>
        ))}
      </ul>
    );
  }
  if (kind === "fact") {
    return (
      <div data-edit="c1:person" className="w-48 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
        <p className="font-display text-base font-semibold">Maya</p>
        <p className="text-sm text-ink-600">Age {after ? 6 : 5} · the hero</p>
      </div>
    );
  }
  if (kind === "choice") {
    return (
      <div className="flex gap-2">
        {["Watercolor", "Crayon", "Paper cut"].map((name, i) => {
          const selected = after ? i === 1 : i === 0;
          return (
            <div
              key={name}
              data-edit={selected ? "*:style" : undefined}
              className={cn("flex h-24 w-20 items-end justify-center rounded-xl bg-white pb-2 text-xs text-ink-600 ring-1", selected ? "ring-2 ring-ink-900" : "ring-ink-900/5")}
            >
              {name}
            </div>
          );
        })}
      </div>
    );
  }
  // review
  return (
    <div data-edit="*:story" className="w-56 rounded-2xl bg-paper-50 p-4 font-serif text-sm leading-relaxed text-ink-700 shadow-soft ring-1 ring-ink-900/5">
      {after ? "Maya woke before the sun and tiptoed to the shore." : "Maya woke up early and went to the beach."}
    </div>
  );
}

// --- through the studio's own path -----------------------------------------------------------

const GALLERY_BOOK = "motion-gallery";
const SAVE_MS = 400;
/** How long the guide may think between the message and the write. */
const THINK_MS = 2500;

const sceneOf = (state: ReturnType<typeof useProjectsStore.getState>) =>
  (state.projects.find((p) => p.id === GALLERY_BOOK)?.design as unknown as { scene?: Scene } | undefined)?.scene;

/**
 * A write as the studio makes it: the picture is asked for, the guide may think, the book changes in the store (and redraws
 * at once), the write is saved, and only then is the play queued. The page must never show the new
 * state before its change plays.
 */
function StudioPath({ reduced }: { reduced: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useProjectsStore(sceneOf);
  const [step, setStep] = useState(0);

  useEffect(() => {
    useProjectsStore.setState({
      projects: [{ id: GALLERY_BOOK, design: { scene: BASE } } as unknown as Project],
      currentId: GALLERY_BOOK,
    });
  }, []);
  useLayoutEffect(() => {
    if (canvas.current && scene) draw(canvas.current, scene);
  }, [scene]);

  const write = async (kind: "align" | "paper", thinkMs = 0) => {
    useEditStage.getState().capture();
    // The guide reads the message first: the write can come seconds after the picture was asked for.
    if (thinkMs > 0) await new Promise((resolve) => window.setTimeout(resolve, thinkMs));
    const before = sceneOf(useProjectsStore.getState()) ?? BASE;
    const after: Scene =
      kind === "align"
        ? { ...before, text: { ...before.text, align: before.text.align === "center" ? "left" : "center" } }
        : { ...before, paper: before.paper === "#1d1b26" ? BASE.paper : "#1d1b26" };
    useProjectsStore.setState({ projects: [{ id: GALLERY_BOOK, design: { scene: after } } as unknown as Project] });
    await new Promise((resolve) => window.setTimeout(resolve, SAVE_MS));
    const boxes = [{ unit: UNIT, id: TEXT_ID, from: before.text.rect, to: after.text.rect }];
    useEditStage.getState().play([
      kind === "align"
        ? { id: `a${step}`, kind: "reflow", part: "pageText", units: [UNIT], boxes, source: { skill: "setTextAlign" } }
        : { id: `p${step}`, kind: "surface", part: "paper", units: [UNIT], boxes, source: { skill: "setPageColor" } },
    ]);
    setStep((n) => n + 1);
  };

  return (
    <section className="mx-auto mb-5 flex max-w-6xl flex-wrap items-center gap-6 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-900/5">
      <div data-reduced={reduced} className="relative flex h-64 w-72 items-center justify-center bg-paper-200">
        <div data-edit-page={UNIT} className="relative h-[13.5rem] w-[10rem]">
          <canvas ref={canvas} data-studio-path className="absolute inset-0 size-full" />
        </div>
        <EditStage />
      </div>
      <div className="flex max-w-md flex-col gap-2">
        <h2 className="font-display text-lg font-semibold">Through the studio</h2>
        <p className="text-sm leading-relaxed text-ink-600">
          The book changes in the store and redraws at once (after the guide thinks, for the last one); the write is
          saved ({SAVE_MS}ms); only then is the play queued. The new page must never show before its change plays.
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void write("align")} className="rounded-full px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-900/10 hover:bg-ink-50">
            Align the text
          </button>
          <button type="button" onClick={() => void write("paper")} className="rounded-full px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-900/10 hover:bg-ink-50">
            Paper color
          </button>
          <button type="button" onClick={() => void write("paper", THINK_MS)} className="rounded-full px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-ink-900/10 hover:bg-ink-50">
            Paper color, after thinking
          </button>
        </div>
      </div>
    </section>
  );
}
