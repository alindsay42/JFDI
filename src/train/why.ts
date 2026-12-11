// Why a target is what it is, in a word or two: shown beside it on Today and during the workout.
import { workingKg, type Next } from "../engine/progression.ts";
import type { LoggedSet } from "../engine/progress.ts";

export const WHY: Partial<Record<Next["why"], string>> = {
  add: "up", "reduce: stalled": "down 10%", "hold: hard": "held: last time was hard", "hold: sets skipped": "held: sets skipped",
  "hold: readiness": "held", "build reps": "build reps", "new block": "new block", "more reps": "target up",
};

/**
 * The badge for a target. Building reps at the same weight as last time (the one most sets were done at), it
 * says what to beat: the reps done last time at that weight, all sets together ("beat 27 reps"). At another
 * weight today (a deload, or one changed by hand) that's no target, so it just says it's building reps.
 */
export function whyBadge(why: Next["why"] | undefined, last: LoggedSet[] | undefined, kg?: number): string | undefined {
  if (!why) return undefined;
  if (why === "build reps" && last?.length) {
    const top = workingKg({ sets: last.map((x) => ({ ...x, done: true })) }) ?? 0;
    if ((kg ?? 0) !== top) return WHY[why];
    const reps = last.filter((x) => (x.kg ?? 0) === top).reduce((n, x) => n + (x.reps ?? 0), 0);
    if (reps > 0) return `beat ${reps} reps`;
  }
  return WHY[why];
}
