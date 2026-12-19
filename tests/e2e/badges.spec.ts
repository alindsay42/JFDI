import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Why each target is what it is: every case, on Today and during the workout. Diane runs Block 1's
// Session A: back squat 5 × 5 (adds 2.5kg; held at RPE 9; down 10% after two misses) and Romanian
// deadlift 3 × 6-8 (builds reps to 8, then adds 2.5kg).

let day = 1;
async function setUp(page: Page, amberHolds = false, deloadFromToday = false) {
  day = 1;
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  if (amberHolds) block1.readiness.levels.amber.progressionOnThisDay = "hold";
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByLabel("Name").fill("Diane");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Diane");
  await page.goto("./#/programme/strength-block-1");
  if (deloadFromToday) {
    await page.getByRole("checkbox", { name: "Let me start a deload week from Today" }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
  }
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Diane is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
}

type Sets = Array<{ reps?: string; rpe?: string; skip?: boolean }>;

/** Session A, with the squat and RDL sets as given; anything else is left. */
async function sessionA(page: Page, { squat = [], rdl = [], check = "Green" }: { squat?: Sets; rdl?: Sets; check?: string }) {
  await page.getByRole("radio", { name: new RegExp(check) }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  for (const [name, sets] of [["Back squat", squat], ["Romanian deadlift", rdl]] as const) {
    const region = page.getByRole("region", { name });
    for (const [i, set] of sets.entries()) {
      if (set.skip) continue;
      if (set.reps) await region.getByLabel(`Set ${i + 1} reps`).fill(set.reps);
      if (set.rpe) await region.getByLabel(`Set ${i + 1} RPE`).selectOption(set.rpe);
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

const five = (s: Sets[number] = {}): Sets => Array.from({ length: 5 }, () => ({ ...s }));
const today = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });
/** The tag beside an exercise during the workout, after starting it on Green */
async function during(page: Page, name: string) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  return page.getByRole("region", { name }).locator(".ex-title .tag");
}

test("up: every set done at the target, not too hard", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { squat: five() });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("up");
  await expect(await during(page, "Back squat")).toHaveText("up");
});

test("held: last time was hard, at RPE 9 or more", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { squat: five({ rpe: "9" }) });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("held: last time was hard");
  await expect(await during(page, "Back squat")).toHaveText("held: last time was hard");
});

test("held: sets skipped, when not every set was ticked", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { squat: [{}, {}, {}, { skip: true }, { skip: true }] });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("held: sets skipped");
  await expect(await during(page, "Back squat")).toHaveText("held: sets skipped");
});

test("a miss repeats the weight with no tag; a second miss brings it down 10%", async ({ page }) => {
  await setUp(page);
  const missed = [{}, {}, {}, { reps: "4" }, { reps: "3" }];
  await sessionA(page, { squat: missed });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveCount(0);
  await sessionA(page, { squat: missed });
  await nextA(page);
  // 10% off 30kg is 27kg, rounded down to what the plates make: 25kg
  await expect(today(page, "Back squat")).toContainText("25kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("down 10%");
  await expect(await during(page, "Back squat")).toHaveText("down 10%");
});

test("held, after an Amber day where the programme holds progress", async ({ page }) => {
  await setUp(page, true);
  await sessionA(page, { squat: five().slice(0, 3), check: "Amber" });
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("held");
  await expect(await during(page, "Back squat")).toHaveText("held");
});

test("building reps: Today says so, the workout says what to beat, and top of the range goes up", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { rdl: [{ reps: "7" }, { reps: "6" }, { reps: "6" }] });
  await nextA(page);
  await expect(today(page, "Romanian deadlift").locator(".tag")).toHaveText("build reps");
  await expect(await during(page, "Romanian deadlift")).toHaveText("beat 19 reps");
  // That workout: 8, 8, 8 at the same weight, the top of the range
  const rdl = page.getByRole("region", { name: "Romanian deadlift" });
  for (const n of [1, 2, 3]) {
    await rdl.getByLabel(`Set ${n} reps`).fill("8");
    await rdl.getByRole("button", { name: `Set ${n} done` }).click();
  }
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
  await nextA(page);
  await expect(today(page, "Romanian deadlift").locator(".tag")).toHaveText("up");
  await expect(await during(page, "Romanian deadlift")).toHaveText("up");
});

test("building reps, but at another weight today: nothing to beat", async ({ page }) => {
  await setUp(page);
  await sessionA(page, { rdl: [{ reps: "7" }, { reps: "6" }, { reps: "6" }] });
  await nextA(page);
  const tag = await during(page, "Romanian deadlift");
  await expect(tag).toHaveText("beat 19 reps");
  const set1 = page.getByRole("region", { name: "Romanian deadlift" }).getByLabel("Set 1 weight");
  const kg = Number(await set1.inputValue());
  await set1.fill(String(kg + 5));
  await set1.blur();
  await expect(tag).toHaveText("build reps");
});

test("building reps in a deload week: lighter, so no tag and nothing to beat", async ({ page }) => {
  await setUp(page, false, true);
  await sessionA(page, { rdl: [{ reps: "7" }, { reps: "6" }, { reps: "6" }] });
  await nextA(page);
  await page.getByRole("button", { name: "Make this a deload week" }).click();
  await expect(page.getByText(/Deload week until/)).toBeVisible();
  await expect(await during(page, "Romanian deadlift")).toHaveCount(0);
});

test("the first time there's nothing to say; in a superset each exercise gets its own", async ({ page }) => {
  await setUp(page);
  await expect(page.locator(".preview .tag")).toHaveCount(0);
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.locator(".ex-title .tag, .group-why .tag")).toHaveCount(0);
  // Bench press and barbell row are a superset of 5 rounds: bench all done goes up; rows 8, 7, 7, 7, 7 build reps
  const group = page.locator(".card", { hasText: "Barbell row" }).first();
  for (const [r, reps] of [[0, "8"], [1, "7"], [2, "7"], [3, "7"], [4, "7"]] as const) {
    const round = group.locator(".round").nth(r);
    await round.getByRole("button", { name: "Bench press done" }).click();
    await round.getByLabel("Barbell row reps").fill(reps);
    await round.getByRole("button", { name: "Barbell row done" }).click();
  }
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
  await nextA(page);
  await expect(today(page, "Bench press").locator(".tag")).toHaveText("up");
  await expect(today(page, "Barbell row").locator(".tag")).toHaveText("build reps");
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.locator(".group-why")).toHaveText("Bench press upBarbell row beat 36 reps");
});
