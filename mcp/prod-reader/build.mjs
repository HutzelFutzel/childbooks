// Bundles src/ into dist/index.js. Dependencies stay external (resolved from
// node_modules at run time); only our own code and the type-only imports from
// books-frontend are folded in. Logs go to stderr only (stdout is the MCP pipe
// when run through run.mjs).
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export async function buildServer() {
  await build({
    entryPoints: [here("./src/index.ts")],
    outfile: here("./dist/index.js"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    packages: "external",
    sourcemap: true,
    logLevel: "warning",
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildServer();
