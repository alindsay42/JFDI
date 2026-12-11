// The sums behind the dashboard's Lifts view: one exercise's history, its best weight for each number of reps,
// the weight lifted on it each session, and where each personal best happened.
import { estimateOneRepMax } from "./estimate.ts";
import { liftSeries, liftsLogged } from "./progress.ts";

interface Set { kg?: number; reps?: number; done: boolean; rpe?: number; seconds?: number; metres?: number }
/** What the Lifts view needs of a logged session */
export interface LiftSessionIn {
  id: string;
  date: string;
  status: "active" | "done";
  session: { name: string; subtitle?: string };
  notes?: string;
  exercises: Array<{ exercise: string; name: string; loadPer?: "total" | "each" | "plates"; swappedFrom?: string; removed?: unknown; sets: Set[] }>;
}

/** One session's sets of one exercise */
export interface LiftSession {
  id: string;
  date: string;
  workout: string;
  /** Sets ticked off */
  sets: Set[];
  /** Sets not done */
  skipped: number;
  loadPer: "total" | "each" | "plates";
  /** The exercise it stood in for, when swapped */
  swappedFrom: string | null;
  notes: string;
}

/** Every finished session with this exercise in it, newest first. Removed exercises don't count. */
export function liftHistory(sessions: LiftSessionIn[], exercise: string): LiftSession[] {
  const out: LiftSession[] = [];
  for (const s of sessions) {
    if (s.status !== "done") continue;
    const es = s.exercises.filter((e) => e.exercise === exercise && !e.removed);
    if (!es.length) continue;
    const sets = es.flatMap((e) => e.sets);
    out.push({
      id: s.id,
      date: s.date,
      workout: s.session.subtitle ? `${s.session.name} · ${s.session.subtitle}` : s.session.name,
      sets: sets.filter((x) => x.done),
      skipped: sets.filter((x) => !x.done).length,
      loadPer: es[0]!.loadPer ?? "total",
      swappedFrom: es.find((e) => e.swappedFrom)?.swappedFrom ?? null,
      notes: s.notes ?? "",
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** The heaviest weight lifted for at least this many reps, and when it was first lifted */
export interface RepBest { reps: number; kg: number | null; date: string | null; session: string | null }

/** Best weight for 1 to `most` reps: a set of 5 at 80 kg counts for 1 to 5 reps. Earliest wins a tie. */
export function repBests(history: LiftSession[], most = 12): RepBest[] {
  const bests: RepBest[] = Array.from({ length: most }, (_, i) => ({ reps: i + 1, kg: null, date: null, session: null }));
  const oldest = [...history].sort((a, b) => a.date.localeCompare(b.date));
  for (const s of oldest) {
    for (const x of s.sets) {
      if (!x.kg || !x.reps) continue;
      for (const b of bests) {
        if (x.reps >= b.reps && (b.kg === null || x.kg > b.kg)) Object.assign(b, { kg: x.kg, date: s.date, session: s.id });
      }
    }
  }
  return bests;
}

/** The one-rep max a rep best points to, or null */
export const impliedMax = (b: RepBest) => (b.kg === null ? null : estimateOneRepMax(b.kg, b.reps));

/** Weight lifted on the exercise each session, kilos times reps (both hands for "each" loads), oldest first */
export function volumeSeries(history: LiftSession[]): Array<{ date: string; session: string; value: number }> {
  return history
    .map((s) => ({
      date: s.date,
      session: s.id,
      value: Math.round(s.sets.reduce((t, x) => t + (x.kg ?? 0) * (x.reps ?? 0), 0) * (s.loadPer === "each" ? 2 : 1)),
    }))
    .filter((p) => p.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** For points oldest first: whether each beat everything before it (the first is not counted as a best) */
export function newBests(points: Array<{ value: number }>): boolean[] {
  let best = -Infinity;
  return points.map((p, i) => {
    const beat = i > 0 && p.value > best;
    best = Math.max(best, p.value);
    return beat;
  });
}

/**
 * The lifts done, the main ones first: done in the most sessions, then those with an estimated max (weight and
 * reps) before those without (a carry, say), then the heaviest, so the big barbell lifts lead when everything's
 * done equally often
 */
export function rankLifts(sessions: Parameters<typeof liftsLogged>[0]): Array<ReturnType<typeof liftsLogged>[number] & { heaviest: number; estimated: boolean }> {
  return liftsLogged(sessions)
    .map((l) => {
      const pts = liftSeries(sessions, l.exercise);
      return { ...l, heaviest: Math.max(0, ...pts.map((p) => p.heaviest)), estimated: pts.some((p) => p.e1rm !== null) };
    })
    .sort((a, b) => b.sessions - a.sessions || Number(b.estimated) - Number(a.estimated) || b.heaviest - a.heaviest || a.name.localeCompare(b.name));
}
