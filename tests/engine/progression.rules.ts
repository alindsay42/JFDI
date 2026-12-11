import type { RuleTable } from "./rule-table.ts";

// History is most recent first, sessions separated by " | ". Each session is "weight: reps per set".
//   "-" is a set not done; "@9" after a set is its RPE; "17.5x6" is a set at another weight (6 reps at 17.5kg);
//   "x" for the weight is none; "hold:" or "skip:" in front is the readiness day.
export const progressionRules: RuleTable<{ rule: string; target: string; history: string; start: number | null }, string> = {
  title: "Next weight and reps",
  summary:
    "What each exercise asks for next time, from its last sessions in this programme. Linear adds weight when every set hits the reps; " +
    "double builds reps to the top of the range first. Two misses in a row at the same weight drop it 10%. " +
    "A hard set (RPE at or above the hold level), skipped sets, or a readiness hold keep the weight where it is. " +
    "A session's weight is the one most of its sets were done at (the lighter on a tie): a single heavier set is a try, " +
    "and doesn't count as a hit or a miss. Top set and back-off goes by the top set.",
  columns: {
    given: { rule: "Progression", target: "Reps", history: "Last sessions (most recent first)", start: "Starting weight" },
    expected: "Next time",
  },
  rows: [
    { case: "No history: the starting weight", given: { rule: "linear 2.5", target: "5", history: "", start: 30 }, expected: "30kg · start" },
    { case: "No history and no starting weight", given: { rule: "linear 2.5", target: "5", history: "", start: null }, expected: "no weight · start" },
    { case: "Every set done: add weight", given: { rule: "linear 2.5", target: "5", history: "30: 5,5,5,5,5", start: 30 }, expected: "32.5kg · add" },
    { case: "A set short: same weight", given: { rule: "linear 2.5", target: "5", history: "32.5: 5,5,5,4,4", start: 30 }, expected: "32.5kg · repeat" },
    { case: "Two misses in a row: drop 10%", given: { rule: "linear 2.5 stall 2", target: "5", history: "40: 5,5,4 | 40: 5,4,4", start: 30 }, expected: "36kg · reduce: stalled" },
    { case: "Misses at different weights don't count as a stall", given: { rule: "linear 2.5 stall 2", target: "5", history: "40: 5,5,4 | 37.5: 5,4,4", start: 30 }, expected: "40kg · repeat" },
    { case: "Every set done, but the last at RPE 9: hold", given: { rule: "linear 2.5 hold 9", target: "5", history: "40: 5,5,5@9", start: 30 }, expected: "40kg · hold: hard" },
    { case: "Every set done at RPE 8: add", given: { rule: "linear 2.5 hold 9", target: "5", history: "40: 5,5,5@8", start: 30 }, expected: "42.5kg · add" },
    { case: "Sets skipped, none missed: hold, no penalty", given: { rule: "linear 2.5 stall 2", target: "5", history: "40: 5,5,- | 40: 5,4,4", start: 30 }, expected: "40kg · hold: sets skipped" },
    { case: "Amber day set to hold: same weight", given: { rule: "linear 2.5", target: "5", history: "hold: 40: 5,5,5", start: 30 }, expected: "40kg · hold: readiness" },
    { case: "A skipped day doesn't count: goes by the one before", given: { rule: "linear 2.5", target: "5", history: "skip: 40: 5,5,5 | 37.5: 5,5,5", start: 30 }, expected: "40kg · add" },
    { case: "Nothing ticked doesn't count either", given: { rule: "linear 2.5", target: "5", history: "40: -,-,- | 37.5: 5,5,5", start: 30 }, expected: "40kg · add" },
    { case: "Double: top of the range on every set: add, back to the bottom", given: { rule: "double 2.5", target: "8-12", history: "20: 12,12,12", start: 20 }, expected: "22.5kg · add" },
    { case: "Double: in the range: build reps", given: { rule: "double 2.5", target: "8-12", history: "20: 12,10,9", start: 20 }, expected: "20kg · build reps" },
    { case: "Double: below the range twice: drop 10%", given: { rule: "double 2.5 stall 2", target: "8-12", history: "22.5: 8,7,6 | 22.5: 8,7,7", start: 20 }, expected: "20kg · reduce: stalled" },
    { case: "Double: below the range once: repeat", given: { rule: "double 2.5 stall 2", target: "8-12", history: "22.5: 8,7,6", start: 20 }, expected: "22.5kg · repeat" },
    { case: "Double: sets skipped: hold", given: { rule: "double 2.5", target: "8-12", history: "20: 10,9,-", start: 20 }, expected: "20kg · hold: sets skipped" },
    { case: "Slot's own increment: 1kg on the press", given: { rule: "linear 1", target: "5", history: "15.5: 5,5,5", start: 15.5 }, expected: "16.5kg · add" },
    { case: "None: stays where it was", given: { rule: "none", target: "10", history: "12.5: 10,10", start: 10 }, expected: "12.5kg · no change" },
    { case: "One heavier set is a try: the weight is the one most sets were at", given: { rule: "linear 2.5 stall 2", target: "8", history: "15: 17.5x6,8,8 | 15: 6,17.5x7,5", start: 15 }, expected: "17.5kg · add" },
    { case: "A try doesn't stop a stall at the working weight", given: { rule: "linear 2.5 stall 2", target: "5", history: "40: 45x2,5,5,4 | 40: 5,4,4", start: 30 }, expected: "36kg · reduce: stalled" },
    { case: "As many sets at each weight: the lighter", given: { rule: "linear 2.5", target: "5", history: "20: 5,22.5x4", start: 20 }, expected: "22.5kg · add" },
    { case: "A lighter set still counts", given: { rule: "linear 2.5", target: "5", history: "40: 5,5,35x4", start: 30 }, expected: "40kg · repeat" },
    { case: "Top set at RPE 8 or less: add to top and back-off", given: { rule: "top 2.5 @8 85%", target: "3", history: "100: 3@8,3,3", start: 90 }, expected: "102.5kg, back-off 87kg · add" },
    { case: "Top set harder than planned: hold", given: { rule: "top 2.5 @8 85%", target: "3", history: "100: 3@9,3,3", start: 90 }, expected: "100kg, back-off 85kg · hold: hard" },
    { case: "Top set missed twice: drop 10%", given: { rule: "top 2.5 @8 85% stall 2", target: "3", history: "100: 2,3,3 | 100: 2,3,3", start: 90 }, expected: "90kg, back-off 76.5kg · reduce: stalled" },
    { case: "Top set missed once: repeat", given: { rule: "top 2.5 @8 85% stall 2", target: "3", history: "100: 2,3,3", start: 90 }, expected: "100kg, back-off 85kg · repeat" },
    { case: "Top set on a hold day", given: { rule: "top 2.5 @8 85%", target: "3", history: "hold: 100: 3,3,3", start: 90 }, expected: "100kg, back-off 85kg · hold: readiness" },
  ],
};

// History as above, with "x" for no weight. Reps for reps; seconds for time.
export const noWeightRules: RuleTable<{ rule: string; target: string; counts: string; history: string }, string> = {
  title: "Targets with no weight",
  summary:
    "Bodyweight and timed exercises have no weight to add, so the target rises instead. Each session where every set " +
    "reached the top of the target raises it to the fewest done in a set, and by at least a step: 1 rep under 6 reps, " +
    "otherwise 2, or 5 seconds. A range moves up as a whole. A set short, skipped sets, a hard set or a readiness hold " +
    "keep it where it is. Exercises with no progression (None) stay as set.",
  columns: { given: { rule: "Progression", target: "Target", counts: "Counts", history: "Last sessions (most recent first)" }, expected: "Next time" },
  rows: [
    { case: "Every set reached: up 2 reps", given: { rule: "linear 2.5", target: "8", counts: "reps", history: "x: 8,8,8" }, expected: "10 · more reps" },
    { case: "Under 6 reps: up 1", given: { rule: "double 1", target: "2", counts: "reps", history: "x: 3,2,2" }, expected: "3 · more reps" },
    { case: "Well past the target: up to the fewest done", given: { rule: "double 1", target: "8", counts: "reps", history: "x: 16,20,20" }, expected: "16 · more reps" },
    { case: "A set short: same target", given: { rule: "double 1", target: "8", counts: "reps", history: "x: 8,8,7" }, expected: "8 · repeat" },
    { case: "It keeps rising, session by session", given: { rule: "double 1", target: "8", counts: "reps", history: "x: 10,11 | x: 8,8" }, expected: "12 · more reps" },
    { case: "A risen target stays when the last session fell short", given: { rule: "double 1", target: "8", counts: "reps", history: "x: 10,9 | x: 8,8" }, expected: "10 · repeat" },
    { case: "A range moves up as a whole", given: { rule: "double 1", target: "8-12", counts: "reps", history: "x: 12,12,12" }, expected: "10-14 · more reps" },
    { case: "Timed: up 5 seconds", given: { rule: "double 1", target: "30", counts: "seconds", history: "x: 30,32" }, expected: "35s · more reps" },
    { case: "Timed, well past: up to the shortest hold", given: { rule: "double 1", target: "30", counts: "seconds", history: "x: 40,67" }, expected: "40s · more reps" },
    { case: "A hard set holds it", given: { rule: "linear 2.5 hold 9", target: "8", counts: "reps", history: "x: 8,8@9" }, expected: "8 · repeat" },
    { case: "A readiness hold holds it", given: { rule: "double 1", target: "8", counts: "reps", history: "hold: x: 8,8,8" }, expected: "8 · repeat" },
    { case: "Sets skipped: same target", given: { rule: "double 1", target: "8", counts: "reps", history: "x: 8,-" }, expected: "8 · repeat" },
    { case: "No progression: stays as set", given: { rule: "none", target: "8", counts: "reps", history: "x: 12,12" }, expected: "8 · no change" },
    { case: "Distance doesn't grow", given: { rule: "double 1", target: "400", counts: "metres", history: "x: 500,500" }, expected: "400m · repeat" },
  ],
};
