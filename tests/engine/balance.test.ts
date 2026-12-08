import { describe, expect, it } from "vitest";
import { balanceTotals, balanceWeeks, GROUP_NAME, GROUPS, groupOf, otherPeriod, pullPerPush, summary } from "../../src/engine/balance.ts";
import type { DashSession } from "../../src/engine/dashboard.ts";

let n = 0;
const session = (date: string, exercises: DashSession["exercises"], over: Partial<DashSession> = {}): DashSession => ({
  id: `s${++n}`, date, startedAt: `${date}T18:00:00Z`, finishedAt: `${date}T19:00:00Z`, status: "done",
  programme: null, session: { name: "A" }, readiness: "green", exercises, ...over,
});
const PATTERNS: Record<string, string> = { squat: "squat", bench: "push", row: "pull", curl: "isolation", carry: "carry" };
const patternOf = (id: string) => PATTERNS[id];

describe("balance", () => {
  it("names every kind of movement, and puts anything else with the rest", () => {
    for (const g of GROUPS) expect(GROUP_NAME[g]).toBeTruthy();
    expect(groupOf("push")).toBe("push");
    expect(groupOf("isolation")).toBe("other");
    expect(groupOf(undefined)).toBe("other");
  });

  it("adds up sets and weight lifted each week by kind of movement, and how long sessions took", () => {
    const weeks = balanceWeeks([
      session("2027-03-01", [
        { exercise: "squat", name: "Squat", sets: [{ kg: 100, reps: 5, done: true }, { kg: 100, reps: 5, done: false }] },
        { exercise: "bench", name: "Bench", sets: [{ kg: 60, reps: 5, done: true }] },
        { exercise: "carry", name: "Carry", loadPer: "each", sets: [{ kg: 20, done: true }] },
        { exercise: "curl", name: "Curl", removed: { reason: "elbow" }, sets: [{ kg: 10, reps: 10, done: true }] },
      ]),
      session("2027-03-03", [{ exercise: "row", name: "Row", loadPer: "each", sets: [{ kg: 20, reps: 10, done: true }, { kg: 20.5, reps: 10, done: true }] }], { finishedAt: "2027-03-03T19:30:00Z" }),
      session("2027-03-09", [{ exercise: "mystery", name: "?", sets: [{ reps: 10, done: true }] }], { finishedAt: null }),
      session("2027-03-10", [], { status: "active" }),
    ], { from: "2027-03-01", to: "2027-03-14" }, patternOf);
    expect(weeks).toHaveLength(2);
    expect(weeks[0]).toMatchObject({ week: "2027-03-01", sessions: 2, minutes: 75 });
    expect(weeks[0]!.sets).toMatchObject({ squat: 1, push: 1, pull: 2, carry: 1, other: 0 });
    expect(weeks[0]!.kg).toMatchObject({ squat: 500, push: 300, pull: 810, carry: 0 });
    expect(weeks[1]).toMatchObject({ week: "2027-03-08", sessions: 1, minutes: null });
    expect(weeks[1]!.sets.other).toBe(1);

    const totals = balanceTotals(weeks);
    expect(totals.sets).toMatchObject({ squat: 1, push: 1, pull: 2, other: 1 });
    expect(totals.kg.pull).toBe(810);
    expect(pullPerPush(totals.sets)).toBe(2);
    expect(pullPerPush({ ...totals.sets, push: 0 })).toBeNull();
  });

  it("starts all time at the first session, or at the end when there's none", () => {
    expect(balanceWeeks([session("2027-03-03", [])], { from: null, to: "2027-03-10" }, patternOf).map((w) => w.week)).toEqual(["2027-03-01", "2027-03-08"]);
    expect(balanceWeeks([], { from: null, to: "2027-03-10" }, patternOf).map((w) => w.week)).toEqual(["2027-03-08"]);
  });
});

describe("compare", () => {
  it("sums a person up over a period, with each lift's best estimated max", () => {
    const s = summary([
      session("2027-03-01", [{ exercise: "squat", name: "Squat", sets: [{ kg: 100, reps: 5, done: true }] }], { readiness: "amber" }),
      session("2027-03-08", [{ exercise: "squat", name: "Squat", sets: [{ kg: 90, reps: 5, done: true }] }]),
      session("2026-12-01", [{ exercise: "squat", name: "Squat", sets: [{ kg: 200, reps: 5, done: true }] }]),
    ], [{ date: "2027-03-02", readiness: "red" }], { from: "2027-03-01", to: "2027-03-14" }, ["squat", "bench"]);
    expect(s).toEqual({ done: 2, perWeek: 1, volumeKg: 950, levels: { green: 1, amber: 1, red: 1 }, lifts: { squat: 117.6, bench: null } });
    // Sets of more than 15 reps give no estimate
    const long = summary([session("2027-03-01", [{ exercise: "squat", name: "Squat", sets: [{ kg: 60, reps: 20, done: true }] }])], [], { from: "2027-03-01", to: "2027-03-14" }, ["squat"]);
    expect(long.lifts.squat).toBeNull();
  });

  it("finds the period before, or the same dates a year before", () => {
    const r = { from: "2027-03-01", to: "2027-03-14" };
    expect(otherPeriod(r, "before")).toEqual({ from: "2027-02-15", to: "2027-02-28" });
    expect(otherPeriod(r, "lastYear")).toEqual({ from: "2026-03-02", to: "2026-03-15" });
    expect(otherPeriod({ from: null, to: "2027-03-14" }, "lastYear")).toEqual({ from: null, to: "2026-03-15" });
    expect(otherPeriod({ from: null, to: "2027-03-14" }, "before")).toBeNull();
  });
});
