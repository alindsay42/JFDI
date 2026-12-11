import { describe, expect, it } from "vitest";
import { nextTarget, roundKg, roundKgDown, workingKg, type Next, type Performance, type ProgressionRule, type Unit } from "../../src/engine/progression.ts";
import { noWeightRules, progressionRules } from "./progression.rules.ts";

/** "linear 2.5 hold 9 stall 2", "double 2.5", "top 2.5 @8 85% stall 2", "none" */
export function parseRule(text: string): ProgressionRule {
  const [kind, inc] = text.split(" ");
  const stall = /stall (\d+)/.exec(text);
  const extra = stall ? { stall: { misses: Number(stall[1]), reducePercent: 10 } } : {};
  if (kind === "none") return { type: "none" };
  if (kind === "top") {
    const m = /@(\d+(?:\.\d+)?) (\d+)%/.exec(text)!;
    return { type: "topSetBackoff", incrementKg: Number(inc), topRpe: Number(m[1]), backoffPercent: Number(m[2]), ...extra };
  }
  const hold = /hold (\d+(?:\.\d+)?)/.exec(text);
  return { type: kind as "linear" | "double", incrementKg: Number(inc), ...(hold ? { holdIfRpeAtLeast: Number(hold[1]) } : {}), ...extra };
}

/** "hold: 40: 5,5,5@9 | 37.5: 5,-,45x2" as performances, most recent first. "x" is no weight; "45x2" is a set at its own weight. */
export function parseHistory(text: string): Performance[] {
  if (!text.trim()) return [];
  return text.split("|").map((part) => {
    let s = part.trim();
    let day: Performance["day"] = "normal";
    const d = /^(hold|skip): (.*)$/.exec(s);
    if (d) { day = d[1] as Performance["day"]; s = d[2]!; }
    const [kg, sets] = s.split(":").map((x) => x.trim());
    return {
      day,
      sets: sets!.split(",").map((t) => {
        if (t === "-") return { done: false, ...(kg !== "x" ? { kg: Number(kg) } : {}) };
        const [set, rpe] = t.split("@");
        const [own, reps] = set!.includes("x") ? set!.split("x") : [kg, set];
        return { done: true, reps: Number(reps), ...(rpe ? { rpe: Number(rpe) } : {}), ...(own !== "x" ? { kg: Number(own) } : {}) };
      }),
    };
  });
}

const range = (t: string) => { const [a, b] = t.split("-").map(Number); return { min: a!, max: b ?? a! }; };
const show = (n: Next) => `${n.kg === null ? "no weight" : `${n.kg}kg`}${n.backoffKg !== undefined ? `, back-off ${n.backoffKg}kg` : ""} · ${n.why}`;

describe(progressionRules.title, () => {
  for (const row of progressionRules.rows) {
    it(row.case, () => {
      const g = row.given;
      expect(show(nextTarget(parseRule(g.rule), range(g.target), parseHistory(g.history), g.start))).toBe(row.expected);
    });
  }

  it("keeps the reps target it was given", () => {
    expect(nextTarget({ type: "double", incrementKg: 2.5 }, { min: 8, max: 12 }, [], 20).reps).toEqual({ min: 8, max: 12 });
  });

  it("rounds to the nearest half kilo (reductions round down), never below zero", () => {
    expect([roundKg(36.24), roundKg(36.26), roundKg(-3)]).toEqual([36, 36.5, 0]);
    expect([roundKgDown(20.25), roundKgDown(36), roundKgDown(-1)]).toEqual([20, 36, 0]);
  });
});

describe("sets logged without reps", () => {
  it("count as a miss", () => {
    expect(nextTarget({ type: "linear", incrementKg: 2.5 }, { min: 5, max: 5 }, [{ sets: [{ done: true, kg: 40 }] }], 30).why).toBe("repeat");
  });
});

describe(noWeightRules.title, () => {
  const units: Record<string, string> = { reps: "", seconds: "s", metres: "m" };
  const shown = (n: Next, unit: string) => {
    const r = n.reps.min === n.reps.max ? `${n.reps.max}` : `${n.reps.min}-${n.reps.max}`;
    return `${r}${units[unit]} · ${n.why}`;
  };
  for (const row of noWeightRules.rows) {
    it(row.case, () => {
      const g = row.given;
      const n = nextTarget(parseRule(g.rule), range(g.target), parseHistory(g.history), null, g.counts as Unit);
      expect(n.kg).toBeNull();
      expect(shown(n, g.counts)).toBe(row.expected);
    });
  }

  it("skips weighted sessions when working out a no-weight target", () => {
    // The last session had no weight; an older one was weighted, so it doesn't raise the target
    expect(nextTarget(parseRule("double 1"), range("8"), parseHistory("x: 7,8 | 10: 8,8"), null).reps).toEqual(range("8"));
  });

  it("top set and back-off with no weight: rises the same way", () => {
    expect(nextTarget(parseRule("top 2.5 @8 85%"), range("5"), parseHistory("x: 5,5"), null).reps).toEqual(range("6"));
  });
});

describe("a session's working weight", () => {
  it("is the weight most sets were done at, the lighter on a tie, ignoring sets not done", () => {
    expect(workingKg(parseHistory("15: 17.5x6,8,8")[0]!)).toBe(15);
    expect(workingKg(parseHistory("20: 5,22.5x4")[0]!)).toBe(20);
    expect(workingKg(parseHistory("22.5: 5,20x4")[0]!)).toBe(20);
    expect(workingKg({ sets: [{ done: false, kg: 50 }, { done: true, kg: 40, reps: 5 }] })).toBe(40);
    expect(workingKg(parseHistory("x: 8,8")[0]!)).toBeNull();
  });

  it("top set and back-off goes by the top set", () => {
    expect(nextTarget(parseRule("top 2.5 @8 85%"), range("3"), parseHistory("85: 100x3@8,3,3"), 90).kg).toBe(102.5);
  });
});

describe("sets logged with no weight, for an exercise with a starting weight", () => {
  it("go by the starting weight", () => {
    expect(nextTarget(parseRule("linear 2.5"), range("8"), parseHistory("x: 8,8"), 15)).toMatchObject({ kg: 17.5, why: "add" });
  });
});
