import "@fontsource/fraunces/600.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Plus, Search, Sparkles, X } from "lucide-react";
import type { Project } from "../../core/types";
import { useProjectsStore } from "../../state/projectsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useAuthStore } from "../../state/authStore";
import { applyLibraryOrder, moveId, useLibraryOrderStore } from "../../state/libraryOrderStore";
import { Button } from "../components/Button";
import { ConfirmModal } from "../components/ConfirmModal";
import { gsap } from "../lib/gsap";
import { notify } from "../lib/notify";
import { studioPath } from "../studio/studioRoutes";
import { hasCoverArt } from "../library/CoverArt";
import { LibraryEmpty } from "../library/LibraryEmpty";
import { pageCount, pageSlots, pageStartIndex, slotKey } from "../library/libraryLayout";
import { useShelfDrag } from "../library/useShelfDrag";
import {
  buildIntro,
  captureShelves,
  closeBook,
  enterPage,
  flipFrom,
  introAlreadyPlayed,
  leavePage,
  openBook,
  tipOff,
} from "../library/libraryMotion";
import { LibraryPagination } from "../library/LibraryPagination";
import { SignupSurveyDock } from "../surveys/SignupSurveyDock";
import { LIBRARY_ROOT_STYLE, LibraryShelves, LibrarySkeleton } from "../library/LibraryShelves";

const WIDE = "(min-width: 768px)";

/** 3 books per shelf from tablet up, 2 on phones. Read synchronously (the studio is client-only), so the first layout is already right. */
function useShelfColumns(): number {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mql = window.matchMedia(WIDE);
    const update = () => setWide(mql.matches);
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return wide ? 3 : 2;
}

/** How long the entrance waits for cover art before it plays anyway. */
const COVER_WAIT_MS = 700;

/**
 * The studio library ("/studio"): the user's books standing on oak shelves,
 * three to a board, newest first, twelve slots to a page. Page 1 opens with
 * the blank "+" volume. See `ui/library/` for the pieces and the motion.
 */
export function Dashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const allProjects = useProjectsStore((s) => s.projects);
  const draftId = useProjectsStore((s) => s.draftId);
  // A book that was started but given nothing yet is not stored, so it isn't on the shelves either.
  const projects = useMemo(
    () => (draftId ? allProjects.filter((p) => p.id !== draftId) : allProjects),
    [allProjects, draftId],
  );
  const projectsReady = useProjectsStore((s) => s.loaded);
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const savedOrder = useLibraryOrderStore((s) => s.ids);
  const orderReady = useLibraryOrderStore((s) => s.loaded && s.uid === uid);
  const loadOrder = useLibraryOrderStore((s) => s.load);
  const saveOrder = useLibraryOrderStore((s) => s.save);
  useEffect(() => {
    if (uid) void loadOrder(uid);
  }, [uid, loadOrder]);
  // Hold the shelves until the saved order is known, so books never jump into place after landing.
  const projectsLoaded = projectsReady && (orderReady || !uid);
  const createProject = useProjectsStore((s) => s.createProject);
  const deleteProject = useProjectsStore((s) => s.deleteProject);
  const hasAnyKey = useSettingsStore((s) => s.hasAnyKey());
  const isGuest = useAuthStore((s) => s.accessLevel === "guest");
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const columns = useShelfColumns();

  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);
  const busyRef = useRef(false);

  /* ---------------------------------------------------------------- data */

  // While a book is being dragged, the shelves show the order it would make.
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);
  const sorted = useMemo(
    () => applyLibraryOrder([...projects].sort((a, b) => b.updatedAt - a.updatedAt), previewOrder ?? savedOrder),
    [projects, previewOrder, savedOrder],
  );
  const allIds = useMemo(() => sorted.map((p) => p.id), [sorted]);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (q ? sorted.filter((p) => (p.title || "").toLowerCase().includes(q)) : sorted),
    [sorted, q],
  );
  // While searching, the shelf shows matches only: no "+" volume between them.
  const withNew = !q;
  const totalPages = pageCount(filtered.length, withNew);
  const requested = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const page = Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), totalPages);
  const slots = useMemo(() => pageSlots(filtered, page, withNew), [filtered, page, withNew]);
  const slotsKey = slots.map(slotKey).join("|");
  const booksOnPage = slots.filter((s) => s.kind === "book").length;
  const showSearch = q !== "" || pageCount(sorted.length, true) > 1;
  const empty = projectsLoaded && projects.length === 0;

  /* ------------------------------------------------------------ entrance */

  const settled = useRef(new Set<string>());
  const waiting = useRef<{ tl: gsap.core.Timeline; ids: string[]; timer: number } | null>(null);
  const play = useCallback(() => {
    const w = waiting.current;
    if (!w) return;
    waiting.current = null;
    window.clearTimeout(w.timer);
    w.tl.play();
  }, []);
  const onCoverSettled = useCallback(
    (id: string) => {
      settled.current.add(id);
      const w = waiting.current;
      if (w && w.ids.every((x) => settled.current.has(x))) play();
    },
    [play],
  );

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!projectsLoaded || !root) return;
    const built: { tl: gsap.core.Timeline | null } = { tl: null };
    const ctx = gsap.context(() => {
      built.tl = buildIntro(root, !introAlreadyPlayed());
    }, root);
    const tl = built.tl;
    if (tl) {
      const ids = slots.flatMap((s) => (s.kind === "book" && hasCoverArt(s.project) ? [s.project.id] : []));
      if (ids.every((id) => settled.current.has(id))) tl.play();
      else waiting.current = { tl, ids, timer: window.setTimeout(play, COVER_WAIT_MS) };
    }
    return () => {
      if (waiting.current) window.clearTimeout(waiting.current.timer);
      waiting.current = null;
      ctx.revert();
    };
    // Once per load (and once more if the library goes from empty to filled).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsLoaded, empty]);

  /* -------------------------------------------------------------- paging */

  const prevPage = useRef(page);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root && prevPage.current !== page) enterPage(root, page > prevPage.current ? 1 : -1);
    prevPage.current = page;
  }, [page]);

  const goToPage = async (next: number) => {
    const root = rootRef.current;
    if (busyRef.current || next === page || !root) return;
    busyRef.current = true;
    await leavePage(root, next > page ? 1 : -1);
    root.closest("main")?.scrollTo({ top: 0, behavior: "smooth" });
    router.push(next <= 1 ? "/studio" : `/studio?page=${next}`, { scroll: false });
    busyRef.current = false;
  };

  // A search starts from the first page.
  const setSearch = (value: string) => {
    setQuery(value);
    if (page !== 1) router.replace("/studio", { scroll: false });
  };

  /* ------------------------------------- reflow (delete, duplicate, rename) */

  const flipState = useRef<ReturnType<typeof captureShelves>>(null);
  useEffect(
    () =>
      useProjectsStore.subscribe((state, prev) => {
        if (state.projects !== prev.projects && rootRef.current && !busyRef.current) {
          flipState.current = captureShelves(rootRef.current);
        }
      }),
    [],
  );
  const quickFlip = useRef(false);
  const prevKey = useRef(slotsKey);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root && flipState.current && prevKey.current !== slotsKey && prevPage.current === page) {
      flipFrom(flipState.current, root, quickFlip.current);
    }
    quickFlip.current = false;
    flipState.current = null;
    prevKey.current = slotsKey;
  }, [slotsKey, page, projects]);

  /* ------------------------------------------------------------ reorder */

  const capture = (quick: boolean) => {
    if (!rootRef.current) return;
    flipState.current = captureShelves(rootRef.current);
    quickFlip.current = quick;
  };

  const drag = useShelfDrag({
    rootRef,
    enabled: projectsLoaded && !q,
    columns,
    ids: allIds,
    pageStart: pageStartIndex(page, withNew),
    pageCount: booksOnPage,
    leadingNew: withNew && page === 1,
    onPreview: (ids) => {
      capture(true);
      setPreviewOrder(ids);
    },
    onCommit: (ids) => {
      saveOrder(ids);
      setPreviewOrder(null);
    },
  });

  const moveBook = (id: string, dir: -1 | 1) => {
    const from = allIds.indexOf(id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= allIds.length) return;
    capture(false);
    saveOrder(moveId(allIds, from, to));
  };

  /* ------------------------------------------------------------- actions */

  const handleOpen = async (project: Project, bookEl: HTMLElement | null) => {
    if (busyRef.current) return;
    busyRef.current = true;
    await openBook(rootRef.current, bookEl);
    router.push(studioPath(project.id), { scroll: false });
  };

  const handleCreate = async (bookEl: HTMLElement | null, title?: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setCreating(true);
    const opened = openBook(rootRef.current, bookEl);
    try {
      // Opening the book in memory as part of creation makes StudioApp treat it
      // as a route transition, so a new shelf book never flashes in first.
      const id = await createProject(title, true);
      await opened;
      router.push(studioPath(id), { scroll: false });
    } catch {
      closeBook(rootRef.current, bookEl);
      setCreating(false);
      busyRef.current = false;
      notify.error("Could not create your book");
    }
  };

  const confirmDelete = async () => {
    const target = pendingDelete;
    setPendingDelete(null);
    const root = rootRef.current;
    if (!target || !root) return;
    await tipOff(root, target.id);
    try {
      await deleteProject(target.id);
      notify.success("Book deleted");
    } catch {
      gsap.set(root.querySelectorAll(`[data-lib-key="${CSS.escape(target.id)}"]`), { clearProps: "all" });
      notify.error("Could not delete this book");
    }
  };

  /* -------------------------------------------------------------- render */

  return (
    <div
      ref={rootRef}
      className="mx-auto w-full max-w-6xl px-5 pt-8 pb-24 sm:px-8 sm:pt-14 lg:px-12"
      style={LIBRARY_ROOT_STYLE}
    >
      {!empty && (
        <header className="mb-10 flex flex-col gap-6 sm:mb-16 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h1 className="overflow-hidden pb-1 font-editorial text-[clamp(2.4rem,3.6vw+1rem,3.75rem)] leading-[1.02] font-semibold tracking-[-0.025em] text-ink-900">
              <span data-lib-head-mask className="block">
                Your stories
              </span>
            </h1>
            <p data-lib-head className="mt-3 max-w-lg text-base leading-relaxed text-ink-500 sm:text-[17px]">
              Your personalized picture books — to keep writing, finish, and read again and again.
            </p>
          </div>

          <div data-lib-head className="flex flex-wrap items-center gap-2.5">
            {showSearch && (
              <label className="relative block w-full sm:w-64">
                <span className="sr-only">Search your books</span>
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your books"
                  className="h-11 w-full rounded-full border border-ink-200/80 bg-white/80 pr-9 pl-10 text-sm text-ink-800 shadow-xs transition placeholder:text-ink-400 hover:border-ink-300 focus:border-brand-400 focus:ring-2 focus:ring-brand-400/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-0.5 text-ink-400 hover:text-ink-700"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </label>
            )}
            {(page > 1 || q) && (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => void handleCreate(null)} loading={creating}>
                New book
              </Button>
            )}
          </div>
        </header>
      )}

      {isGuest && projects.length > 0 && (
        <div className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200/70 bg-brand-50/70 px-4 py-3 text-sm text-brand-900">
          <span className="flex min-w-0 items-center gap-2">
            <Sparkles className="size-4 shrink-0 text-brand-600" />
            Guest mode: your books are saved in this browser. Create a free account to keep them safe on any device.
          </span>
          <Button size="sm" variant="secondary" onClick={() => openAuthDialog()} className="shrink-0">
            Save my books
          </Button>
        </div>
      )}

      {!isGuest && !hasAnyKey && (
        <div className="mb-10 flex items-center gap-2.5 rounded-2xl border border-accent-200 bg-accent-50/80 px-4 py-3 text-sm text-accent-900">
          <AlertTriangle className="size-4 shrink-0 text-accent-600" />
          Setting up creative services. Illustrations will be ready shortly.
        </div>
      )}

      {!projectsLoaded ? (
        <div className="[container-type:inline-size]">
          <LibrarySkeleton columns={columns} />
        </div>
      ) : empty ? (
        <LibraryEmpty creating={creating} onCreate={(el, title) => void handleCreate(el, title)} />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center py-20 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-ink-100 text-ink-500">
            <Search className="size-5" />
          </span>
          <p className="mt-4 font-editorial text-xl font-semibold text-ink-900">No book called “{query.trim()}”</p>
          <p className="mt-1.5 text-sm text-ink-500">Try another word from the title.</p>
          <Button className="mt-5" size="sm" variant="secondary" onClick={() => setSearch("")}>
            Show all books
          </Button>
        </div>
      ) : (
        <>
          <div className="[container-type:inline-size]">
            <LibraryShelves
              slots={slots}
              columns={columns}
              creating={creating}
              onCreate={(el) => void handleCreate(el)}
              onOpen={(project, el) => void handleOpen(project, el)}
              onDelete={setPendingDelete}
              onCoverSettled={onCoverSettled}
              reorder={
                q
                  ? undefined
                  : {
                      draggingId: drag.draggingId,
                      onPointerDown: drag.onBookPointerDown,
                      move: moveBook,
                      canMove: (id, dir) => {
                        const to = allIds.indexOf(id) + dir;
                        return to >= 0 && to < allIds.length;
                      },
                    }
              }
            />
          </div>
          <div className="mt-16 sm:mt-20">
            <LibraryPagination page={page} total={totalPages} onChange={(p) => void goToPage(p)} />
          </div>
        </>
      )}

      <ConfirmModal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        title="Delete this book?"
        confirmLabel="Delete forever"
        cancelLabel="Keep it"
        danger
      >
        “{pendingDelete?.title || "Untitled story"}”, its characters and all its illustrations will be permanently
        removed.
      </ConfirmModal>

      {/* Asked once, a few seconds into a calm visit, in an account's first days. */}
      <SignupSurveyDock />
    </div>
  );
}
