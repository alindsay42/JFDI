import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// From the test thread for targets and progression (whole-app test, chunk 5). Sam runs Block 1's Session A
// at a home gym with a full set of plates down to 1.25kg, unless a test gives other plates.

let day = 1;
type Options = { plates?: number[]; squat?: Record<string, unknown>; progressions?: unknown[]; bodyweight?: boolean };

async function setUp(page: Page, { plates = [25, 20, 15, 10, 5, 2.5, 1.25], squat = {}, progressions = [], bodyweight = false }: Options = {}) {
  day = 1;
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  block1.progressions.push(...progressions);
  Object.assign(block1.workouts[0].items[0].slots[0], squat);
  if (bodyweight) block1.exercises.push(
    { id: "ring-push-up", name: "Ring push-up", measure: "reps", implement: "bodyweight", pattern: "push" },
    { id: "ring-chin-up", name: "Ring chin-up", measure: "reps", implement: "bodyweight", pattern: "pull" },
    { id: "ring-row", name: "Ring row", measure: "reps", implement: "bodyweight", pattern: "pull" });
  if (bodyweight) block1.workouts[0].items.push(
    { type: "single", tier: "tertiary", slots: [{ exercise: "ring-push-up", sets: 3, reps: { min: 6, max: 6 }, progression: "accessory" }] },
    { type: "single", tier: "tertiary", slots: [{ exercise: "ring-chin-up", sets: 3, reps: { min: 3, max: 5 }, progression: "accessory" }] },
    { type: "single", tier: "tertiary", slots: [{ exercise: "ring-row", sets: 3, reps: { min: 8, max: 8 }, progression: "accessory" }] });
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [],
    gyms: [{ id: "home", kit: { format: "jfdi-equipment", formatVersion: 1, name: "Home gym", updatedAt: "2026-12-02T12:00:00Z", items: [
      { id: "barbell", name: "Barbell", kind: "bar", barType: "standard", kg: 20 },
      { id: "plates", name: "Plates", kind: "plates", plates: plates.map((kg) => ({ kg, count: 2 })) },
      { id: "rack", name: "Squat rack", kind: "rack" }, { id: "bench", name: "Bench", kind: "bench" }] } }] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await addPerson(page, "Sam", "Purple");
}

async function addPerson(page: Page, name: string, colour: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: `${name} is on this programme` })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("heading", { name: "Session A" })).toBeVisible();
}

type Sets = Array<{ kg?: number; reps?: number }>;

/** Session A on Green, with the sets given for each exercise; anything else is left. */
async function sessionA(page: Page, exercises: Record<string, Sets>) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  for (const [name, sets] of Object.entries(exercises)) {
    const region = page.getByRole("region", { name, exact: true });
    for (const [i, set] of sets.entries()) {
      if (set.kg !== undefined) await region.getByLabel(`Set ${i + 1} weight`).fill(String(set.kg));
      if (set.reps !== undefined) await region.getByLabel(`Set ${i + 1} reps`).fill(String(set.reps));
      await region.getByRole("button", { name: `Set ${i + 1} done` }).click();
    }
  }
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
}

/** Three days on, past Session B, back to Session A. */
async function nextA(page: Page) {
  day += 3;
  await page.clock.setSystemTime(new Date(`2027-01-${String(day).padStart(2, "0")}T10:00:00`));
  await page.reload();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await expect(page.getByRole("heading", { name: "Session A" })).toBeVisible();
}

const sets = (n: number, set: Sets[number]): Sets => Array.from({ length: n }, () => ({ ...set }));
const today = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });

test("a tie between two weights goes to the lighter one, and so does no weight having the most sets", async ({ page }) => {
  await setUp(page, { squat: { sets: 4 } });
  await sessionA(page, { "Back squat": [{ kg: 35, reps: 5 }, { kg: 35, reps: 5 }, { kg: 30, reps: 5 }, { kg: 30, reps: 5 }] });
  await nextA(page);
  // Two sets each at 35kg and 30kg: the session was at 30kg, all hit, so up 2.5kg
  await expect(today(page, "Back squat")).toContainText("32.5kg · 4 × 5");
  await sessionA(page, { "Back squat": [{ kg: 32.5, reps: 5 }, { kg: 35, reps: 5 }, { kg: 37.5, reps: 5 }, { kg: 40, reps: 5 }] });
  await nextA(page);
  // One set each at four weights: the lightest counts
  await expect(today(page, "Back squat")).toContainText("35kg · 4 × 5");
});

test("with the drop unticked, any number of misses keeps the weight where it is", async ({ page }) => {
  await setUp(page, { progressions: [{ id: "no-drop", type: "linear", incrementKg: 2.5 }], squat: { progression: "no-drop" } });
  for (let i = 0; i < 3; i++) {
    await sessionA(page, { "Back squat": [...sets(4, { reps: 5 }), { reps: 3 }] });
    await nextA(page);
    await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  }
});

test("a small jump goes up to the next weight the gym can load", async ({ page }) => {
  // 0.5kg each time, but the smallest plates are 1.25kg, so a pair: 2.5kg at a time
  await setUp(page, { progressions: [{ id: "half", type: "linear", incrementKg: 0.5 }], squat: { progression: "half" } });
  await sessionA(page, { "Back squat": sets(5, { reps: 5 }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("up");
});

test("Show what I did last time: the target is last time's weight and only moves when you move it", async ({ page }) => {
  await setUp(page);
  await page.goto("./#/programme/strength-block-1");
  await page.getByText("Show what I did last time.").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("link", { name: "Today" }).click();
  await sessionA(page, { "Back squat": sets(5, { reps: 5 }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await sessionA(page, { "Back squat": sets(5, { kg: 32.5, reps: 5 }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveCount(0);
});

test("bodyweight targets: up 1 rep under 6, 2 reps from 6, and far past the target goes to the fewest done", async ({ page }) => {
  await setUp(page, { bodyweight: true });
  await sessionA(page, {
    "Ring push-up": sets(3, { reps: 6 }),
    "Ring chin-up": sets(3, { reps: 5 }),
    "Ring row": [{ reps: 50 }, { reps: 40 }, { reps: 50 }],
  });
  await nextA(page);
  await expect(today(page, "Ring push-up")).toContainText("3 × 8");
  // A range moves up as a range
  await expect(today(page, "Ring chin-up")).toContainText("3 × 4-6");
  await expect(today(page, "Ring row")).toContainText("3 × 40");
  for (const name of ["Ring push-up", "Ring chin-up", "Ring row"]) await expect(today(page, name).locator(".tag")).toHaveText("target up");
});

test("a starting weight is the first target only: once lifted, changing it moves nothing, and nobody else's", async ({ page }) => {
  await setUp(page);
  await page.goto("./#/who");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Alex");
  await page.getByRole("radio", { name: "Green" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Alex");
  await page.goto("./#/programme/strength-block-1");
  await page.getByText("Alex's starting weights").click();
  const alexSquat = page.getByLabel("Back squat: Alex's starting weight");
  await alexSquat.fill("60");
  await alexSquat.blur();
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Alex is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(today(page, "Back squat")).toContainText("60kg · 5 × 5");
  await sessionA(page, { "Back squat": sets(5, { reps: 5 }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("62.5kg · 5 × 5");

  // Changed after it's been done: the target still goes from what was lifted
  await page.goto("./#/programme/strength-block-1");
  await page.getByText("Alex's starting weights").click();
  await alexSquat.fill("40");
  await alexSquat.blur();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(today(page, "Back squat")).toContainText("62.5kg · 5 × 5");

  // Sam hasn't lifted, and still starts from the programme's 30kg
  await page.getByRole("button", { name: "Alex. Change person" }).click();
  await page.getByRole("button", { name: "Sam" }).click();
  await page.getByRole("radio", { name: /Green/ }).check();
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
});

test("a new jump set in the programme applies from what was last lifted", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { "Back squat": sets(5, { reps: 5 }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 5 × 5");
  await page.goto("./#/programme/strength-block-1/session-a");
  await page.getByRole("button", { name: /^Back squat progression:/ }).click();
  await page.locator("select", { has: page.locator("option", { hasText: "10kg" }) }).first().selectOption({ label: "5kg" });
  await expect(page.getByRole("button", { name: /^Back squat progression:/ })).toContainText("+5kg when you hit your reps");
  // Only the squat changes
  await expect(page.getByRole("button", { name: /^Bench press progression:/ })).toContainText("+2.5kg");
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(today(page, "Back squat")).toContainText("35kg · 5 × 5");
});
