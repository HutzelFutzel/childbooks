// Inlines gsap + Flip into the prototype so it is one self-contained file.
// Usage: node docs/prototypes/story-editor/build.mjs <path-to-gsap/dist>
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, "../../../node_modules/gsap/dist");
const lib = ["gsap.min.js", "Flip.min.js"].map((f) => readFileSync(join(dist, f), "utf8").replace(/<\/script/gi, "<\\/script")).join("\n");
const src = readFileSync(join(here, "src/prototype.html"), "utf8");
writeFileSync(join(here, "index.html"), src.replace("<!--GSAP-->", `<script>\n${lib}\n</script>`));
console.log("wrote index.html");
