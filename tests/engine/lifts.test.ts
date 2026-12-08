import { describe, expect, it } from "vitest";
import { impliedMax, liftHistory, newBests, rankLifts, repBests, volumeSeries, type LiftSessionIn } from "../../src/engine/lifts.ts";

const s = (id: string, date: string, exercises: LiftSessionIn["exercises"], over: Partial<LiftSessionIn> = {}): LiftSessionIn =>
  ({ id, date, status: "done", session: { name: "Session A" }, exercises, ...over });
const squat = (sets: Array<[number | undefined, number | undefined, boolean?]>, more: Partial<LiftSessionIn["exercises"][number]> = {}) =>
  ({ exercise: "back-squat", name: "Back squat", sets: sets.map(([kg, reps, done = true]) => ({ kg, reps, done })), ...more });

const sessions: LiftSessionIn[] = [
  s("a", "2027-01-01", [squat([[60, 5], [60, 5], [60, 4, false]])], { notes: "Easy", session: { name: "Session A", subtitle: "Legs" } }),
  s("b", "2027-01-08", [squat([[70, 3], [65, 8]]), { exercise: "bench-press", name: "Bench press", sets: [{ kg: 50, reps: 5, done: true }] }]),
  s("c", "2027-01-15", [squat([[70, 3]], { exercise: "front-squat", name: "Front squat", swappedFrom: "back-squat" })]),
  s("d", "2027-01-22", [squat([[80, 1]], { removed: { reason: "knee" } })]),
  s("e", "2027-01-29", [squat([[75, 2]])], { status: "active" }),
  s("f", "2027-02-05", [{ exercise: "db-row", name: "DB row", loadPer: "each", sets: [{ kg: 20, reps: 10, done: true }, { kg: 20, reps: 10, done: true }] }]),
  s("g", "2027-02-05", [squat([[70, 5], [undefined, 5], [70, undefined]])]),
];

describe("one lift's history", () => {
  it("lists finished sessions with the lift, newest first, sets done and not, and swaps", () => {
    const h = liftHistory(sessions, "back-squat");
    expect(h.map((x) => x.id)).toEqual(["g", "b", "a"]);
    expect(h[2]).toMatchObject({ workout: "Session A · Legs", skipped: 1, loadPer: "total", swappedFrom: null, notes: "Easy" });
    expect(h[2]!.sets).toHaveLength(2);
    const front = liftHistory(sessions, "front-squat");
    expect(front[0]).toMatchObject({ id: "c", swappedFrom: "back-squat", notes: "" });
    expect(liftHistory(sessions, "db-row")[0]!.loadPer).toBe("each");
    // Two on one day: the later one first
    expect(liftHistory([s("x", "2027-01-01", [squat([[50, 5]])]), s("y", "2027-01-01", [squat([[50, 5]])])], "back-squat").map((h) => h.id)).toEqual(["y", "x"]);
  });

  it("finds the best weight for each number of reps, earliest first on a tie", () => {
    const b = repBests(liftHistory(sessions, "back-squat"), 8);
    expect(b.map((x) => x.kg)).toEqual([70, 70, 70, 70, 70, 65, 65, 65]);
    expect(b[0]).toEqual({ reps: 1, kg: 70, date: "2027-01-08", session: "b" });
    expect(b[4]).toEqual({ reps: 5, kg: 70, date: "2027-02-05", session: "g" });
    expect(repBests([], 2)).toEqual([{ reps: 1, kg: null, date: null, session: null }, { reps: 2, kg: null, date: null, session: null }]);
    expect(repBests(liftHistory(sessions, "back-squat"))).toHaveLength(12);
    expect(impliedMax(b[4]!)).toBeCloseTo(82.35, 1);
    expect(impliedMax({ reps: 3, kg: null, date: null, session: null })).toBeNull();
  });

  it("adds up the weight lifted each session, oldest first, both hands for each", () => {
    expect(volumeSeries(liftHistory(sessions, "back-squat"))).toEqual([
      { date: "2027-01-01", session: "a", value: 600 },
      { date: "2027-01-08", session: "b", value: 730 },
      { date: "2027-02-05", session: "g", value: 350 },
    ]);
    expect(volumeSeries(liftHistory(sessions, "db-row"))[0]!.value).toBe(800);
    const bodyweight = liftHistory([s("h", "2027-01-01", [{ exercise: "pull-up", name: "Pull-up", sets: [{ reps: 8, done: true }] }])], "pull-up");
    expect(volumeSeries(bodyweight)).toEqual([]);
  });

  it("marks each new best, not the first", () => {
    expect(newBests([{ value: 50 }, { value: 55 }, { value: 55 }, { value: 52 }, { value: 60 }])).toEqual([false, true, false, false, true]);
    expect(newBests([])).toEqual([]);
  });
});

describe("the main lifts", () => {
  it("ranks by sessions, then lifts with an estimated max, then the heaviest, then name", () => {
    const one = (id: string, sets: Array<{ kg?: number; reps?: number }>) => ({ exercise: id, name: id, sets: sets.map((x) => ({ ...x, done: true })) });
    const ranked = rankLifts([
      s("1", "2027-01-01", [one("curl", [{ kg: 10, reps: 10 }]), one("squat", [{ kg: 100, reps: 5 }]), one("carry", [{ kg: 40 }]), one("bench", [{ kg: 60, reps: 5 }]), one("press", [{ kg: 60, reps: 5 }])]),
      s("2", "2027-01-02", [one("curl", [{ kg: 10, reps: 10 }])]),
    ]);
    expect(ranked.map((l) => l.exercise)).toEqual(["curl", "squat", "bench", "press", "carry"]);
    expect(ranked[1]).toMatchObject({ heaviest: 100, estimated: true });
    expect(ranked[4]).toMatchObject({ heaviest: 0, estimated: false });
  });
});
