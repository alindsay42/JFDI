// The sums behind the dashboard's Balance and Compare views: sets and weight lifted each week by kind of
// movement, push against pull, how long sessions take, and a summary of a person over a period to set
// beside another person or another period.
import { headline, inRange, previousRange, sessionRow, type DashSession, type Level, type Range } from "./dashboard.ts";
import { addDays, liftSeries } from "./progress.ts";
import { mondayOf, weeksIn } from "./weeks.ts";

/** Kinds of movement, as the library's patterns: arm and shoulder isolation, conditioning and mobility are "the rest" */
export const GROUPS = ["squat", "lunge", "hinge", "push", "pull", "carry", "core", "other"] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_NAME: Record<Group, string> = {
  squat: "Squat", lunge: "Lunge", hinge: "Hinge", push: "Push", pull: "Pull", carry: "Carry", core: "Core", other: "The rest",
};
export const groupOf = (pattern: string | undefined): Group =>
  (GROUPS as readonly string[]).includes(pattern ?? "") ? (pattern as Group) : "other";

const zero = () => Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;

export interface BalanceWeek {
  /** The Monday it begins */
  week: string;
  sessions: number;
  /** Sets done, by kind of movement */
  sets: Record<Group, number>;
  /** Kilos times reps, by kind of movement (both hands for "each" loads) */
  kg: Record<Group, number>;
  /** Average minutes a finished session took, when known */
  minutes: number | null;
}

/** A row for each week of a period (from the first session, for all time), by kind of movement */
export function balanceWeeks(sessions: DashSession[], r: Range, patternOf: (exercise: string) => string | undefined): BalanceWeek[] {
  const done = sessions.filter((s) => s.status === "done" && inRange(s.date, r));
  const from = r.from ?? done.map((s) => s.date).sort()[0] ?? r.to;
  const rows = new Map(weeksIn(from, r.to).map((week) => [week, { week, sessions: 0, sets: zero(), kg: zero(), minutes: null as number | null, times: [] as number[] }]));
  for (const s of done) {
    const row = rows.get(mondayOf(s.date))!;
    row.sessions++;
    const m = sessionRow(s).minutes;
    if (m !== null) row.times.push(m);
    for (const e of s.exercises) {
      if (e.removed) continue;
      const g = groupOf(patternOf(e.exercise));
      for (const x of e.sets) {
        if (!x.done) continue;
        row.sets[g]++;
        row.kg[g] += (x.kg ?? 0) * (x.reps ?? 0) * (e.loadPer === "each" ? 2 : 1);
      }
    }
  }
  return [...rows.values()].map(({ times, ...row }) => ({
    ...row,
    kg: Object.fromEntries(GROUPS.map((g) => [g, Math.round(row.kg[g])])) as Record<Group, number>,
    minutes: times.length ? Math.round(times.reduce((t, x) => t + x, 0) / times.length) : null,
  }));
}

/** The weeks added up */
export function balanceTotals(weeks: BalanceWeek[]): { sets: Record<Group, number>; kg: Record<Group, number> } {
  const sets = zero(), kg = zero();
  for (const w of weeks) for (const g of GROUPS) { sets[g] += w.sets[g]; kg[g] += w.kg[g]; }
  return { sets, kg };
}

/** Pull sets for every push set, to one decimal place; null without both */
export const pullPerPush = (sets: Record<Group, number>) => (sets.push && sets.pull ? Math.round((sets.pull / sets.push) * 10) / 10 : null);

// ----- Compare -----

export interface Summary {
  done: number;
  perWeek: number;
  volumeKg: number;
  levels: Record<Level, number>;
  /** Each lift's best estimated max in the period */
  lifts: Record<string, number | null>;
}

/** A person over a period, to set beside another */
export function summary(sessions: DashSession[], days: Array<{ date: string; readiness?: Level }>, r: Range, exercises: string[]): Summary {
  const h = headline(sessions, days, r, null);
  const inPeriod = sessions.filter((s) => s.status === "done" && inRange(s.date, r)) as Parameters<typeof liftSeries>[0];
  return {
    done: h.done,
    perWeek: h.perWeek,
    volumeKg: h.volumeKg,
    levels: h.levels,
    lifts: Object.fromEntries(exercises.map((ex) => {
      const best = Math.max(...liftSeries(inPeriod, ex).flatMap((p) => (p.e1rm === null ? [] : [p.e1rm])));
      return [ex, Number.isFinite(best) ? best : null];
    })),
  };
}

/** The period to compare with: the same length just before, or the same dates a year before (52 weeks, so weekdays match) */
export function otherPeriod(r: Range, kind: "before" | "lastYear"): Range | null {
  if (kind === "before") return previousRange(r);
  return { from: r.from && addDays(r.from, -364), to: addDays(r.to, -364) };
}
