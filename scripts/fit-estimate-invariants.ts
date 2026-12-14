/**
 * The page plan's estimate of how much a page holds (`pageRoom.ts`) is never
 * more hopeful than the editor's real layout. If the estimate says a page's
 * words fit, the editor lays them out without running past their box.
 *
 * Why it matters: the chat, the Create card and the Story tab all read one
 * verdict (`bookFit`). Before the pages are laid out it comes from the
 * estimate, after from the real boxes. If the estimate could say "fits" where
 * the real boxes overflow, a book would be called ready and then show full
 * pages. The other way round (the estimate a little cautious) only means a
 * warning that quietly goes away.
 *
 * Measured with the editor's own text layout (`ui/design/textFit.ts`) on a
 * canvas stand-in that reads every glyph's width from the real Itim font file.
 * Pages: "Squeak Underfoot" in English and German, at three sizes.
 */
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TextBox } from "../books-frontend/src/core/design";
import { createDefaultConfig, type Project } from "../books-frontend/src/core/types";
import { pageTextLines, pageTextRoom } from "../books-frontend/src/core/book/pageRoom";
import { planPageLayout } from "../books-frontend/src/core/book/pageLayout";
import { createDefaultLayoutsConfig, resolveTextWidth } from "../books-frontend/src/core/config/layouts";
import { fitBoxHeightPct } from "../books-frontend/src/ui/design/textFit";

// --- A canvas that measures with the real Itim font -------------------------

let root = process.cwd();
while (!readdirSync(root).includes("node_modules") && dirname(root) !== root) root = dirname(root);
const require = createRequire(join(root, "package.json"));
const fontkit = require("@pdf-lib/fontkit");
const fontDir = join(root, "node_modules/@fontsource/itim/files");
const fonts = ["itim-latin-400-normal.woff", "itim-latin-ext-400-normal.woff"].map((file) => fontkit.create(readFileSync(join(fontDir, file))));
const advance = (ch: string): number => {
  for (const font of fonts) {
    const glyph = font.glyphForCodePoint(ch.codePointAt(0)!);
    if (glyph && glyph.id !== 0) return glyph.advanceWidth / font.unitsPerEm;
  }
  return 0.5;
};
const measuring = {
  font: "16px Itim",
  measureText(text: string) {
    const px = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 16);
    let em = 0;
    for (const ch of text) em += advance(ch);
    return { width: em * px };
  },
};
(globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => measuring }) };

// --- The book ----------------------------------------------------------------

const PAGES: [string[], string[]][] = [
  [
    ["Three-year-old Zoe knew the squeaky spot in the hallway. It was the floorboard beside the star sticker.", "Every morning, Zoe gave it a press. “Squeak!” sang the board.", "She pressed the board with one foot, then the other. “Squeak, squeak!”"],
    ["Die dreijährige Zoe kannte die quietschende Stelle im Flur genau. Es war die Diele neben dem Sternaufkleber.", "Jeden Morgen drückte Zoe einmal darauf. „Quietsch!“, sang die Diele.", "Sie drückte mit dem einen Fuß auf die Diele, dann mit dem anderen. „Quietsch, quietsch!“"],
  ],
  [
    ["Zoe grinned. She liked to hear the little song before breakfast.", "One morning, a new pair of slippers waited by Zoe’s bed. They had fuzzy toes and soft, thick soles."],
    ["Zoe grinste. Sie hörte das kleine Lied vor dem Frühstück gern.", "Eines Morgens wartete ein neues Paar Hausschuhe an Zoes Bett. Sie hatten flauschige Spitzen und weiche, dicke Sohlen."],
  ],
  [
    ["That was just her breath.", "“I’ll try a hop,” she said. Hop, hop, THUMP!", "Her fuzzy toes bounced, but the board didn’t squeak. Zoe sat down beside it.", "“Squeak, are you there?” She tapped the board with one slippered foot."],
    ["Das war nur ihr Atem.", "„Ich probiere einen Hüpfer“, sagte sie. Hüpf, hüpf, BUMS!", "Ihre flauschigen Zehenspitzen federten, aber die Diele quietschte nicht. Zoe setzte sich daneben.", "„Quietsch, bist du da?“ Sie tippte mit einem Fuß im Hausschuh auf die Diele."],
  ],
  [
    ["Tap, tap, thump. Zoe turned her foot sideways and tapped with its fuzzy toe. Still no squeak."],
    ["Tipp, tipp, bums. Zoe drehte den Fuß zur Seite und tippte mit der flauschigen Spitze. Immer noch kein Quietschen."],
  ],
  [
    ["She leaned close to the crack beside the board. “Squeak, are you hiding?” she whispered. Then she gave the board one more tap."],
    ["Sie beugte sich dicht zur Ritze neben der Diele. „Quietsch, versteckst du dich?“, flüsterte sie. Dann tippte sie noch einmal gegen die Diele."],
  ],
  [["Her slipper brushed a dust bunny right across the floor."], ["Ihr Hausschuh fegte eine Staubflocke quer über den Boden."]],
  [
    ["She pressed her thumb into the thick sole. Squish! It sprang back. “Maybe you’re too soft to make it squeak,” she told her slipper.", "She tugged and tugged."],
    ["Sie drückte den Daumen in die dicke Sohle. Knautsch! Sie federte zurück. „Vielleicht bist du zu weich zum Quietschen“, sagte sie zu ihrem Hausschuh.", "Sie zog und zog."],
  ],
  [["“Squeak!”", "“There you are!” said Zoe. She pressed again. “Squeak!”"], ["„Quietsch!“", "„Da bist du ja!“, sagte Zoe. Sie drückte noch einmal. „Quietsch!“"]],
  [["Squeak, thump. Squeak, thump.", "Faster went her feet. Faster went the sound. Squeak, thump, squeak, thump!"], ["Quietsch, bums. Quietsch, bums.", "Schneller gingen ihre Füße. Schneller ging das Geräusch. Quietsch, bums, quietsch, bums!"]],
];

const config = {
  ...createDefaultConfig(),
  productSku: "0850X0850FCPRECW080CW444GXX",
  bookSize: "square" as const,
  layoutId: "split-stack",
  compositionMode: "inset-art" as const,
  ageRangeId: "3y",
  contentLocale: "en-US" as const,
  languages: { others: ["de-DE" as const] },
  textBand: "tall" as const,
  pageTarget: { pages: 16 },
};
const project = { id: "fit", config } as unknown as Project;
const layouts = createDefaultLayoutsConfig();
const slot = planPageLayout(project, { side: "right", textLength: 200 }).slots.find((s) => s.role === "text" && s.source === "spread-text")!.pageRect;
const share = resolveTextWidth(layouts, config.layoutId);
const TRIM_PT = 8.5 * 72;

let cases = 0;
let cautious = 0;
const failures: string[] = [];
for (const pt of [21, 18, 16]) {
  const room = pageTextRoom(config, { layouts, pt, fontFamily: "Itim" })!;
  PAGES.forEach(([en, de], index) => {
    const paragraphs = en.flatMap((line, i) => [{ spans: [{ text: line }] }, { spans: [{ text: de[i] ?? "" }] }]);
    const box = {
      id: "b",
      rect: { x: slot.x + (slot.w * (1 - share)) / 2, y: slot.y, w: slot.w * share, h: slot.h },
      z: 1,
      presetId: "plain",
      fontFamily: "Itim",
      fontSizePct: pt / TRIM_PT,
      color: "#1f2430",
      align: "center",
      vAlign: "center",
      lineHeight: 1.25,
      padding: 0.04,
      paragraphs,
      role: "story-body",
    } as unknown as TextBox;
    const realFits = fitBoxHeightPct(box, 1) <= slot.h + 1e-6;
    const estimateFits = pageTextLines(en.join("\n\n"), room, [de.join("\n")]) <= room.lines;
    cases += 1;
    if (estimateFits && !realFits) failures.push(`At ${pt} pt, page ${index + 1}: the estimate says the words fit, the editor's layout runs past the box.`);
    if (!estimateFits && realFits) cautious += 1;
  });
}

if (failures.length > 0) {
  console.error(`Fit estimate: ${failures.length} of ${cases} pages are more hopeful than the real layout:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Fit estimate: never more hopeful than the editor's layout on ${cases} pages (cautious on ${cautious}).`);
}
