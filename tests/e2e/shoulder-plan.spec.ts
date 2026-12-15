import { expect, test, type Page } from "@playwright/test";

// A programme that arrives as a backup on its own (no people, no sessions), built like a
// household plan: ad hoc, two workouts taken in turn with at least 2 rest days, one main lift
// each, the shoulder exercises from 0.34.0, and a daily check where Amber is 2 sets of the main
// lift at the same weights and Red is no lifting. Made up for the test; nobody's real plan.

const REBUILD_BACKUP = "tests/fixtures/rebuild-log-backup-sample.json";
const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };
const AT = "2026-12-10T17:30:00Z";

const programme = {
  format: "jfdi-programme",
  formatVersion: 2,
  id: "two-day-strength",
  name: "Two-day strength",
  createdAt: AT,
  updatedAt: AT,
  exercises: [
    { id: "trap-bar-deadlift-high", name: "Trap bar deadlift, high handles", family: "deadlift", measure: "load", implement: "barbell", bar: "bar-trap", pattern: "hinge", muscles: ["glutes", "hamstrings", "quads"], restSec: 180 },
    { id: "box-squat", name: "Box squat", family: "squat", measure: "load", implement: "barbell", bar: "bar-standard", pattern: "squat", muscles: ["quads", "glutes"], restSec: 180 },
    { id: "goblet-squat-to-box", name: "Goblet squat to box", family: "squat", measure: "load", implement: "dumbbell", pattern: "squat", muscles: ["quads", "glutes"], restSec: 90 },
    { id: "prone-y-raise", name: "Prone Y raise", family: "upper-back", measure: "reps", implement: "bodyweight", pattern: "isolation", muscles: ["lower-traps", "rear-delts"], restSec: 45 },
    { id: "push-up-plus", name: "Push-up plus", family: "dip", measure: "reps", implement: "bodyweight", pattern: "push", muscles: ["serratus", "chest", "triceps"] },
  ],
  equipment: [
    { id: "bar-standard", name: "Standard barbell", barType: "standard", kg: 20 },
    { id: "bar-trap", name: "Hex trap bar", barType: "trap", kg: 25 },
  ],
  progressions: [
    { id: "main", type: "double", incrementKg: 2.5, holdIfRpeAtLeast: 9 },
    { id: "none", type: "none" },
  ],
  workouts: [
    {
      id: "workout-a",
      name: "Workout A",
      subtitle: "Hinge",
      items: [
        { type: "single", tier: "primary", restSec: 150, slots: [{ exercise: "trap-bar-deadlift-high", sets: 3, reps: { min: 5, max: 6 }, progression: "main", start: { kg: 45 } }] },
        { type: "single", tier: "secondary", restSec: 45, slots: [{ exercise: "prone-y-raise", sets: 2, reps: { min: 10, max: 12 }, progression: "none" }] },
      ],
    },
    {
      id: "workout-b",
      name: "Workout B",
      subtitle: "Squat",
      items: [
        { type: "single", tier: "primary", restSec: 150, slots: [{ exercise: "box-squat", sets: 3, reps: { min: 6, max: 8 }, progression: "main", start: { kg: 30 }, alternatives: ["goblet-squat-to-box"] }] },
        { type: "single", tier: "secondary", restSec: 60, slots: [{ exercise: "push-up-plus", sets: 2, reps: { min: 8, max: 10 }, progression: "none" }] },
      ],
    },
  ],
  plan: { mode: "adhoc", minRestDays: 2, weeks: [{ workouts: ["workout-a", "workout-b"] }] },
  phases: [{ id: "foundation", name: "Foundation", blocks: [{ id: "block-1", name: "Block 1", weeks: null, deload: { onDemand: true, setsPercent: 60, loadPercent: 70 } }] }],
  readiness: {
    preset: "freshness",
    check48h: true,
    levels: {
      green: { label: "Green", description: "The workout as planned.", rules: [], progressionOnThisDay: "normal" },
      amber: { label: "Amber", description: "One set fewer on the main lift, same weights.", rules: [{ rule: "setsTo", tier: "primary", sets: 2 }], progressionOnThisDay: "hold" },
      red: { label: "Red", description: "No lifting. The workout moves to next time.", rules: [{ rule: "noLifting" }], progressionOnThisDay: "skip" },
    },
  },
};
const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: AT, app: { version: "test" }, profiles: [], programmes: [programme], logs: [] };
const file = { name: "two-day-strength.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) };

async function addPerson(page: Page, name: string, colour: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

const row = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });

test.describe("on the PC", () => {
  test.use(PC);

  test("a programme on its own adds just that programme to a household, and only once", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await page.goto("./#/settings");
    await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
    await page.getByRole("dialog", { name: /^Import into / }).getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("26 new sessions");
    await addPerson(page, "Brodie", "Green");
    await addPerson(page, "Diane", "Purple");

    await page.goto("./#/settings");
    await page.getByTestId("Choose a backup to restore").setInputFiles(file);
    const choose = page.getByRole("dialog", { name: "Restore this backup?" });
    await expect(choose).toContainText("has 0 people and 0 sessions");
    await expect(choose).toContainText("keeps everything on this device and adds 1 programme");
    await choose.getByRole("button", { name: "Add what's missing" }).click();
    await expect(page.getByRole("status")).toContainText("Added 1 programme from the backup");
    await expect(page.getByRole("status")).toContainText("Nothing else changed.");

    // Again: nothing to add
    await page.goto("./#/settings");
    await page.getByTestId("Choose a backup to restore").setInputFiles(file);
    await expect(choose).toContainText("adds nothing, because everything in this backup is already here");
    await choose.getByRole("button", { name: "Add what's missing" }).click();
    await expect(page.getByRole("status")).toContainText("nothing changed");

    // Everyone and Andrew's history as they were, and one copy of the programme
    await page.goto("./#/settings");
    for (const name of ["Andrew", "Brodie", "Diane"]) await expect(page.getByRole("button", { name: `Remove ${name}` })).toBeVisible();
    await page.goto("./#/programme");
    await expect(page.getByText("Two-day strength", { exact: true })).toHaveCount(1);
    await page.goto("./#/who");
    await page.getByRole("button", { name: "Andrew" }).click();
    await page.getByRole("link", { name: "Progress" }).click();
    await expect(page.getByText("26 sessions, 54 days")).toBeVisible();
  });
});

test("the plan on the day: Amber is 2 sets of the main lift and holds it, Red moves the workout on, 2 rest days between", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-04T10:00:00") });
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles(file);
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByLabel("Name").fill("Diane");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Diane");
  await page.goto("./#/programme/two-day-strength");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Diane is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();

  // Green is the workout as written, with its starting weight
  await page.getByRole("radio", { name: /Green/ }).check();
  await expect(page.getByRole("heading", { name: "Workout A" })).toBeVisible();
  await expect(row(page, "Trap bar deadlift, high handles")).toContainText("45kg · 3 × 5-6");
  await expect(row(page, "Prone Y raise")).toContainText("2 × 10-12");

  // Amber: the main lift down to 2 sets, same weight; the rest as planned
  await page.getByRole("radio", { name: /Amber/ }).check();
  await expect(row(page, "Trap bar deadlift, high handles")).toContainText("45kg · 2 × 5-6");
  await expect(row(page, "Prone Y raise")).toContainText("2 × 10-12");

  // Red: no lifting, and Workout A is still next the day after
  await page.getByRole("radio", { name: /Red/ }).check();
  await expect(page.getByRole("heading", { name: "No lifting today" })).toBeVisible();
  await page.clock.setSystemTime(new Date("2027-01-05T10:00:00"));
  await page.reload();
  await page.getByRole("radio", { name: /Amber/ }).check();
  await expect(page.getByRole("heading", { name: "Workout A" })).toBeVisible();

  // An Amber workout: every set at the top of the range, and a light weight on the Y raise
  await page.getByRole("button", { name: "Start workout" }).click();
  const deadlift = page.getByRole("region", { name: "Trap bar deadlift, high handles" });
  await expect(deadlift.getByRole("button", { name: /^Set \d done$/ })).toHaveCount(2);
  for (const n of [1, 2]) {
    await deadlift.getByLabel(`Set ${n} reps`).fill("6");
    await deadlift.getByRole("button", { name: `Set ${n} done` }).click();
  }
  const raise = page.getByRole("region", { name: "Prone Y raise" });
  await raise.getByLabel("Set 1 weight").fill("1");
  await raise.getByRole("button", { name: "Set 1 done" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();

  // Two clear days later: Workout B, with the goblet squat to the box as a swap for the squat
  await page.clock.setSystemTime(new Date("2027-01-08T10:00:00"));
  await page.reload();
  await page.getByRole("radio", { name: /Green/ }).check();
  await expect(page.getByRole("heading", { name: "Workout B" })).toBeVisible();
  await expect(row(page, "Box squat")).toContainText("30kg · 3 × 6-8");
  await expect(row(page, "Push-up plus")).toContainText("2 × 8-10");
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("region", { name: "Box squat" }).getByRole("button", { name: "Swap" }).click();
  await expect(page.getByRole("region", { name: "Box squat" }).getByRole("button", { name: "Goblet squat to box" })).toBeVisible();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();

  // Back to A: the Amber day held the weight, even with every set at 6
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await expect(page.getByRole("heading", { name: "Workout A" })).toBeVisible();
  await expect(row(page, "Trap bar deadlift, high handles")).toContainText("45kg · 3 × 5-6");
  await expect(row(page, "Trap bar deadlift, high handles").locator(".tag")).toHaveText("held");
});
