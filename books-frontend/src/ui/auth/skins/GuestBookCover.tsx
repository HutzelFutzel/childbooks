"use client";

import type { Project } from "../../../core/types";
import { useProjectsStore } from "../../../state/projectsStore";
import { BookCover } from "../../components/BookCover";
import { CoverArt } from "../../library/CoverArt";
import { LinenCover } from "../../library/LinenCover";
import { clothFor, projectFormat } from "../../library/libraryLayout";

/**
 * The book a guest is about to keep: the one open in the studio, else the one
 * they touched last. Null when they haven't started one (e.g. on the landing
 * page), where a blank cloth volume stands in.
 */
export function useGuestBook(): Project | null {
  return useProjectsStore((s) => {
    const current = s.current();
    if (current) return current;
    let latest: Project | null = null;
    for (const p of s.projects) if (!latest || p.updatedAt > latest.updatedAt) latest = p;
    return latest;
  });
}

/** Front board of the guest's book, as the library shows it, without hover motion. */
export function GuestBookCover({ project, fallbackTitle }: { project: Project | null; fallbackTitle: string }) {
  if (!project) {
    const tone = clothFor("guest-book");
    return (
      <BookCover
        format="square"
        interactive={false}
        media={<LinenCover title={fallbackTitle} format="square" cloth={tone.cloth} foil={tone.foil} />}
      />
    );
  }
  const format = projectFormat(project);
  return <BookCover format={format} interactive={false} media={<CoverArt project={project} format={format} />} />;
}
