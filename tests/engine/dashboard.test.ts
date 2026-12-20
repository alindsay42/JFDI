import { describe, expect, it } from "vitest";
import {
  blockBands, headline, inRange, matches, percentChange, thinOut, periodRange, PERIODS, PERIOD_NAMES, previousRange, searchRange, sessionRow, sessionRows, sortRows, toCsv, withoutDeloads,
  type DashSession, type SessionRow,
} from "../../src/engine/dashboard.ts";
import type { Plan } from "../../src/formats/programme.ts";

const TODAY = "2027-03-10";
let n = 0;
function session(date: string, over: Partial<DashSession> = {}): DashSession {
  n++;
  return {
    id: `s${n}`, date, startedAt: `${date}T18:00:00Z`, finishedAt: `${date}T18:50:00Z`, status: "done",
    programme: { id: "p", phase: "base", block: "b1", week: 1 },
    session: { name: "Session A" }, readiness: "green",
    exercises: [{ exercise: "squat", name: "Back squat", sets: [{ kg: 100, reps: 5, done: true }, { kg: 100, reps: 5, done: false }] }],
    ...over,
  };
}

describe("dashboard periods", () => {
  const active = { programme: "p", startDate: "2027-01-04" };
  const history = [
    session("2026-12-20", { programme: null }),
    session("2027-01-05", { programme: { id: "p", phase: "base", block: "b1", week: 1 } }),
    session("2027-02-01", { programme: { id: "p", phase: "base", block: "b2", week: 5 } }),
    session("2027-02-20", { programme: { id: "p", phase: "build", block: "b3", week: 7 } }),
    session("2027-03-01", { programme: { id: "p", phase: "build", block: "b3", week: 9 } }),
    session("2027-03-05", { programme: { id: "p", phase: "build", block: "b4", week: 10 } }),
    session("2027-03-08", { programme: { id: "p", phase: "build", block: "b4", week: 10 }, status: "active" }),
  ];

  it("has a name for every period", () => {
    for (const p of PERIODS) expect(PERIOD_NAMES[p]).toBeTruthy();
  });

  it("runs the programme from its start, and the phase or block from the first session in the current one", () => {
    expect(periodRange("programme", TODAY, history, active)).toEqual({ from: "2027-01-04", to: TODAY });
    expect(periodRange("phase", TODAY, history, active)).toEqual({ from: "2027-02-20", to: TODAY });
    expect(periodRange("block", TODAY, history, active)).toEqual({ from: "2027-03-05", to: TODAY });
    // Back to the block before: a run, not every session with the same name
    const back = [...history, session("2027-03-09", { programme: { id: "p", phase: "build", block: "b3", week: 11 } })];
    expect(periodRange("block", TODAY, back, active)).toEqual({ from: "2027-03-09", to: TODAY });
    // Nothing done in the programme yet: phase and block are the programme so far
    expect(periodRange("block", TODAY, [], active)).toEqual({ from: "2027-01-04", to: TODAY });
    // No programme: the last 12 weeks
    expect(periodRange("phase", TODAY, history, null)).toEqual({ from: "2026-12-17", to: TODAY });
  });

  it("counts back whole days for the fixed periods, and takes any two dates in either order", () => {
    expect(periodRange("4w", TODAY, [], null)).toEqual({ from: "2027-02-11", to: TODAY });
    expect(periodRange("6m", TODAY, [], null).from).toBe("2026-09-10");
    expect(periodRange("year", TODAY, [], null).from).toBe("2026-03-11");
    expect(periodRange("all", TODAY, [], null)).toEqual({ from: null, to: TODAY });
    expect(periodRange("custom", TODAY, [], null, { from: "2027-02-01", to: "2027-01-01" })).toEqual({ from: "2027-01-01", to: "2027-02-01" });
    expect(periodRange("custom", TODAY, [], null, { from: "2027-01-01" })).toEqual({ from: "2027-01-01", to: TODAY });
    expect(periodRange("custom", TODAY, [], null)).toEqual({ from: null, to: TODAY });
  });

  it("knows what's in a period, and the period of the same length before it", () => {
    const r = { from: "2027-03-01", to: "2027-03-10" };
    expect(inRange("2027-03-01", r)).toBe(true);
    expect(inRange("2027-02-28", r)).toBe(false);
    expect(inRange("2027-03-11", r)).toBe(false);
    expect(inRange("1999-01-01", { from: null, to: TODAY })).toBe(true);
    expect(previousRange(r)).toEqual({ from: "2027-02-19", to: "2027-02-28" });
    expect(previousRange({ from: null, to: TODAY })).toBeNull();
  });
});

describe("the sessions table", () => {
  it("searches the whole history unless asked to keep to the period", () => {
    const r = { from: "2026-03-01", to: "2026-03-31" };
    expect(searchRange(r, "squat", false, "2026-12-20")).toEqual({ from: null, to: "2026-12-20" });
    expect(searchRange(r, "squat", true, "2026-12-20")).toBe(r);
    expect(searchRange(r, "  ", false, "2026-12-20")).toBe(r);
    expect(searchRange(r, "", false, "2026-12-20")).toBe(r);
    // A period that runs past today (dates typed in) keeps its end
    expect(searchRange({ from: null, to: "2027-01-05" }, "squat", false, "2026-12-20")).toEqual({ from: null, to: "2027-01-05" });
  });

  it("sums up a session: sets done, weight lifted (both hands for each), time, swaps and answers", () => {
    const row = sessionRow(session("2027-03-01", {
      session: { name: "Session B", subtitle: "Pull" },
      exercises: [
        { exercise: "row", name: "Dumbbell row", loadPer: "each", swappedFrom: "cable-row", sets: [{ kg: 20, reps: 10, done: true }] },
        { exercise: "plank", name: "Plank", sets: [{ done: true }] },
        { exercise: "curl", name: "Curl", removed: { reason: "elbow" }, sets: [{ kg: 10, reps: 10, done: true }] },
      ],
      notes: "Felt strong", endedEarly: "Out of time", check48h: { status: "worse" },
    }));
    expect(row).toMatchObject({
      workout: "Session B", subtitle: "Pull", week: 1, setsDone: 2, volumeKg: 400, minutes: 50, swaps: 1,
      endedEarly: "Out of time", after: "worse", notes: "Felt strong", exercises: ["Dumbbell row", "Plank"],
    });
    const bare = sessionRow(session("2027-03-02", { programme: null, finishedAt: null, readiness: null }));
    expect(bare).toMatchObject({ week: null, minutes: null, endedEarly: null, after: null, notes: "", subtitle: "" });
    // Left open overnight: no time taken
    expect(sessionRow(session("2027-03-03", { finishedAt: "2027-03-04T09:00:00Z" })).minutes).toBeNull();
  });

  it("lists finished sessions in a period, newest first, and searches every word", () => {
    const all = [session("2027-03-01"), session("2027-03-05", { notes: "Knee niggle" }), session("2027-03-06", { status: "active" }), session("2027-01-01")];
    const rows = sessionRows(all, { from: "2027-02-01", to: TODAY });
    expect(rows.map((r) => r.date)).toEqual(["2027-03-05", "2027-03-01"]);
    expect(matches(rows[0]!, "knee")).toBe(true);
    expect(matches(rows[0]!, "squat KNEE")).toBe(true);
    expect(matches(rows[0]!, "knee bench")).toBe(false);
    expect(matches(rows[1]!, "")).toBe(true);
  });

  const rows: SessionRow[] = [
    sessionRow(session("2027-03-01", { readiness: "amber", check48h: { status: "settling" } })),
    sessionRow(session("2027-03-02", { readiness: null, session: { name: "Alpha" } })),
    sessionRow(session("2027-03-03", { readiness: "green", finishedAt: null })),
    sessionRow(session("2027-03-04", { readiness: "red", check48h: { status: "same" } })),
  ];

  it("sorts by any column, with blanks last either way and newest first on a tie", () => {
    const dates = (rs: SessionRow[]) => rs.map((r) => r.date.slice(8));
    expect(dates(sortRows(rows, "date", "asc"))).toEqual(["01", "02", "03", "04"]);
    expect(dates(sortRows(rows, "date", "desc"))).toEqual(["04", "03", "02", "01"]);
    expect(dates(sortRows(rows, "readiness", "asc"))).toEqual(["03", "01", "04", "02"]);
    expect(dates(sortRows(rows, "readiness", "desc"))).toEqual(["04", "01", "03", "02"]);
    expect(dates(sortRows(rows, "workout", "asc"))).toEqual(["02", "04", "03", "01"]);
    expect(dates(sortRows(rows, "minutes", "asc"))).toEqual(["04", "02", "01", "03"]);
    expect(dates(sortRows(rows, "after", "desc"))).toEqual(["01", "04", "03", "02"]);
  });

  it("copies the table for a spreadsheet, quoting what needs it", () => {
    const csv = toCsv([
      sessionRow(session("2027-03-01", { session: { name: "Session A", subtitle: "Legs" }, notes: 'Said "go", then, stopped', check48h: { status: "same" } })),
      sessionRow(session("2027-03-02", { programme: null, readiness: null, finishedAt: null })),
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Date,Workout,Programme week,Check-in,Sets done,Weight lifted (kg),Minutes,Swaps,Ended early,48-hour check,Notes");
    expect(lines[1]).toBe('2027-03-01,Session A · Legs,1,Green,1,500,50,0,,Same as usual,"Said ""go"", then, stopped"');
    expect(lines[2]).toBe("2027-03-02,Session A,,,1,500,,0,,,");
    expect(lines[3]).toBe("");
  });
});

describe("headline numbers", () => {
  const free = { type: "free" as const };
  const week = { days: { mon: { type: "workout" as const, workout: "a" }, tue: free, wed: { type: "workout" as const, workout: "b" }, thu: free, fri: free, sat: { type: "rest" as const }, sun: free } };
  const plan: Plan = { mode: "setDays", weeks: [week] };

  it("counts workouts against the programme's days, weight lifted against the period before, and each day's check once", () => {
    const sessions = [
      session("2027-03-01", { readiness: "amber" }), // Monday
      session("2027-03-03"),
      session("2027-03-08", { readiness: "red" }),
      session("2027-02-25"), // the period before
    ];
    const days = [{ date: "2027-03-01", readiness: "green" as const }, { date: "2027-03-02", readiness: "amber" as const }, { date: "2027-03-04" }];
    const h = headline(sessions, days, { from: "2027-03-01", to: "2027-03-10" }, { plan, startDate: "2027-02-22" });
    expect(h.done).toBe(3);
    expect(h.planned).toBe(4); // Mon 1, Wed 3, Mon 8, Wed 10
    expect(h.volumeKg).toBe(1500);
    expect(h.volumeChange).toBe(200);
    expect(h.fewBefore).toBe(false);
    // The day's own check wins over the session's
    expect(h.levels).toEqual({ green: 2, amber: 1, red: 1 });
    expect(h.perWeek).toBe(2.1);
  });

  it("starts counting planned days at the programme's start, and has none to count for a plan without set days", () => {
    const h = headline([], [], { from: "2027-02-01", to: "2027-03-10" }, { plan, startDate: "2027-03-08" });
    expect(h.planned).toBe(2);
    expect(h.volumeChange).toBeNull();
    expect(h.fewBefore).toBe(false);
    // 2 workouts the period before against 9 now: too few to give a percentage
    const many = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07", "2027-03-08", "2027-03-09", "2027-02-25", "2027-02-26"].map((d) => session(d));
    const thin = headline(many, [], { from: "2027-03-01", to: "2027-03-10" }, null);
    expect(thin).toMatchObject({ done: 9, fewBefore: true, volumeChange: null });
    const adhoc: Plan = { mode: "adhoc", weeks: [{ workouts: ["a"] }] };
    expect(headline([], [], { from: null, to: TODAY }, { plan: adhoc, startDate: "2027-03-08" }).planned).toBeNull();
    expect(headline([], [], { from: null, to: TODAY }, null).planned).toBeNull();
  });

  it("averages per week from the first session for all time, and over at least a week", () => {
    const h = headline([session("2027-02-24"), session("2027-03-10")], [], { from: null, to: TODAY }, null);
    expect(h.perWeek).toBe(0.9);
    expect(headline([session(TODAY)], [], { from: TODAY, to: TODAY }, null).perWeek).toBe(1);
    expect(headline([], [], { from: null, to: TODAY }, null).perWeek).toBe(0);
  });
});

describe("strength charts", () => {
  it("draws the lines without deload weeks", () => {
    type S = { id: string; deload?: boolean };
    const a: S = { id: "a", deload: false }, b: S = { id: "b", deload: true }, c: S = { id: "c" };
    expect(withoutDeloads<S>([a, b, c])).toEqual([a, c]);
    expect(withoutDeloads([])).toEqual([]);
  });

  it("shades each block trained in, from its first session until the next block starts", () => {
    const r = { from: "2027-01-01", to: "2027-03-31" };
    const bands = blockBands([
      session("2027-03-20", { programme: { id: "p", phase: "build", block: "b3" } }),
      session("2027-01-05", { programme: { id: "p", phase: "base", block: "b1" } }),
      session("2027-01-19", { programme: { id: "p", phase: "base", block: "b1" } }),
      session("2027-02-02", { programme: { id: "p", block: "b2" } }),
      session("2027-02-10", { programme: null }),
      session("2027-02-16", { programme: { id: "p", phase: "base", block: "b1" } }),
      session("2027-03-01", { programme: { id: "p", phase: "base", block: "b1" }, status: "active" }),
      session("2026-12-01", { programme: { id: "p", phase: "base", block: "b0" } }),
    ], r);
    expect(bands).toEqual([
      { from: "2027-01-05", to: "2027-02-01", programme: "p", phase: "base", block: "b1" },
      { from: "2027-02-02", to: "2027-02-09", programme: "p", phase: null, block: "b2" },
      // No programme on 10 Feb: a gap; then block 1 again is a new band
      { from: "2027-02-16", to: "2027-03-19", programme: "p", phase: "base", block: "b1" },
      { from: "2027-03-20", to: "2027-03-31", programme: "p", phase: "build", block: "b3" },
    ]);
    expect(blockBands([], r)).toEqual([]);
    expect(blockBands([session("2027-01-05", { programme: null })], r)).toEqual([]);
  });

  it("puts each value as its change since the first", () => {
    expect(percentChange([{ value: 80 }, { value: 88 }, { value: 76 }]).map((p) => p.change)).toEqual([0, 10, -5]);
    expect(percentChange([{ value: 0 }, { value: 5 }]).map((p) => p.change)).toEqual([0, 0]);
    expect(percentChange([])).toEqual([]);
  });

  it("keeps every point over 6 months, and the best of each week over longer", () => {
    const pts = [
      { date: "2026-01-05", value: 80 }, { date: "2026-01-07", value: 85 }, { date: "2026-01-08", value: 70 }, // Mon to Thu of one week
      { date: "2026-01-11", value: 90 }, // its Sunday
      { date: "2026-01-12", value: 82 }, // the next Monday
    ];
    expect(thinOut(pts, { from: "2025-12-01", to: "2026-03-01" })).toEqual(pts);
    expect(thinOut(pts, { from: "2025-06-01", to: "2026-03-01" }).map((p) => p.date)).toEqual(["2026-01-11", "2026-01-12"]);
    expect(thinOut(pts, { from: null, to: "2027-03-01" }).map((p) => p.date)).toEqual(["2026-01-11", "2026-01-12"]);
    expect(thinOut([], { from: null, to: "2027-03-01" })).toEqual([]);
  });
});
