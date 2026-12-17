/**
 * The owner's ratings: a rating page per run, importing what was rated, and
 * how well the critic agrees with the owner.
 *
 * The page is one self-contained HTML file (pictures inlined) that opens from
 * disk anywhere. It is blind: the critic's scores are not on it. Ratings are
 * kept in the browser as they are given and exported with one button as
 * `ratings.json`; `--import-ratings` appends them to `ratings.jsonl` (committed,
 * text only). A rating names its run, story, page label and the picture's hash,
 * so it stays valid when the critic is rerun on the same pictures.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { BOOK_CRITERIA, BOOK_CRITERION_IDS, DEFECT_KINDS, SPREAD_CRITERIA, SPREAD_CRITERION_IDS, type BookVerdict, type SpreadVerdict } from "./critic";

export const imageHash = (png: Buffer) => createHash("sha256").update(png).digest("hex").slice(0, 16);

export interface RatedSpread {
  story: string;
  label: string;
  imageHash: string;
  scores: Partial<Record<string, number>>;
  defects: string[];
  note: string;
}
export interface RatedBook {
  story: string;
  imageHash: string;
  scores: Partial<Record<string, number>>;
  note: string;
}
export interface RatingFile {
  runId: string;
  at: string;
  spreads: RatedSpread[];
  books: RatedBook[];
}

// ── Choosing what to rate ────────────────────────────────────────────────────

export interface RateableSpread {
  story: string;
  label: string;
  png: Buffer;
  verdict?: SpreadVerdict;
}
export interface RateableBook {
  story: string;
  contactSheet: Buffer;
  verdict?: BookVerdict;
}

const spreadMean = (v?: SpreadVerdict) => (v ? SPREAD_CRITERION_IDS.reduce((a, id) => a + v[id].score, 0) / SPREAD_CRITERION_IDS.length : 3);

/**
 * About twenty spreads: per book the one the critic liked least and the one it
 * liked most (where it is surest), then the rest from the middle, where it is
 * least sure, round-robin over the books.
 */
export function chooseSpreads(spreads: RateableSpread[], count = 20): RateableSpread[] {
  const byStory = new Map<string, RateableSpread[]>();
  for (const s of spreads) byStory.set(s.story, [...(byStory.get(s.story) ?? []), s]);
  const chosen: RateableSpread[] = [];
  const take = (s?: RateableSpread) => s && !chosen.includes(s) && chosen.length < count && chosen.push(s);
  const sorted = [...byStory.values()].map((list) => [...list].sort((a, b) => spreadMean(a.verdict) - spreadMean(b.verdict)));
  for (const list of sorted) take(list[0]);
  for (const list of sorted) take(list[list.length - 1]);
  for (let round = 0; chosen.length < count && round < 50; round++) {
    let added = false;
    for (const list of sorted) {
      const middle = list.filter((s) => !chosen.includes(s));
      const s = middle[Math.floor(middle.length / 2)];
      if (s) {
        take(s);
        added = true;
      }
    }
    if (!added) break;
  }
  return chosen;
}

// ── The page ─────────────────────────────────────────────────────────────────

const toJpegDataUrl = async (png: Buffer, edge: number) =>
  `data:image/jpeg;base64,${(await sharp(png).resize(edge, edge, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()).toString("base64")}`;

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function ratingPage(runId: string, spreads: RateableSpread[], books: RateableBook[]): Promise<string> {
  const items = [
    ...(await Promise.all(
      spreads.map(async (s) => ({
        kind: "spread" as const,
        story: s.story,
        label: s.label,
        hash: imageHash(s.png),
        src: await toJpegDataUrl(s.png, 1400),
      })),
    )),
    ...(await Promise.all(
      books.map(async (b) => ({
        kind: "book" as const,
        story: b.story,
        label: "whole book",
        hash: imageHash(b.contactSheet),
        src: await toJpegDataUrl(b.contactSheet, 2400),
      })),
    )),
  ];
  const criteria = {
    spread: SPREAD_CRITERION_IDS.map((id) => ({ id, help: SPREAD_CRITERIA[id] })),
    book: BOOK_CRITERION_IDS.map((id) => ({ id, help: BOOK_CRITERIA[id] })),
  };
  const data = JSON.stringify({ runId, items: items.map(({ src: _src, ...rest }) => rest), criteria, defects: DEFECT_KINDS });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rate ${esc(runId)}</title>
<style>
  body { font: 16px/1.45 system-ui, sans-serif; margin: 0; background: #f4f1ea; color: #222; }
  header { position: sticky; top: 0; background: #fff; padding: 10px 16px; display: flex; gap: 12px; align-items: center; border-bottom: 1px solid #ddd; z-index: 1; }
  header .grow { flex: 1; }
  button { font: inherit; padding: 8px 14px; border-radius: 10px; border: 1px solid #bbb; background: #fff; cursor: pointer; min-height: 44px; }
  button.on { background: #222; color: #fff; border-color: #222; }
  main { max-width: 1500px; margin: 0 auto; padding: 16px; }
  img { width: 100%; height: auto; border-radius: 6px; box-shadow: 0 2px 10px #0002; background: #fff; }
  .crit { margin: 14px 0; }
  .crit .name { font-weight: 600; }
  .crit .help { font-size: 13px; color: #666; margin: 2px 0 6px; }
  .tags label { display: inline-block; margin: 4px 10px 4px 0; font-size: 14px; }
  textarea { width: 100%; min-height: 60px; font: inherit; }
  .nav { display: flex; gap: 10px; margin: 18px 0; }
</style></head><body>
<header><strong>Rate: ${esc(runId)}</strong><span id="pos"></span><span class="grow"></span><button id="export">Export ratings</button></header>
<main><div id="view"></div></main>
<script>
const DATA = ${data};
const SRC = ${JSON.stringify(items.map((i) => i.src))};
const KEY = "book-eval-ratings:" + DATA.runId;
const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
let at = 0;
function save() { localStorage.setItem(KEY, JSON.stringify(saved)); }
function render() {
  const it = DATA.items[at];
  const r = saved[at] || (saved[at] = { scores: {}, defects: [], note: "" });
  const crits = it.kind === "spread" ? DATA.criteria.spread : DATA.criteria.book;
  document.getElementById("pos").textContent = (at + 1) + " / " + DATA.items.length + " · " + it.story + " · " + it.label;
  const v = document.getElementById("view");
  v.innerHTML = "";
  const img = document.createElement("img"); img.src = SRC[at]; img.alt = it.story + " " + it.label; v.appendChild(img);
  for (const c of crits) {
    const box = document.createElement("div"); box.className = "crit";
    box.innerHTML = '<div class="name">' + c.id + '</div><div class="help">' + c.help + '</div>';
    for (let n = 1; n <= 5; n++) {
      const b = document.createElement("button"); b.textContent = n;
      if (r.scores[c.id] === n) b.className = "on";
      b.onclick = () => { r.scores[c.id] = n; save(); render(); };
      box.appendChild(b); box.append(" ");
    }
    v.appendChild(box);
  }
  if (it.kind === "spread") {
    const tags = document.createElement("div"); tags.className = "tags";
    for (const d of DATA.defects) {
      const l = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox";
      cb.checked = r.defects.includes(d);
      cb.onchange = () => { r.defects = cb.checked ? [...r.defects, d] : r.defects.filter((x) => x !== d); save(); };
      l.appendChild(cb); l.append(" " + d); tags.appendChild(l);
    }
    v.appendChild(tags);
  }
  const ta = document.createElement("textarea"); ta.placeholder = "Note (optional)"; ta.value = r.note;
  ta.oninput = () => { r.note = ta.value; save(); }; v.appendChild(ta);
  const nav = document.createElement("div"); nav.className = "nav";
  const prev = document.createElement("button"); prev.textContent = "← Back"; prev.disabled = at === 0; prev.onclick = () => { at--; render(); scrollTo(0, 0); };
  const next = document.createElement("button"); next.textContent = "Next →"; next.disabled = at === DATA.items.length - 1; next.onclick = () => { at++; render(); scrollTo(0, 0); };
  nav.append(prev, next); v.appendChild(nav);
}
document.getElementById("export").onclick = () => {
  const out = { runId: DATA.runId, at: new Date().toISOString(), spreads: [], books: [] };
  DATA.items.forEach((it, i) => {
    const r = saved[i]; if (!r || !Object.keys(r.scores).length) return;
    if (it.kind === "spread") out.spreads.push({ story: it.story, label: it.label, imageHash: it.hash, scores: r.scores, defects: r.defects, note: r.note });
    else out.books.push({ story: it.story, imageHash: it.hash, scores: r.scores, note: r.note });
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
  a.download = "ratings-" + DATA.runId + ".json"; a.click();
};
render();
</script></body></html>`;
}

// ── Import and calibration ───────────────────────────────────────────────────

export function importRatings(file: string, ledger: string): RatingFile {
  const ratings = JSON.parse(readFileSync(file, "utf8")) as RatingFile;
  if (!ratings.runId || !Array.isArray(ratings.spreads) || !Array.isArray(ratings.books)) throw new Error(`${file} is not a ratings export.`);
  appendFileSync(ledger, `${JSON.stringify(ratings)}\n`);
  return ratings;
}

export function readLedger(ledger: string): RatingFile[] {
  if (!existsSync(ledger)) return [];
  return readFileSync(ledger, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RatingFile);
}

/** Spearman rank correlation, with ties given their average rank. */
export function spearman(xs: number[], ys: number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const rank = (v: number[]) => {
    const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(v.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
      for (let k = i; k <= j; k++) r[order[k]![1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    num += (rx[i]! - mx) * (ry[i]! - my);
    dx += (rx[i]! - mx) ** 2;
    dy += (ry[i]! - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

export interface Agreement {
  criterion: string;
  pairs: number;
  /** Rank correlation between the owner and the critic, -1..1. */
  correlation: number | null;
  /** Mean of critic minus owner: above 0, the critic is kinder. */
  bias: number | null;
  /** True when there are enough pairs and the correlation is below the threshold. */
  uncalibrated: boolean;
}

export const CALIBRATION_MIN_PAIRS = 8;
export const CALIBRATION_MIN_CORRELATION = 0.4;

/**
 * How the critic's scores line up with the owner's, criterion by criterion.
 * `critic` maps a picture hash to its verdict's scores.
 */
export function agreement(ratings: RatingFile[], critic: Map<string, Record<string, number>>): Agreement[] {
  const rows = new Map<string, { owner: number[]; critic: number[] }>();
  for (const file of ratings) {
    for (const item of [...file.spreads, ...file.books]) {
      const theirs = critic.get(item.imageHash);
      if (!theirs) continue;
      for (const [criterion, mine] of Object.entries(item.scores)) {
        const c = theirs[criterion];
        if (typeof mine !== "number" || typeof c !== "number") continue;
        const row = rows.get(criterion) ?? { owner: [], critic: [] };
        row.owner.push(mine);
        row.critic.push(c);
        rows.set(criterion, row);
      }
    }
  }
  return [...rows.entries()].map(([criterion, row]) => {
    const correlation = spearman(row.owner, row.critic);
    const bias = row.owner.length ? row.critic.reduce((a, c, i) => a + c - row.owner[i]!, 0) / row.owner.length : null;
    return {
      criterion,
      pairs: row.owner.length,
      correlation,
      bias,
      uncalibrated: row.owner.length >= CALIBRATION_MIN_PAIRS && (correlation ?? 0) < CALIBRATION_MIN_CORRELATION,
    };
  });
}
