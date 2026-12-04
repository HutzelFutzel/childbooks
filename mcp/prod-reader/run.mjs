#!/usr/bin/env node
// Launcher for MCP clients: rebuilds from source (fast, ~100ms) so the server is
// never stale, then starts it in this same process. Nothing is printed to stdout
// except the MCP protocol itself.
import { buildServer } from "./build.mjs";

await buildServer();
await import("./dist/index.js");
