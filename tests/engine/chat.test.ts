import { describe, expect, it } from "vitest";
import { chatSummary, duration, type ChatSession } from "../../src/engine/chat.ts";

const set = (kg: number | undefined, reps: number, extra = {}) => ({ ...(kg !== undefined ? { kg } : {}), reps, done: true, ...extra });
const earlier = (id: string, date: string, exercises: ChatSession["exercises"]) => ({ id, date, status: "done" as const, exercises });

describe("a workout to paste into a chat", () => {
  it("says what was done and how it compares with last time", () => {
    const s: ChatSession = {
      id: "b", date: "2026-12-10", status: "done", session: { name: "Day 1" }, readiness: "amber", deload: true,
      startedAt: "2026-12-10T18:00:00.000Z", finishedAt: "2026-12-10T19:05:00.000Z", programme: { week: 3 },
      endedEarly: "Tired", check48h: { status: "settling" }, notes: "Back felt good",
      exercises: [
        { exercise: "bench", name: "Bench press", sets: [set(80, 5, { rpe: 8 }), set(80, 5), set(80, 4, { done: false })] },
        { exercise: "row", name: "DB row", loadPer: "each", sets: [set(30, 10), set(30, 9)] },
        { exercise: "dl", name: "Deadlift", sets: [set(100, 5)] },
        { exercise: "curl", name: "Curl", sets: [set(10, 12)] },
        { exercise: "pull", name: "Pull-up", sets: [set(undefined, 8)] },
        { exercise: "dip", name: "Dip", sets: [set(undefined, 5, { done: false })] },
        { exercise: "plank", name: "Plank", removed: { reason: "Pain" }, sets: [] },
        { exercise: "sit", name: "Sit-up", removed: { reason: null }, sets: [] },
      ],
    };
    const history = [
      earlier("a", "2026-12-03", [
        { exercise: "bench", name: "Bench press", sets: [set(77.5, 5)] },
        { exercise: "row", name: "DB row", sets: [set(30, 8), set(30, 8)] },
        { exercise: "dl", name: "Deadlift", sets: [set(110, 5)] },
        { exercise: "curl", name: "Curl", sets: [set(10, 12)] },
        { exercise: "pull", name: "Pull-up", sets: [set(undefined, 6), { seconds: 20, done: true }] },
      ]),
      earlier("c", "2026-12-10", [{ exercise: "bench", name: "Bench press", sets: [set(60, 5)] }]),
      earlier("z", "2026-12-20", [{ exercise: "pull", name: "Pull-up", sets: [set(undefined, 20)] }]),
    ];
    expect(chatSummary(s, history, { person: "Alex", programme: "Full body", block: "Block 1" })).toBe([
      "Workout: Day 1, Alex, Thu 10 Dec 2026",
      "Programme: Full body, Block 1, week 3 (deload week)",
      "Check-in: Amber",
      "Took: 1 h 5 min",
      "Ended early: Tired",
      "",
      "Exercises (weights are per dumbbell where it says each):",
      "- Bench press: 80kg × 5, 5, RPE 8, -; last time (Thu 3 Dec 2026) 77.5kg × 5: up 2.5kg",
      "- DB row (each): 30kg × 10, 9; last time (Thu 3 Dec 2026) 30kg × 8, 8: 3 more reps",
      "- Deadlift: 100kg × 5; last time (Thu 3 Dec 2026) 110kg × 5: down 10kg",
      "- Curl: 10kg × 12; last time (Thu 3 Dec 2026) 10kg × 12: the same",
      "- Pull-up: 8 reps; last time (Thu 3 Dec 2026) 6, 20s: 2 more reps",
      "- Dip: no sets done",
      "- Plank: removed (Pain)",
      "- Sit-up: removed",
      "",
      "48 hours later: a bit worn but settling",
      "",
      "Notes: Back felt good",
    ].join("\n"));
  });

  it("leaves out what it doesn't know", () => {
    const s: ChatSession = { id: "a", date: "2026-12-10", status: "done", session: { name: "Legs" }, exercises: [{ exercise: "sq", name: "Squat", sets: [set(100, 3)] }] };
    expect(chatSummary(s, [earlier("0", "2026-12-01", [{ exercise: "sq", name: "Squat", sets: [set(100, 5)] }])], { person: "Di" }))
      .toBe("Workout: Legs, Di, Thu 10 Dec 2026\n\nExercises (weights are per dumbbell where it says each):\n- Squat: 100kg × 3; last time (Tue 1 Dec 2026) 100kg × 5: 2 fewer reps");
    expect(chatSummary({ ...s, programme: {} , check48h: { status: "odd" } }, [], { person: "Di", programme: "P" })).toContain("Programme: P\n");
    expect(chatSummary({ ...s, check48h: { status: "odd" } }, [], { person: "Di" })).toContain("48 hours later: odd");
    expect(duration("2026-12-10T18:00:00Z", "2026-12-10T18:48:20Z")).toBe("48 min");
  });
});
