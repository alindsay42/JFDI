// What weight and reps to aim for next time (docs/programme-format.md, "Progressions").
import type { Range } from "../formats/programme.ts";

export type ProgressionRule =
  | { type: "linear" | "double"; incrementKg: number; holdIfRpeAtLeast?: number; stall?: { misses: number; reducePercent: number } }
  | { type: "topSetBackoff"; incrementKg: number; topRpe: number; backoffPercent: number; stall?: { misses: number; reducePercent: number } }
  | { type: "none" };

export interface SetDone { kg?: number; reps?: number; rpe?: number; done: boolean }

/** One past session of this exercise, most recent first in a history. */
export interface Performance {
  /** The working sets, in order; unticked sets were planned but not done */
  sets: SetDone[];
  /** How readiness treated progression that day */
  day?: "normal" | "hold" | "skip";
}

export interface Next {
  /** Weight for the working sets; null when there's nothing to go on */
  kg: number | null;
  /** Back-off sets' weight, for top set and back-off */
  backoffKg?: number;
  /** Reps to aim for on each set */
  reps: Range;
  /** Why, in words */
  why: "start" | "add" | "repeat" | "build reps" | "hold: hard" | "hold: readiness" | "hold: sets skipped" | "reduce: stalled" | "no change" | "new block" | "more reps";
}

/** Rounds to the nearest 0.5kg, never below 0. */
export const roundKg = (kg: number) => Math.max(0, Math.round(kg * 2) / 2);
/** Rounds down to a half kilo, for reductions, so a drop is never smaller than asked. */
export const roundKgDown = (kg: number) => Math.max(0, Math.floor(kg * 2 + 1e-9) / 2);

/**
 * The weight a session was worked at: the one most sets were done at, the lighter on a tie. A single heavier
 * set is a try, not the new weight.
 */
export const workingKg = (p: Performance) => {
  const counts = new Map<number, number>();
  for (const s of p.sets) if (s.done && s.kg !== undefined) counts.set(s.kg, (counts.get(s.kg) ?? 0) + 1);
  let best: number | null = null;
  for (const [kg, n] of counts) if (best === null || n > counts.get(best)! || (n === counts.get(best)! && kg < best)) best = kg;
  return best;
};

/** The heaviest set done: the top set, for top set and back-off. */
const topKg = (p: Performance) => {
  const loaded = p.sets.filter((s) => s.done && s.kg !== undefined);
  return loaded.length ? Math.max(...loaded.map((s) => s.kg!)) : null;
};

/** The session without any tries heavier than the weight it was worked at, which don't count as hits or misses. */
const atWorking = (p: Performance): Performance => {
  const kg = workingKg(p);
  return kg === null ? p : { ...p, sets: p.sets.filter((s) => !(s.done && s.kg !== undefined && s.kg > kg)) };
};

type Outcome = "success" | "miss" | "incomplete";

/** Did a session hit its target? A set below `need` reps is a miss; a set not done (with none missed) is incomplete. */
function outcome(p: Performance, need: number, sets: SetDone[] = p.sets): Outcome {
  if (sets.some((s) => s.done && (s.reps ?? 0) < need)) return "miss";
  if (sets.some((s) => !s.done) || sets.length === 0) return "incomplete";
  return "success";
}

const hard = (p: Performance, rpe: number | undefined) => rpe !== undefined && p.sets.some((s) => s.done && (s.rpe ?? 0) >= rpe);

/** Sessions in a row, most recent first, missed at the same weight. */
function missesAt(history: Performance[], kg: number, need: number, top: boolean): number {
  let n = 0;
  for (const p of history) {
    const at = top ? topKg(p) : workingKg(p);
    if (at !== kg || outcome(top ? p : atWorking(p), need) !== "miss") break;
    n++;
  }
  return n;
}

/** What a set counts. Reps and seconds grow when there's no weight to add; the rest stay as set. */
export type Unit = "reps" | "seconds" | "metres" | "calories";

/** How far a target with no weight rises: a rep under 6 reps, otherwise 2; 5 seconds. */
const stepOf = (unit: Unit, target: Range) => (unit === "seconds" ? 5 : target.max < 6 ? 1 : 2);

/**
 * No weight to add (bodyweight or timed): the target rises instead. Going through the sessions oldest first,
 * each one where every set reached the top of the target raises it to the fewest done in a set, and by at
 * least a step. Hard sessions (RPE at or above the hold level) and readiness holds don't raise it.
 */
function moreReps(rule: Exclude<ProgressionRule, { type: "none" }>, target: Range, counted: Performance[], unit: Unit): Next {
  if (unit !== "reps" && unit !== "seconds") return { kg: null, reps: target, why: "repeat" };
  const hold = rule.type === "topSetBackoff" ? undefined : rule.holdIfRpeAtLeast;
  let reps = target;
  let raised = false;
  for (const p of [...counted].reverse()) {
    raised = false;
    if (p.day === "hold" || hard(p, hold) || workingKg(p) !== null) continue;
    if (outcome(p, reps.max) !== "success") continue;
    const fewest = Math.min(...p.sets.map((s) => s.reps!));
    const rise = Math.max(stepOf(unit, reps), fewest - reps.max);
    reps = { min: reps.min + rise, max: reps.max + rise };
    raised = true;
  }
  return { kg: null, reps, why: raised ? "more reps" : "repeat" };
}

/**
 * The next target for one exercise, from its history (most recent first, skipped days already left out
 * or marked) and where it starts when there's no history.
 */
export function nextTarget(rule: ProgressionRule, target: Range, history: Performance[], startKg: number | null, unit: Unit = "reps"): Next {
  const counted = history.filter((p) => p.day !== "skip" && p.sets.some((s) => s.done));
  const first = counted[0];
  if (!first) return { kg: startKg, reps: target, why: "start" };
  const kg = (rule.type === "topSetBackoff" ? topKg(first) : workingKg(first)) ?? startKg;
  if (rule.type === "none") return { kg, reps: target, why: "no change" };
  if (kg === null) return moreReps(rule, target, counted, unit);
  const last = rule.type === "topSetBackoff" ? first : atWorking(first);

  const stalled = () => {
    if (!rule.stall) return null;
    const n = missesAt(counted, kg, rule.type === "double" ? target.min : target.max, rule.type === "topSetBackoff");
    return n >= rule.stall.misses ? roundKgDown(kg * (1 - rule.stall.reducePercent / 100)) : null;
  };

  if (rule.type === "topSetBackoff") {
    const backoff = (top: number) => roundKg((top * rule.backoffPercent) / 100);
    const top = { ...last, sets: last.sets.slice(0, 1) };
    if (last.day === "hold") return { kg, backoffKg: backoff(kg), reps: target, why: "hold: readiness" };
    const o = outcome(top, target.max);
    if (o === "success" && !hard(top, rule.topRpe + 0.5)) return { kg: kg + rule.incrementKg, backoffKg: backoff(kg + rule.incrementKg), reps: target, why: "add" };
    const reduced = o === "miss" ? stalled() : null;
    if (reduced !== null) return { kg: reduced, backoffKg: backoff(reduced), reps: target, why: "reduce: stalled" };
    return { kg, backoffKg: backoff(kg), reps: target, why: o === "success" ? "hold: hard" : "repeat" };
  }

  if (last.day === "hold") return { kg, reps: target, why: "hold: readiness" };
  const o = outcome(last, target.max);
  if (o === "success") {
    if (hard(last, rule.holdIfRpeAtLeast)) return { kg, reps: target, why: "hold: hard" };
    return { kg: kg + rule.incrementKg, reps: target, why: "add" };
  }
  if (rule.type === "double") {
    const floor = outcome(last, target.min);
    if (floor === "miss") {
      const reduced = stalled();
      if (reduced !== null) return { kg: reduced, reps: target, why: "reduce: stalled" };
      return { kg, reps: target, why: "repeat" };
    }
    if (floor === "incomplete") return { kg, reps: target, why: "hold: sets skipped" };
    return { kg, reps: target, why: "build reps" };
  }
  if (o === "incomplete") return { kg, reps: target, why: "hold: sets skipped" };
  const reduced = stalled();
  if (reduced !== null) return { kg: reduced, reps: target, why: "reduce: stalled" };
  return { kg, reps: target, why: "repeat" };
}
