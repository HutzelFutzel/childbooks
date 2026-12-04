#!/usr/bin/env node
/**
 * prod-reader: a read-only MCP server over the production Firebase project.
 *
 * Purpose: debugging ("what happened in this book / to this user?") and admin
 * support. It can read any Firestore document or Storage object and has
 * purpose-built tools for the questions that come up most. It cannot write —
 * see db.ts for how that is enforced.
 *
 * Transport: stdio. stdout belongs to the protocol, so diagnostics go to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BUCKET, PROJECT_ID, REQUIRE_READONLY_IAM } from "./config";
import { checkAccess } from "./db";
import { registerGenericTools } from "./tools/generic";
import { registerProjectTools } from "./tools/project";
import { registerUserTools } from "./tools/user";

const INSTRUCTIONS = `Read-only access to PRODUCTION data of the Childbooks app (Firebase project ${PROJECT_ID}).

Data model in one breath: every book (\"project\") belongs to a user. The book itself is JSON in users/{uid}/store/project:{id};
the chat the user saw is users/{uid}/store/guide:{id}; how the AI interpreted each user message (intent, claims, commands,
refusals, outcome) is users/{uid}/guideTurns; UI actions are users/{uid}/guideEvents; every metered AI action is a row in
actionRuns; image generation is users/{uid}/jobs (+tasks); logs are systemLogs; a backend mirror with milestones and cost is
projects/{uid}__{projectId}.

To investigate a project: project_overview → project_timeline (or project_chat with withInterpreter=true) →
project_decisions(onlyProblems) / project_runs(onlyFailed) / project_logs → project_document(path) for the book state →
view_image for pictures. Use get_document / query_collection for anything else.

This is real users' personal data (their words, children's names, photos). Quote only what the investigation needs.`;

async function main() {
  const access = await checkAccess();
  if (access.checked && access.canWrite.length > 0) {
    const msg = `[prod-reader] WARNING: these credentials can WRITE production (${access.canWrite.join(", ")}). The server only reads, but prefer a viewer-only service account (README → Credentials).`;
    if (REQUIRE_READONLY_IAM) {
      console.error(`${msg}\n[prod-reader] PROD_READER_REQUIRE_READONLY_IAM=true — refusing to start.`);
      process.exit(1);
    }
    console.error(msg);
  } else if (!access.checked) {
    console.error(`[prod-reader] Could not verify credential permissions: ${access.error}`);
    if (REQUIRE_READONLY_IAM) {
      console.error("[prod-reader] PROD_READER_REQUIRE_READONLY_IAM=true — refusing to start without a verified read-only credential.");
      process.exit(1);
    }
  }

  const server = new McpServer({ name: "childbooks-prod-reader", version: "0.1.0" }, { instructions: INSTRUCTIONS });
  registerProjectTools(server);
  registerUserTools(server);
  registerGenericTools(server);

  await server.connect(new StdioServerTransport());
  console.error(`[prod-reader] ready — project ${PROJECT_ID}, bucket ${BUCKET}, read-only.`);
}

main().catch((err) => {
  console.error("[prod-reader] fatal:", err);
  process.exit(1);
});
