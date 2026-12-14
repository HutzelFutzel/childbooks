/**
 * Writes books-frontend/src/core/book/glyphWidths.ts: the average glyph width
 * (in ems) of every book font, read from the font files themselves.
 *
 * The page plan estimates how many lines a page's words take before anything
 * is laid out (on the server, without a canvas). One width per font, over a
 * sample of running story text in the book languages, is within a few per cent
 * of a real measurement; a guess for all fonts was 40% off.
 *
 *   node scripts/gen-glyph-widths.mjs
 */
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const fontkit = require(join(root, "node_modules/@pdf-lib/fontkit"));

// Running story text, quotes and punctuation included, in several book languages.
const SAMPLE = [
  "Three-year-old Zoe knew the squeaky spot in the hallway. “I’ll try a hop,” she said. Hop, hop, THUMP! Her fuzzy toes bounced, but the board didn’t squeak.",
  "Die dreijährige Zoe kannte die quietschende Stelle im Flur genau. „Ich probiere einen Hüpfer“, sagte sie. Ihre flauschigen Zehenspitzen federten.",
  "Le petit lapin regardait la lune. « Bonne nuit », dit-il doucement, et il ferma les yeux près de sa maman.",
  "El pequeño conejo miró la luna. —Buenas noches —dijo suavemente, y cerró los ojos junto a su mamá.",
].join(" ");

const src = readFileSync(join(root, "books-frontend/src/ui/typography/fonts.ts"), "utf8");
const fonts = [...src.matchAll(/\{ id: "([^"]+)", family: "([^"]+)"/g)].map((m) => ({ id: m[1], family: m[2] }));

const out = {};
for (const { id, family } of fonts) {
  const dir = join(root, "node_modules/@fontsource", id, "files");
  if (!existsSync(dir)) continue;
  const files = readdirSync(dir);
  const candidates = [
    files.find((f) => /-latin-400-normal\.woff$/.test(f)),
    files.find((f) => /-latin-ext-400-normal\.woff$/.test(f)),
    files.find((f) => /-latin-400-normal\.woff2$/.test(f)),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const font = fontkit.create(readFileSync(join(dir, file)));
      let width = 0;
      let count = 0;
      for (const ch of SAMPLE) {
        const glyph = font.glyphForCodePoint(ch.codePointAt(0));
        if (!glyph || glyph.id === 0) continue;
        width += glyph.advanceWidth;
        count++;
      }
      if (count > SAMPLE.length * 0.9) {
        out[family] = Math.round((width / count / font.unitsPerEm) * 1000) / 1000;
        break;
      }
    } catch {
      // Try the next file of this font.
    }
  }
}

const lines = Object.entries(out)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([family, em]) => `  ${JSON.stringify(family)}: ${em},`);
writeFileSync(
  join(root, "books-frontend/src/core/book/glyphWidths.ts"),
  `/**
 * Average glyph width of each book font, in ems, over running story text.
 * Generated from the font files by scripts/gen-glyph-widths.mjs; do not edit.
 */
export const GLYPH_WIDTH_EM: Readonly<Record<string, number>> = {
${lines.join("\n")}
};
`,
);
console.log(`${Object.keys(out).length} of ${fonts.length} fonts measured`);
const missing = fonts.filter((f) => !(f.family in out)).map((f) => f.family);
if (missing.length) console.log("not measured:", missing.join(", "));
