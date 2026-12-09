import { describe, expect, it } from "vitest";
import { anyGymHas, missingBars } from "../../src/engine/bars.ts";

const bar = (id: string, barType: string, kg: number) => ({ id, name: id, barType, kg }) as never;
const ex = (id: string, b?: string) => ({ id, ...(b ? { bar: b } : {}) }) as never;
const kit = (...types: string[]) => ({ items: [...types.map((t) => ({ id: t, name: t, kind: "bar", barType: t, kg: 20 })), { id: "rack", name: "Rack", kind: "rack" }] }) as never;

describe("missingBars", () => {
  const brodie = { name: "Full body", equipment: [bar("bar-junior", "junior", 10), bar("bar-standard", "standard", 20)], exercises: [ex("bench", "bar-junior"), ex("squat", "bar-standard"), ex("plank")] };
  const andy = { name: "Strength", equipment: [bar("bar-junior", "junior", 12), bar("bar-ssb", "ssb", 32), bar("bar-log", "log", 30)], exercises: [ex("press", "bar-junior"), ex("ssb-squat", "bar-ssb")] };

  it("lists each bar type the programmes use that the gym hasn't got, with the weight first assumed", () => {
    expect(missingBars([brodie, andy], kit("standard"))).toEqual([
      { barType: "junior", kg: 10, programmes: ["Full body", "Strength"] },
      { barType: "ssb", kg: 32, programmes: ["Strength"] },
    ]);
  });

  it("ignores bars the gym has, and bars a programme lists but no exercise uses", () => {
    expect(missingBars([brodie, andy], kit("standard", "junior", "ssb"))).toEqual([]);
  });

  it("names a programme once, however many of its lifts use the bar", () => {
    const two = { ...brodie, exercises: [ex("bench", "bar-junior"), ex("press", "bar-junior")] };
    expect(missingBars([two], kit())).toEqual([{ barType: "junior", kg: 10, programmes: ["Full body"] }]);
  });
});

describe("anyGymHas", () => {
  it("looks for a bar of the type in any gym", () => {
    expect(anyGymHas([{ kit: kit("standard") }, { kit: kit("junior") }], "junior")).toBe(true);
    expect(anyGymHas([{ kit: kit("standard") }], "junior")).toBe(false);
    expect(anyGymHas([], "standard")).toBe(false);
  });
});
