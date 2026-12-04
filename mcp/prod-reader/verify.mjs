// Starts the server like an MCP client would and checks, through its own tools,
// that the credentials can read and cannot write.
// Exit codes: 0 ok · 1 not yet (worth retrying) · 2 hard failure (retrying won't
// help) · 3 the signed-in account may not act as the service account.
// Used by setup.sh; also handy on its own:
//   GOOGLE_APPLICATION_CREDENTIALS=... node mcp/prod-reader/verify.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("./run.mjs", import.meta.url));
const client = new Client({ name: "prod-reader-verify", version: "0" });
let stderr = "";
const transport = new StdioClientTransport({ command: process.execPath, args: [server], env: process.env, stderr: "pipe" });
transport.stderr?.on("data", (d) => (stderr += d));

const fail = (msg, code = 1) => {
  console.error(`    ✗ ${msg}`);
  if (code !== 3 && stderr.trim()) console.error(stderr.trim().replace(/^/gm, "      "));
  process.exit(code);
};

try {
  await client.connect(transport);
} catch (err) {
  fail(`server did not start: ${err instanceof Error ? err.message : err}`);
}

const text = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const t = r.content?.[0]?.text ?? "";
  if (r.isError) fail(`${name}: ${t}`);
  return t;
};

const who = JSON.parse(await text("whoami"));
if (!who.access.checked) {
  if (/getAccessToken|unable to impersonate/i.test(who.access.error ?? "")) {
    fail("the account signed in through the browser may not act as the service account (yet)", 3);
  }
  fail(`could not check permissions: ${who.access.error}`);
}
if (who.access.canWrite.length > 0) fail(`these credentials can WRITE: ${who.access.canWrite.join(", ")}`, 2);
if (!who.access.canRead.includes("datastore.entities.get")) fail("no Firestore read permission yet");
console.log(`    ✓ project ${who.projectId}: can read, cannot write`);

const roots = JSON.parse(await text("list_collections"));
console.log(`    ✓ read ${roots.collections.length} root collections (e.g. ${roots.collections.slice(0, 4).join(", ")})`);

await client.close();
process.exit(0);
