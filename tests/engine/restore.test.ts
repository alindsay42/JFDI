import { describe, expect, it } from "vitest";
import type { JFDIBackup } from "../../src/formats/generated/backup.ts";
import { anything, combine, isEmpty, loss, newestSession, ownExercisesApart, sessionCount } from "../../src/engine/restore.ts";

type Log = JFDIBackup["logs"][number];

const session = (id: string, date: string, notes = "") => ({ id, date, notes }) as unknown as Log["sessions"][number];
const day = (date: string, notes = "") => ({ date, notes }) as Log["days"][number];
const weigh = (date: string, kg = 80) => ({ date, kg }) as Log["bodyweight"][number];
const log = (profile: string, parts: Partial<Pick<Log, "sessions" | "days" | "bodyweight">> = {}): Log =>
  ({ format: "jfdi-log", formatVersion: 2, profile, sessions: [], days: [], bodyweight: [], ...parts });

function backup(parts: Partial<JFDIBackup> = {}): JFDIBackup {
  return {
    format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-01T10:00:00.000Z", app: { version: "0.26.0" },
    profiles: [], programmes: [], logs: [], ...parts,
  } as JFDIBackup;
}
const person = (id: string, name = id) => ({ id, name }) as unknown as JFDIBackup["profiles"][number];
const programme = (id: string, name = id) => ({ id, name }) as unknown as JFDIBackup["programmes"][number];
const gym = (id: string) => ({ id, kit: {} }) as unknown as NonNullable<JFDIBackup["gyms"]>[number];
const exercise = (id: string) => ({ id, name: id }) as unknown as NonNullable<JFDIBackup["exercises"]>[number];

const andrew = person("andrew", "Andrew");
const diane = person("diane", "Diane");

describe("isEmpty", () => {
  it("is empty with no one and no history", () => {
    expect(isEmpty(backup())).toBe(true);
    expect(isEmpty(backup({ logs: [log("ghost")] }))).toBe(true);
  });
  it("isn't empty with a person, or any history", () => {
    expect(isEmpty(backup({ profiles: [andrew] }))).toBe(false);
    expect(isEmpty(backup({ logs: [log("x", { sessions: [session("s", "2026-01-01")] })] }))).toBe(false);
    expect(isEmpty(backup({ logs: [log("x", { days: [day("2026-01-01")] })] }))).toBe(false);
    expect(isEmpty(backup({ logs: [log("x", { bodyweight: [weigh("2026-01-01")] })] }))).toBe(false);
  });
});

describe("sessionCount and newestSession", () => {
  it("counts every person's sessions and finds the newest", () => {
    const b = backup({
      logs: [
        log("andrew", { sessions: [session("a", "2026-03-01"), session("b", "2026-05-01")] }),
        log("diane", { sessions: [session("c", "2026-04-01")] }),
      ],
    });
    expect(sessionCount(b)).toBe(3);
    expect(newestSession(b)).toBe("2026-05-01");
  });
  it("has no newest session when there are none", () => {
    expect(newestSession(backup())).toBeNull();
  });
});

describe("combine", () => {
  it("keeps everything on the device and adds only what's missing", () => {
    const here = backup({
      exportedAt: "2026-12-09T11:00:00.000Z",
      profiles: [andrew],
      programmes: [programme("p1", "Rebuild")],
      gyms: [gym("home")],
      logs: [log("andrew", {
        sessions: [session("s1", "2026-10-01", "mine"), session("s3", "2026-12-08")],
        days: [day("2026-10-01", "mine")],
        bodyweight: [weigh("2026-10-01", 90)],
      })],
    });
    const file = backup({
      profiles: [person("andrew", "Old name"), diane],
      programmes: [programme("p1", "Old"), programme("p2", "Diane's plan")],
      gyms: [gym("home"), gym("hotel")],
      exercises: [exercise("own-ab-wheel")],
      logs: [
        log("andrew", {
          sessions: [session("s1", "2026-10-01", "theirs"), session("s2", "2026-10-03")],
          days: [day("2026-10-01", "theirs"), day("2026-10-02")],
          bodyweight: [weigh("2026-10-01", 70), weigh("2026-10-02")],
        }),
        log("diane", { sessions: [session("d1", "2026-10-05")], days: [day("2026-10-05")], bodyweight: [weigh("2026-10-05")] }),
      ],
    });
    const { result, added } = combine(here, file);
    expect(added).toEqual({ people: 1, programmes: 1, sessions: 2, days: 2, weighIns: 2, exercises: 1, gyms: 1 });
    expect(result.exportedAt).toBe(here.exportedAt);
    expect(result.profiles.map((p) => p.name)).toEqual(["Andrew", "Diane"]);
    expect(result.programmes.map((p) => p.name)).toEqual(["Rebuild", "Diane's plan"]);
    expect(result.gyms!.map((g) => g.id)).toEqual(["home", "hotel"]);
    expect(result.exercises!.map((e) => e.id)).toEqual(["own-ab-wheel"]);
    const mine = result.logs.find((l) => l.profile === "andrew")!;
    expect(mine.sessions.map((s) => `${s.id}:${s.notes}`)).toEqual(["s1:mine", "s3:", "s2:"]);
    expect(mine.days.map((d) => d.notes)).toEqual(["mine", ""]);
    expect(mine.bodyweight.map((w) => w.kg)).toEqual([90, 80]);
    expect(result.logs.find((l) => l.profile === "diane")!.sessions).toHaveLength(1);
  });

  it("leaves a person the backup doesn't have as they are", () => {
    const here = backup({ profiles: [andrew], logs: [log("andrew", { sessions: [session("s1", "2026-10-01")] })] });
    const { result, added } = combine(here, backup());
    expect(anything(added)).toBe(false);
    expect(result.logs).toEqual(here.logs);
    expect(result.gyms).toBeUndefined();
    expect(result.exercises).toBeUndefined();
  });
});

describe("own exercises from another device", () => {
  type Ex = NonNullable<JFDIBackup["exercises"]>[number];
  const own = (id: string, name: string, measure = "load", more: Partial<Ex> = {}) =>
    ({ id, name, family: "own", measure, implement: "other", pattern: "core", requires: [], ...more }) as unknown as Ex;
  const usedIn = (exercise: string) => [log("sam", { sessions: [{ id: "s1", date: "2026-10-01", exercises: [{ exercise, sets: [] }] } as unknown as Log["sessions"][number]] })];

  it("one with the same id that counts something else gets its own id, and the backup's history follows it", () => {
    const here = backup({ exercises: [own("own-ab-wheel", "Ab wheel rollout", "time")] });
    const file = backup({
      exercises: [own("own-ab-wheel", "Ab wheel rollout"), own("own-ab-wheel-2", "Other")],
      programmes: [{ id: "p", name: "Sam's", exercises: [{ id: "own-ab-wheel" }] } as unknown as JFDIBackup["programmes"][number]],
      logs: usedIn("own-ab-wheel"),
    });
    const { result, renamed } = combine(here, file);
    expect(result.exercises!.map((e) => `${e.id}:${e.name}:${e.measure}`)).toEqual([
      "own-ab-wheel:Ab wheel rollout:time", "own-ab-wheel-3:Ab wheel rollout (2):load", "own-ab-wheel-2:Other:load",
    ]);
    expect(renamed).toEqual([{ from: "Ab wheel rollout", to: "Ab wheel rollout (2)" }]);
    expect(JSON.stringify(result.programmes[0])).toContain("own-ab-wheel-3");
    expect(result.logs[0]!.sessions[0]!.exercises[0]!.exercise).toBe("own-ab-wheel-3");
  });

  it("the same backup added again brings in nothing more: the copy kept apart before is the one", () => {
    const here = backup({ exercises: [own("own-ab-wheel", "Ab wheel rollout", "time")] });
    const file = backup({
      exercises: [own("own-ab-wheel", "Ab wheel rollout")],
      programmes: [{ id: "p", name: "Sam's", exercises: [{ id: "own-ab-wheel" }] } as unknown as JFDIBackup["programmes"][number]],
      logs: usedIn("own-ab-wheel"),
    });
    const once = combine(here, file).result;
    const twice = combine(once, file);
    expect(twice.result.exercises).toEqual(once.exercises);
    expect(twice.added.exercises).toBe(0);
    expect(twice.renamed).toEqual([]);
    expect(twice.result.logs).toEqual(once.logs);
    // A copy with that sort of id that counts something else, or isn't numbered, doesn't count
    const others = backup({ exercises: [own("own-ab-wheel", "Ab wheel rollout", "time"), own("own-ab-wheel-x", "X"), own("own-ab-wheel-2", "Y", "time")] });
    expect(combine(others, file).result.exercises!.map((e) => e.id)).toEqual(["own-ab-wheel", "own-ab-wheel-x", "own-ab-wheel-2", "own-ab-wheel-3"]);
  });

  it("one renamed since, or the very same, is the device's; one with another id but the same name gets a number", () => {
    const here = backup({ exercises: [own("own-curl", "Hammer curl (own)"), own("own-press", "Press"), own("x", "Hammer curl (own) (2)")] });
    const file = backup({ exercises: [own("own-curl", "Curl, renamed"), own("own-press", "Press"), own("own-curl-b", "hammer curl (own)")], logs: usedIn("own-curl") });
    const apart = ownExercisesApart(here, file);
    expect(apart.renamed).toEqual([{ from: "hammer curl (own)", to: "hammer curl (own) (3)" }]);
    // Only names changed, so the backup's history keeps its ids
    expect(apart.file.logs[0]!.sessions[0]!.exercises[0]!.exercise).toBe("own-curl");
    const { result } = combine(here, file);
    expect(result.exercises!.map((e) => e.name)).toEqual(["Hammer curl (own)", "Press", "Hammer curl (own) (2)", "hammer curl (own) (3)"]);
  });

  it("nothing to keep apart leaves the backup as it is", () => {
    const file = backup({ exercises: [own("a", "A")] });
    expect(ownExercisesApart(backup(), file).file).toBe(file);
    expect(ownExercisesApart(backup(), backup()).renamed).toEqual([]);
  });
});

describe("loss", () => {
  const here = backup({
    profiles: [andrew, diane],
    programmes: [programme("p1", "Rebuild"), programme("p2", "Diane's plan")],
    gyms: [gym("home"), gym("hotel")],
    exercises: [exercise("own-ab-wheel")],
    logs: [
      log("andrew", {
        sessions: [session("s1", "2026-10-01"), session("s2", "2026-12-08")],
        days: [day("2026-10-01"), day("2026-12-08")],
        bodyweight: [weigh("2026-12-08")],
      }),
      log("diane", { sessions: [session("d1", "2026-11-01")], days: [day("2026-11-01")] }),
    ],
  });

  it("counts what's here but not in the backup, and names the people and programmes", () => {
    const file = backup({
      profiles: [andrew],
      programmes: [programme("p1")],
      gyms: [gym("home")],
      logs: [log("andrew", { sessions: [session("s1", "2026-10-01")], days: [day("2026-10-01")] })],
    });
    const l = loss(here, file);
    expect(l.removed).toEqual({ people: 1, programmes: 1, sessions: 2, days: 2, weighIns: 1, exercises: 1, gyms: 1 });
    expect(l.people).toEqual(["Diane"]);
    expect(l.programmes).toEqual(["Diane's plan"]);
    expect(l.older).toEqual({ here: "2026-12-08", file: "2026-10-01" });
    expect(anything(l.removed)).toBe(true);
  });

  it("names a workout under way that would go", () => {
    const active = { id: "a1", date: "2026-12-09", status: "active", session: { name: "Session A" } } as unknown as Log["sessions"][number];
    const stray = { id: "a2", date: "2026-12-09", status: "active", session: { name: "Session B" } } as unknown as Log["sessions"][number];
    const mine = backup({ profiles: [andrew], logs: [log("andrew", { sessions: [active] }), log("ghost", { sessions: [stray] })] });
    expect(loss(mine, backup()).inProgress).toEqual(["Andrew's Session A", "ghost's Session B"]);
    expect(loss(here, backup()).inProgress).toEqual([]);
  });

  it("says when the backup has no sessions at all", () => {
    expect(loss(here, backup()).older).toEqual({ here: "2026-12-08", file: null });
  });

  it("loses nothing when the backup has everything, and isn't older", () => {
    const l = loss(here, here);
    expect(anything(l.removed)).toBe(false);
    expect(l.older).toBeNull();
  });

  it("isn't older when the device has no sessions", () => {
    expect(loss(backup(), here).older).toBeNull();
  });
});
