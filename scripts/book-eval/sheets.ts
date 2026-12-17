/**
 * Thumbnails and the contact sheet of a book.
 *
 * A thumbnail is one printed page or spread, scaled to fit `THUMB_EDGE` on its
 * long edge: big enough for the critic to read the words, small enough to
 * send twenty of in a run. The contact sheet lays a whole book out in reading
 * order (cover first, then each spread), labelled with its pages and with the
 * page turns marked, so the critic and the owner see the book as a reader
 * meets it.
 */
import sharp from "sharp";

export const THUMB_EDGE = 800;

export interface Capture {
  /** "front cover", "page 1", "pages 2–3". */
  label: string;
  png: Buffer;
  /** True when a page turn follows this capture. */
  turnAfter?: boolean;
}

export async function thumbnail(png: Buffer, edge = THUMB_EDGE): Promise<Buffer> {
  return sharp(png).resize(edge, edge, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * One image of the whole book. Every capture is scaled to the same height so
 * single pages and spreads keep their shapes; rows wrap at `width`.
 */
export async function contactSheet(captures: Capture[], opts: { width?: number; rowHeight?: number; title?: string } = {}): Promise<Buffer> {
  const width = opts.width ?? 2400;
  const rowHeight = opts.rowHeight ?? 360;
  const gap = 24;
  const labelHeight = 34;
  const titleHeight = opts.title ? 56 : 0;

  const scaled = await Promise.all(
    captures.map(async (c) => {
      const img = sharp(c.png).resize({ height: rowHeight });
      const buf = await img.png().toBuffer();
      const meta = await sharp(buf).metadata();
      return { ...c, buf, w: Math.min(meta.width ?? rowHeight, width - 2 * gap), h: meta.height ?? rowHeight };
    }),
  );

  // Lay out left to right, wrapping.
  const placed: { x: number; y: number; item: (typeof scaled)[number] }[] = [];
  let x = gap;
  let y = gap + titleHeight;
  for (const item of scaled) {
    if (x + item.w > width - gap && x > gap) {
      x = gap;
      y += rowHeight + labelHeight + gap;
    }
    placed.push({ x, y, item });
    x += item.w + gap;
  }
  const height = y + rowHeight + labelHeight + gap;

  const labels = placed
    .map(({ x, y, item }) => {
      const text = `${escapeXml(item.label)}${item.turnAfter ? "  ▸ turn" : ""}`;
      return `<text x="${x}" y="${y + rowHeight + 26}" font-family="Helvetica, Arial, sans-serif" font-size="22" fill="#333">${text}</text>`;
    })
    .join("");
  const title = opts.title
    ? `<text x="${gap}" y="40" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="bold" fill="#111">${escapeXml(opts.title)}</text>`
    : "";
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${title}${labels}</svg>`);

  return sharp({ create: { width, height, channels: 3, background: "#f4f1ea" } })
    .composite([
      ...placed.map(({ x, y, item }) => ({ input: item.buf, left: x, top: y })),
      { input: overlay, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

/**
 * Captures in reading order, labelled by their pages. Page 1 is a right-hand
 * page, so a turn follows every odd page; a spread ends on an odd page.
 */
export function labelPages(pages: { pageNumbers: number[]; png: Buffer }[], cover?: Buffer, back?: Buffer): Capture[] {
  const out: Capture[] = [];
  if (cover) out.push({ label: "front cover", png: cover, turnAfter: true });
  for (const p of pages) {
    const nums = p.pageNumbers;
    const last = nums[nums.length - 1] ?? 0;
    out.push({ label: nums.length > 1 ? `pages ${nums[0]}–${last}` : `page ${nums[0]}`, png: p.png, turnAfter: last % 2 === 1 });
  }
  if (back) out.push({ label: "back cover", png: back });
  return out;
}
