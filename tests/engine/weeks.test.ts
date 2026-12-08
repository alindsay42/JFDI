import { describe, expect, it } from "vitest";
import type { DashSession } from "../../src/engine/dashboard.ts";
import { blockRows, dayLevels, mondayOf, notesOn, rollingAverage, weekRows, weeksIn } from "../../src/engine/weeks.ts";
import type { Plan } from "../../src/formats/programme.ts";

let n = 0;
const session = (date: string, over: Partial<DashSession & { deload: boolean }> = {}): DashSession & { deload?: boolean } => ({
  id: `s${++n}`, date, startedAt: `${date}T18:00:00Z`, finishedAt: `${date}T19:00:00Z`, status: "done",
  programme: { id: "p", phase: "base", block: "b1", week: 1 }, session: { name: "A" }, readiness: "green",
  exercises: [{ exercise: "squat", name: "Squat", sets: [{ kg: 100, reps: 5, done: true }] }],
  ...over,
});

describe("weeks", () => {
  it("finds the Monday of a week, and every week a period touches", () => {
    expect(mondayOf("2027-03-03")).toBe("2027-03-01"); // a Wednesday
    expect(mondayOf("2027-03-01")).toBe("2027-03-01");
    expect(mondayOf("2027-03-07")).toBe("2027-03-01"); // a Sunday
    expect(weeksIn("2027-03-03", "2027-03-15")).toEqual(["2027-03-01", "2027-03-08", "2027-03-15"]);
  });

  const free = { type: "free" as const };
  const workout = (w: string) => ({ type: "workout" as const, workout: w });
  const setDays: Plan = { mode: "setDays", weeks: [{ days: { mon: workout("a"), tue: free, wed: workout("b"), thu: free, fri: workout("a"), sat: free, sun: free } }] };
  const adhoc: Plan = { mode: "adhoc", weeks: [{ workouts: ["a", "b"] }, { workouts: ["a", "b", "c"] }] };

  it("sums up each week: workouts done and planned, ended early, swaps, deloads, check-ins, 48-hour answers and walks", () => {
    const sessions = [
      session("2027-03-01", { readiness: "amber", check48h: { status: "settling" } }),
      // A swap later taken out of the workout doesn't count
      session("2027-03-03", { endedEarly: "Out of time", check48h: { status: "worse" }, exercises: [{ exercise: "row", name: "Row", swappedFrom: "cable-row", removed: { reason: "x" }, sets: [] }] }),
      session("2027-03-08", { deload: true, readiness: null, exercises: [{ exercise: "row", name: "Row", swappedFrom: "cable-row", sets: [] }] }),
      session("2027-03-10", { status: "active" }),
      session("2027-02-20"),
    ];
    const days = [
      { date: "2027-03-01", readiness: "green" as const },
      { date: "2027-03-02", readiness: "red" as const, activities: [{ minutes: 30 }, { minutes: 15 }] },
      { date: "2027-03-09", activities: [{}] },
      { date: "2027-02-01", readiness: "red" as const },
    ];
    const rows = weekRows(sessions, days, { from: "2027-03-01", to: "2027-03-10" }, { plan: setDays, startDate: "2027-03-03" });
    expect(rows).toEqual([
      { week: "2027-03-01", done: 2, planned: 2, endedEarly: 1, swaps: 0, deload: false, green: 2, amber: 0, red: 1, same: 0, settling: 1, worse: 1, walks: 1, walkMinutes: 45 },
      { week: "2027-03-08", done: 1, planned: 2, endedEarly: 0, swaps: 1, deload: true, green: 0, amber: 0, red: 0, same: 0, settling: 0, worse: 0, walks: 1, walkMinutes: 0 },
    ]);
  });

  it("plans a number a week only for a programme with set days, from the day it started", () => {
    expect(weekRows([], [], { from: "2027-03-01", to: "2027-03-14" }, { plan: setDays, startDate: "2027-03-03" }).map((r) => r.planned)).toEqual([2, 3]);
    expect(weekRows([], [], { from: "2027-03-01", to: "2027-03-21" }, { plan: adhoc, startDate: "2027-03-03" }).map((r) => r.planned)).toEqual([null, null, null]);
    expect(weekRows([], [], { from: "2027-03-01", to: "2027-03-07" }, null)[0]!.planned).toBeNull();
  });

  it("starts a period from the start at the first thing logged", () => {
    expect(weekRows([session("2027-02-24")], [], { from: null, to: "2027-03-02" }, null).map((r) => r.week)).toEqual(["2027-02-22", "2027-03-01"]);
    expect(weekRows([], [{ date: "2027-03-02" }], { from: null, to: "2027-03-02" }, null).map((r) => r.week)).toEqual(["2027-03-01"]);
    expect(weekRows([], [], { from: null, to: "2027-03-02" }, null).map((r) => r.week)).toEqual(["2027-03-01"]);
  });
});

describe("bodyweight average", () => {
  it("averages the weigh-ins in the 7 days to each one", () => {
    expect(rollingAverage([{ date: "2027-03-08", kg: 80 }, { date: "2027-03-01", kg: 78 }, { date: "2027-03-03", kg: 79 }])).toEqual([
      { date: "2027-03-01", kg: 78, average: 78 },
      { date: "2027-03-03", kg: 79, average: 78.5 },
      { date: "2027-03-08", kg: 80, average: 79.5 },
    ]);
  });
});

describe("blocks", () => {
  it("has a row for each block, with sessions, deloads, ended early, and each lift's first and last sessions that weren't deloads", () => {
    const rows = blockRows([
      session("2027-01-04", { exercises: [{ exercise: "squat", name: "Squat", sets: [{ kg: 100, reps: 5, done: true }] }] }),
      session("2027-01-18", { endedEarly: "Tired", exercises: [{ exercise: "squat", name: "Squat", sets: [{ kg: 110, reps: 5, done: true }] }] }),
      session("2027-01-25", { deload: true, exercises: [{ exercise: "squat", name: "Squat", sets: [{ kg: 60, reps: 5, done: true }] }] }),
      session("2027-02-01", { programme: { id: "p", phase: "base", block: "b2" }, deload: true, exercises: [{ exercise: "bench", name: "Bench", sets: [{ kg: 60, reps: 5, done: true }] }] }),
    ], { from: "2027-01-01", to: "2027-02-28" }, ["squat", "bench"]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ block: "b1", from: "2027-01-04", to: "2027-01-31", sessions: 3, deloadSessions: 1, endedEarly: 1 });
    expect(rows[0]!.lifts).toEqual([{ exercise: "squat", start: 117.6, end: 129.4 }, { exercise: "bench", start: null, end: null }]);
    // A block of nothing but deloads still shows them
    expect(rows[1]!.lifts[1]).toEqual({ exercise: "bench", start: 70.6, end: 70.6 });
  });
});

describe("days and their notes", () => {
  it("has each day's check-in once, the day's own over its session's, in date order", () => {
    const levels = dayLevels(
      [session("2027-03-03", { readiness: "amber" }), session("2027-03-01"), session("2027-03-02", { readiness: null }), session("2027-03-04", { status: "active", readiness: "red" })],
      [{ date: "2027-03-03", readiness: "red" }, { date: "2027-03-05" }, { date: "2027-02-01", readiness: "green" }],
      { from: "2027-03-01", to: "2027-03-31" },
    );
    expect([...levels]).toEqual([["2027-03-01", "green"], ["2027-03-03", "red"]]);
  });

  it("gathers everything written about a day", () => {
    const notes = notesOn("2027-03-03", [
      session("2027-03-03", {
        notes: "Felt flat", endedEarly: "Back tight",
        exercises: [
          { exercise: "squat", name: "Squat", sets: [], notes: "Belt on" } as never,
          { exercise: "row", name: "Row", sets: [], removed: { reason: "Elbow" } } as never,
          { exercise: "curl", name: "Curl", sets: [], removed: { reason: null } } as never,
        ],
      }),
      session("2027-03-03"), // a second workout that day, with nothing written
      session("2027-03-03", { status: "active", notes: "Not this one" }),
      session("2027-03-04", { notes: "Nor this" }),
    ], [{ date: "2027-03-03", notes: "Slept badly", activities: [{ exercise: "walk", notes: "Hilly" }, { notes: "No name" }, { exercise: "walk" }] }], (id) => (id === "walk" ? "Walk" : id));
    expect(notes).toEqual([
      "Slept badly", "A: Felt flat", "A ended early: Back tight", "Squat: Belt on", "Row taken out: Elbow", "Curl taken out", "Walk: Hilly", "Walk: No name",
    ]);
    expect(notesOn("2027-03-09", [], [])).toEqual([]);
    expect(notesOn("2027-03-09", [], [{ date: "2027-03-09", activities: [{ exercise: "walk", notes: "Rain" }] }])).toEqual(["walk: Rain"]);
  });
});
