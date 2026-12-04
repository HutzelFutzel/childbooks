/**
 * Runtime configuration, all from the environment so the same build can point at
 * production or (for trying it out) the emulator.
 *
 *   PROD_READER_PROJECT        Firebase project id. Default: childbook-60f89.
 *   PROD_READER_BUCKET         Storage bucket. Default: <project>.firebasestorage.app.
 *   PROD_READER_MAX_CHARS      Cap on one tool result, in characters. Default 120000.
 *   PROD_READER_REQUIRE_READONLY_IAM
 *                              "true" → refuse to start when the credentials can
 *                              write to Firestore or Storage. Default: warn only.
 *   PROD_READER_AUDIT_LOG      Optional local file to append one line per tool call.
 *   GOOGLE_APPLICATION_CREDENTIALS
 *                              Standard ADC. See README for the read-only setup.
 */
export const PROJECT_ID =
  process.env.PROD_READER_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "childbook-60f89";

export const BUCKET = process.env.PROD_READER_BUCKET || `${PROJECT_ID}.firebasestorage.app`;

export const MAX_RESULT_CHARS = Number(process.env.PROD_READER_MAX_CHARS) || 120_000;

/** Longest single string kept in a result before it is cut (with a marker). */
export const MAX_STRING_CHARS = 6_000;

export const REQUIRE_READONLY_IAM = process.env.PROD_READER_REQUIRE_READONLY_IAM === "true";

export const AUDIT_LOG = process.env.PROD_READER_AUDIT_LOG || "";

/** Largest image (bytes) returned inline by `view_image`. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
