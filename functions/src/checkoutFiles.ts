/**
 * Which documents an order of one or more versions of a book prints from.
 *
 * Every version shares the book's pages, so there is ONE interior: assembled
 * padded to the SHORTEST version's printed length and padded further, per
 * version, with blank pages at the end (`padInteriorToPages`). Each version has
 * its own cover, because the spine and wrap depend on binding, paper and page
 * count. A single-version order is the same rule with one version — exactly the
 * pair of documents it always had.
 *
 * Pure (only type imports), so the invariants can check it offline.
 */
import type { DocumentRequest } from "./renders";

export interface DocumentVersion {
  /** The composed print SKU the cover is laid out for. */
  printSku: string;
  /** Printed pages in this version's binding. */
  pages: number;
}

/** The length the shared interior is assembled at: the shortest version's. */
export function sharedInteriorPages(versions: readonly DocumentVersion[]): number {
  return Math.min(...versions.map((v) => v.pages));
}

/**
 * The render request for an order whose files don't exist yet, from what the
 * browser asked to have rendered: the shared interior and one cover per
 * version, in version order. Null when the request doesn't cover the order as
 * it now stands — the dialog then prepares the book again.
 */
export function documentsForVersions(
  versions: readonly DocumentVersion[],
  requested: readonly DocumentRequest[],
): DocumentRequest[] | null {
  if (versions.length === 0) return null;
  const pages = sharedInteriorPages(versions);
  const interior = requested.find((d) => d.kind === "interior" && d.padToPages === pages);
  if (!interior) return null;
  const covers: DocumentRequest[] = [];
  for (const v of versions) {
    const cover = requested.find((d) => d.kind === "cover" && d.sku === v.printSku && d.padToPages === v.pages);
    if (!cover) return null;
    if (!covers.includes(cover)) covers.push(cover);
  }
  return [interior, ...covers];
}

/**
 * How a render job draws its documents: in one pass, unless it has several
 * covers. Every cover is drawn from the same page ids (front, back, spine) at
 * its own size — a hardcover's boards wrap further than a paperback's, and its
 * spine is wider — so two covers in one pass would overwrite each other's
 * pictures and every version would be printed with the last one's. With
 * several, each cover gets its own pass (the first also draws everything
 * else), and is assembled before the next pass replaces its pictures.
 */
export function renderPasses<T extends { kind: string }>(documents: readonly T[]): T[][] {
  const covers = documents.filter((d) => d.kind === "cover");
  if (covers.length < 2) return [documents.slice()];
  const rest = documents.filter((d) => d.kind !== "cover");
  return covers.map((cover, i) => (i === 0 ? [...rest, cover] : [cover]));
}
