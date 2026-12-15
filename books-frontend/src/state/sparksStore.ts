/**
 * Live **Sparks** balance + ledger for the signed-in user.
 *
 * Mirrors the backend-authoritative balance (`users/{uid}.sparkBalance`) and the
 * ledger subcollection into the UI (the balance pill, the wallet view). Watch
 * for ANY signed-in identity — guests included, since guests hold a small
 * starter balance too — and stop on sign-out so balances never leak across
 * identities. Watching also claims the starter-grant ladder rungs the caller
 * currently qualifies for (idempotent per rung).
 *
 * The live ledger covers this month and last; the wallet pages older lines in
 * with `loadOlder`. New positive lines become **arrivals**, queued for the
 * navbar to announce one at a time (see `core/billing/sparkArrivals`).
 */
import { create } from "zustand";
import type { Unsubscribe } from "firebase/firestore";
import {
  loadOlderSparkLedger,
  subscribeSparkBalance,
  subscribeSparkLedger,
  type LedgerSnapshot,
} from "../platform/sparks";
import { claimSparkGrants } from "../platform/payments";
import { getFirebaseAuth } from "../lib/firebase";
import type { SparksLedgerEntry } from "../core/config/sparks";
import {
  ARRIVAL_MERGE_MS,
  combineArrivals,
  ledgerWindowStart,
  mergeArrival,
  newArrivalLines,
  type SparkArrival,
} from "../core/billing/sparkArrivals";

const OLDER_PAGE = 100;
/** On a device's first visit, lines this recent are still announced. */
const FIRST_VISIT_GRACE_MS = 60_000;

interface SparksState {
  balance: number;
  /** This month and last, newest first. */
  ledger: SparksLedgerEntry[];
  /** Older lines paged in by the wallet, newest first. */
  older: SparksLedgerEntry[];
  /** No older lines left to page in. */
  olderDone: boolean;
  loadingOlder: boolean;
  loading: boolean;
  /** Sparks that came in and haven't been shown yet, oldest first. */
  arrivals: SparkArrival[];
  /** The last arrival shown, for the Sparks menu. */
  lastArrival: SparkArrival | null;
  unsubBalance: Unsubscribe | null;
  unsubLedger: Unsubscribe | null;
  watch: () => void;
  stop: () => void;
  loadOlder: () => Promise<void>;
  /** The navbar finished (or skipped) showing an arrival. */
  arrivalShown: (id: string) => void;
}

// ---- Which lines this device has already announced ------------------------------

const seenKey = (uid: string) => `childbooks.sparks.seenAt.${uid}`;

function readSeen(uid: string): number | null {
  try {
    const v = Number(window.localStorage.getItem(seenKey(uid)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function writeSeen(uid: string, at: number): void {
  try {
    window.localStorage.setItem(seenKey(uid), String(at));
  } catch {
    // private mode: arrivals are still announced live, only not across visits
  }
}

/** Per-watch detection state, outside React so a re-render can't reset it. */
let detector: {
  uid: string;
  seenAt: number | null;
  announced: Set<string>;
  buffer: SparksLedgerEntry[];
  timer: ReturnType<typeof setTimeout> | null;
} | null = null;

export const useSparksStore = create<SparksState>((set, get) => {
  const flush = () => {
    if (!detector) return;
    detector.timer = null;
    const arrival = mergeArrival(detector.buffer);
    detector.buffer = [];
    if (!arrival) return;
    set((s) => {
      // Still waiting its turn: fold into the one before rather than play twice.
      const queue = [...s.arrivals];
      const tail = queue.length > 1 ? queue[queue.length - 1] : undefined;
      if (tail) queue[queue.length - 1] = combineArrivals(tail, arrival);
      else queue.push(arrival);
      return { arrivals: queue };
    });
  };

  const detect = (snap: LedgerSnapshot) => {
    const d = detector;
    if (!d) return;
    if (d.seenAt === null) {
      // First visit on this device: nothing before now is news, except what
      // landed in the last minute (a guest's welcome Sparks can beat the
      // listener). Decided from the server's answer, not an empty cache, or
      // every old line would play.
      if (snap.fromCache) return;
      const cutoff = Date.now() - FIRST_VISIT_GRACE_MS;
      d.seenAt = snap.entries.reduce((max, e) => (e.at <= cutoff ? Math.max(max, e.at) : max), 0);
      if (d.seenAt > 0) writeSeen(d.uid, d.seenAt);
      for (const e of snap.entries) if (e.at <= cutoff) d.announced.add(e.id);
    }
    const lines = newArrivalLines(snap.entries, d.seenAt, Date.now(), d.announced);
    if (lines.length === 0) return;
    for (const e of lines) d.announced.add(e.id);
    d.seenAt = Math.max(d.seenAt, ...lines.map((e) => e.at));
    writeSeen(d.uid, d.seenAt);
    d.buffer.push(...lines);
    if (d.timer) clearTimeout(d.timer);
    d.timer = setTimeout(flush, ARRIVAL_MERGE_MS);
  };

  return {
    balance: 0,
    ledger: [],
    older: [],
    olderDone: false,
    loadingOlder: false,
    loading: false,
    arrivals: [],
    lastArrival: null,
    unsubBalance: null,
    unsubLedger: null,

    watch() {
      if (get().unsubBalance) return;
      set({ loading: true });
      const uid = getFirebaseAuth().currentUser?.uid ?? "";
      detector = uid ? { uid, seenAt: readSeen(uid), announced: new Set(), buffer: [], timer: null } : null;
      // Best-effort, idempotent grant-ladder claim on every (re)watch — restarted
      // on access-level changes so signup/verify bonuses land right away.
      void claimSparkGrants();
      const unsubBalance = subscribeSparkBalance((balance) => set({ balance, loading: false }));
      const unsubLedger = subscribeSparkLedger((snap) => {
        set({ ledger: snap.entries });
        detect(snap);
      }, ledgerWindowStart(Date.now()));
      set({ unsubBalance, unsubLedger });
    },

    stop() {
      get().unsubBalance?.();
      get().unsubLedger?.();
      if (detector?.timer) clearTimeout(detector.timer);
      detector = null;
      set({
        balance: 0,
        ledger: [],
        older: [],
        olderDone: false,
        loadingOlder: false,
        loading: false,
        arrivals: [],
        lastArrival: null,
        unsubBalance: null,
        unsubLedger: null,
      });
    },

    async loadOlder() {
      const { older, ledger, loadingOlder, olderDone } = get();
      if (loadingOlder || olderDone) return;
      const oldest = older[older.length - 1] ?? ledger[ledger.length - 1];
      const before = oldest ? oldest.at : ledgerWindowStart(Date.now());
      set({ loadingOlder: true });
      try {
        const page = await loadOlderSparkLedger(before, OLDER_PAGE);
        set((s) => {
          const known = new Set([...s.ledger, ...s.older].map((e) => e.id));
          return {
            older: [...s.older, ...page.filter((e) => !known.has(e.id))],
            olderDone: page.length < OLDER_PAGE,
            loadingOlder: false,
          };
        });
      } catch {
        set({ loadingOlder: false });
      }
    },

    arrivalShown(id) {
      set((s) => {
        const shown = s.arrivals.find((a) => a.id === id);
        return {
          arrivals: s.arrivals.filter((a) => a.id !== id),
          lastArrival: shown ?? s.lastArrival,
        };
      });
    },
  };
});
