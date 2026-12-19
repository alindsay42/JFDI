import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// How targets move: a heavier try doesn't count, bodyweight and timed targets rise, and a landmine counts
// only its plates. One person runs Block 1's Session A, with a landmine press added in the version that
// copied the exercise before the library said only the plates count.

let day = 1;
async function setUp(page: Page, { plates, topSet }: { plates?: number[]; topSet?: boolean } = {}) {
  day = 1;
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  block1.exercises.push({ id: "landmine-press", name: "Landmine press", family: "vertical-press", measure: "load", implement: "barbell", pattern: "push", bar: "bar-standard" });
  block1.workouts[0].items.splice(1, 0, { type: "single", tier: "secondary", slots: [{ exercise: "landmine-press", sets: 3, reps: { min: 8, max: 8 }, progression: "linear-2-5", start: { kg: "bar" } }] });
  // From the test thread: ring rows grow, and a deep squat hold is on Stays the same
  block1.exercises.push(
    { id: "ring-row", name: "Ring row", measure: "reps", implement: "bodyweight", pattern: "pull" },
    { id: "deep-squat-hold", name: "Deep squat hold", measure: "time", implement: "bodyweight", pattern: "squat" });
  block1.workouts[0].items.push(
    { type: "single", tier: "tertiary", slots: [{ exercise: "ring-row", sets: 3, reps: { min: 8, max: 8 }, progression: "accessory" }] },
    { type: "single", tier: "tertiary", slots: [{ exercise: "deep-squat-hold", sets: 3, seconds: { min: 20, max: 20 }, progression: "none" }] });
  if (topSet) {
    block1.progressions.push({ id: "top", type: "topSetBackoff", incrementKg: 2.5, topRpe: 8, backoffPercent: 85 });
    block1.workouts[0].items[0].slots[0].progression = "top";
  }
  const backup: Record<string, unknown> = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  if (plates) backup.gyms = [{ id: "home", kit: { format: "jfdi-equipment", formatVersion: 1, name: "Home gym", updatedAt: "2026-12-02T12:00:00Z", items: [
    { id: "barbell", name: "Barbell", kind: "bar", barType: "standard", kg: 20 },
    { id: "plates", name: "Plates", kind: "plates", plates: plates.map((kg) => ({ kg, count: 2 })) },
    { id: "rack", name: "Squat rack", kind: "rack" }, { id: "bench", name: "Bench", kind: "bench" }] } }];
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByLabel("Name").fill("Sam");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Sam is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
}

async function start(page: Page) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
}

async function finish(page: Page) {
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

const today = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });

test("one heavier set is a try: the weight goes up from the one most sets were at", async ({ page }) => {
  await setUp(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await start(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  // A try at 35kg for 3, then 4 sets of 5 at 30kg
  await squat.getByLabel("Set 1 weight").fill("35");
  await squat.getByLabel("Set 1 reps").fill("3");
  for (const n of [1, 2, 3, 4, 5]) await squat.getByRole("button", { name: `Set ${n} done` }).click();
  await finish(page);
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("up");
});

test("a timed exercise's target rises once every set reaches the top", async ({ page }) => {
  await setUp(page);
  await expect(today(page, "Plank")).toContainText("30-45s");
  await start(page);
  const group = page.locator(".card", { hasText: "Plank" }).first();
  for (const r of [0, 1, 2]) {
    const round = group.locator(".round").nth(r);
    await round.getByLabel("Plank sec").fill(r === 0 ? "50" : "60");
    await round.getByRole("button", { name: "Plank done" }).click();
  }
  await finish(page);
  await nextA(page);
  // Every hold reached 45s; the shortest was 50s, 5 past the top, so the range moves up 5
  await expect(today(page, "Plank")).toContainText("35-50s");
  await expect(today(page, "Plank").locator(".tag")).toHaveText("target up");
  await start(page);
  await expect(page.locator(".group-why")).toContainText("Plank target up");
});

test("a landmine counts only the plates: the empty bar is 0kg, even in a programme made before", async ({ page }) => {
  await setUp(page);
  await expect(today(page, "Landmine press")).toContainText("0kg of plates · 3 × 8");
  await start(page);
  const press = page.getByRole("region", { name: "Landmine press" });
  for (const n of [1, 2, 3]) {
    await press.getByLabel(`Set ${n} weight`).fill("10");
    await press.getByLabel(`Set ${n} reps`).fill("8");
    await press.getByRole("button", { name: `Set ${n} done` }).click();
  }
  await finish(page);
  await nextA(page);
  // 10kg of plates plus 2.5kg; the bar isn't added
  await expect(today(page, "Landmine press")).toContainText("12.5kg of plates · 3 × 8");
});

// From the test thread

async function sets(page: Page, name: string, list: Array<{ kg?: number; reps?: number; sec?: number }>) {
  const region = page.getByRole("region", { name, exact: true });
  for (const [i, set] of list.entries()) {
    const n = i + 1;
    if (set.kg !== undefined) await region.getByLabel(`Set ${n} weight`).fill(String(set.kg));
    if (set.reps !== undefined) await region.getByLabel(`Set ${n} reps`).fill(String(set.reps));
    if (set.sec !== undefined) await region.getByLabel(`Set ${n} sec`).fill(String(set.sec));
    await region.getByRole("button", { name: `Set ${n} done` }).click();
  }
}

test("most sets at a heavier weight make it the new weight", async ({ page }) => {
  await setUp(page);
  await start(page);
  await sets(page, "Back squat", [{ kg: 35, reps: 5 }, { kg: 35, reps: 5 }, { kg: 35, reps: 5 }, { kg: 30, reps: 5 }, { kg: 30, reps: 5 }]);
  await finish(page);
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("37.5kg · 5 × 5");
});

test("a reps target rises to the fewest done, a short set holds it, and Stays the same never moves", async ({ page }) => {
  await setUp(page);
  await expect(today(page, "Ring row")).toContainText("3 × 8");
  await start(page);
  // The manual's example: 16, 20 and 20 on a target of 8
  await sets(page, "Ring row", [{ reps: 16 }, { reps: 20 }, { reps: 20 }]);
  await sets(page, "Deep squat hold", [{ sec: 40 }, { sec: 40 }, { sec: 40 }]);
  await finish(page);
  await nextA(page);
  await expect(today(page, "Ring row")).toContainText("3 × 16");
  await expect(today(page, "Ring row").locator(".tag")).toHaveText("target up");
  await expect(today(page, "Deep squat hold")).toContainText("3 × 20s");
  await expect(today(page, "Deep squat hold").locator(".tag")).toHaveCount(0);

  // One set short of 16 keeps it at 16
  await start(page);
  await sets(page, "Ring row", [{ reps: 16 }, { reps: 16 }, { reps: 15 }]);
  await finish(page);
  await nextA(page);
  await expect(today(page, "Ring row")).toContainText("3 × 16");
  await expect(today(page, "Ring row").locator(".tag")).toHaveCount(0);
});

test("a landmine goes up by one plate, not a pair, when the smallest plate is 5kg", async ({ page }) => {
  await setUp(page, { plates: [20, 10, 5] });
  await expect(today(page, "Landmine press")).toContainText("0kg of plates · 3 × 8");
  await start(page);
  await sets(page, "Landmine press", [{ kg: 10, reps: 8 }, { kg: 10, reps: 8 }, { kg: 10, reps: 8 }]);
  await finish(page);
  await nextA(page);
  // One 5kg plate on, not two
  await expect(today(page, "Landmine press")).toContainText("15kg of plates · 3 × 8");
});

test("a heavy top set, then lighter sets: the other sets are at the percentage, on Today and in the workout", async ({ page }) => {
  await setUp(page, { topSet: true });
  await expect(today(page, "Back squat")).toContainText("30kg · 1 × 5, then 25kg · 4 × 5");
  await start(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  await expect(squat.getByLabel("Set 1 weight")).toHaveValue("30");
  for (const n of [2, 3, 4, 5]) await expect(squat.getByLabel(`Set ${n} weight`)).toHaveValue("25");
  for (const n of [1, 2, 3, 4, 5]) await squat.getByRole("button", { name: `Set ${n} done` }).click();
  await finish(page);
  // The top set goes up; the lighter sets follow it
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 1 × 5, then 27.5kg · 4 × 5");
});
