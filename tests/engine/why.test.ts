import { expect, it } from "vitest";
import { whyBadge } from "../../src/train/why.ts";

it("says why a target is what it is, and what to beat when building reps", () => {
  expect(whyBadge(undefined, [])).toBeUndefined();
  expect(whyBadge("add", [])).toBe("up");
  expect(whyBadge("repeat", [])).toBeUndefined();
  const last = [{ kg: 20, reps: 10, done: true }, { kg: 20, reps: 9, done: true }, { kg: 17.5, reps: 12, done: true }];
  expect(whyBadge("build reps", last, 20)).toBe("beat 19 reps");
  // Not at last time's weight today (a deload, say): nothing to beat
  expect(whyBadge("build reps", last, 15)).toBe("build reps");
  expect(whyBadge("build reps", [{ reps: 8, done: true }, { done: true }])).toBe("beat 8 reps");
  expect(whyBadge("build reps", [{ seconds: 30, done: true }])).toBe("build reps");
  expect(whyBadge("build reps", undefined)).toBe("build reps");
});

it("goes by the weight most sets were at, so a single heavier set doesn't change what to beat", () => {
  const last = [{ kg: 17.5, reps: 6, done: true }, { kg: 15, reps: 8, done: true }, { kg: 15, reps: 7, done: true }];
  expect(whyBadge("build reps", last, 15)).toBe("beat 15 reps");
  expect(whyBadge("more reps", last)).toBe("target up");
});
