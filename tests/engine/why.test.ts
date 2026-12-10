import { expect, it } from "vitest";
import { whyBadge } from "../../src/train/why.ts";

it("says why a target is what it is, and what to beat when building reps", () => {
  expect(whyBadge(undefined, [])).toBeUndefined();
  expect(whyBadge("add", [])).toBe("up");
  expect(whyBadge("repeat", [])).toBeUndefined();
  expect(whyBadge("build reps", [{ kg: 20, reps: 10, done: true }, { kg: 20, reps: 9, done: true }, { kg: 17.5, reps: 12, done: true }])).toBe("beat 19 reps");
  expect(whyBadge("build reps", [{ reps: 8, done: true }, { done: true }])).toBe("beat 8 reps");
  expect(whyBadge("build reps", [{ seconds: 30, done: true }])).toBe("build reps");
  expect(whyBadge("build reps", undefined)).toBe("build reps");
});
