import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// From the whole-app test, chunk 4: during a workout (11 December 2026).

/** A fresh device with Block 1 restored and Sam on it from today. */
async function samOnBlock1(page: Page) {
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await addPerson(page, "Sam", "Purple");
  await useBlock1(page);
}

async function addPerson(page: Page, name: string, colour: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

async function useBlock1(page: Page) {
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await page.getByRole("link", { name: "Today" }).click();
}

async function startWorkout(page: Page) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page.getByText(/sets done/)).toBeVisible();
}

async function skipRest(page: Page) {
  const skip = page.getByRole("timer").getByRole("button", { name: "Skip" });
  if (await skip.isVisible()) await skip.click();
}

async function finish(page: Page) {
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
}

test("the rest timer: changed by 15 seconds, restarted by the next set, and it beeps and vibrates when rest is over", async ({ page, context }) => {
  await context.addInitScript(() => {
    const w = window as unknown as { vibrations: unknown[]; beeps: number };
    w.vibrations = [];
    w.beeps = 0;
    navigator.vibrate = (pattern) => (w.vibrations.push(pattern), true);
    const Real = window.AudioContext;
    if (Real) window.AudioContext = class extends Real {
      createOscillator() { w.beeps++; return super.createOscillator(); }
    };
  });
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  await samOnBlock1(page);
  await startWorkout(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  const timer = page.getByRole("timer");

  await squat.getByRole("button", { name: "Set 1 done" }).click();
  await expect(timer).toContainText("Rest 3:00");
  await page.clock.runFor(30_000);
  await expect(timer).toContainText("Rest 2:30");
  await timer.getByRole("button", { name: "+15s" }).click();
  await expect(timer).toContainText("Rest 2:45");
  await timer.getByRole("button", { name: "−15s" }).click();
  await timer.getByRole("button", { name: "−15s" }).click();
  await expect(timer).toContainText("Rest 2:15");

  // The next set starts the rest again from the top
  await squat.getByRole("button", { name: "Set 2 done" }).click();
  await expect(timer).toContainText("Rest 3:00");
  await page.clock.runFor(181_000);
  await expect(timer).toContainText("Rest over");
  expect(await page.evaluate(() => (window as unknown as { vibrations: unknown[] }).vibrations.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { beeps: number }).beeps)).toBeGreaterThan(0);
  await timer.getByRole("button", { name: "Close" }).click();
  await expect(timer).toHaveCount(0);

  // A set ticked by mistake can be unticked
  await squat.getByRole("button", { name: "Set 2 done" }).click();
  await expect(squat.getByRole("button", { name: "Set 2 done" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("1 of 27 sets done")).toBeVisible();
});

test("everything typed and ticked is kept when the app is reopened, and belongs to one person", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  await samOnBlock1(page);
  await startWorkout(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  await squat.getByLabel("Set 1 weight").fill("32.5");
  await squat.getByLabel("Set 1 RPE").selectOption("8.5");
  await squat.getByRole("button", { name: "Set 1 done" }).click();
  await skipRest(page);
  await squat.getByRole("button", { name: "+ Set" }).click();
  await expect(squat.locator(".set-row")).toHaveCount(6);
  await squat.getByRole("button", { name: "Remove Set 2" }).click();
  await expect(squat.locator(".set-row")).toHaveCount(5);
  await page.locator("textarea").fill("Knees felt fine");
  // Notes are saved once you tap away from the box (typing then closing the app loses them: on the Improvements list)
  await page.locator("textarea").blur();

  await page.reload();
  await expect(page.getByText("1 of 27 sets done")).toBeVisible();
  await expect(squat.getByLabel("Set 1 weight")).toHaveValue("32.5");
  await expect(squat.getByLabel("Set 1 RPE")).toHaveValue("8.5");
  await expect(squat.getByRole("button", { name: "Set 1 done" })).toHaveAttribute("aria-pressed", "true");
  await expect(squat.locator(".set-row")).toHaveCount(5);
  await expect(page.locator("textarea")).toHaveValue("Knees felt fine");

  // Someone else on the same tablet sees nothing of Sam's workout, and can start their own
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByText("Add person").click();
  await addPerson(page, "Alex", "Green");
  await useBlock1(page);
  await expect(page.getByRole("heading", { name: "Session A is under way" })).toHaveCount(0);
  await startWorkout(page);
  await expect(page.getByText("0 of 27 sets done")).toBeVisible();
  await expect(page.getByRole("region", { name: "Back squat" }).getByLabel("Set 1 weight")).toHaveValue("30");

  // Back to Sam: still under way, as left
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: /Sam/ }).first().click();
  await expect(page.getByRole("heading", { name: "Session A is under way" })).toBeVisible();
  await page.getByRole("link", { name: "Carry on" }).click();
  await expect(squat.getByLabel("Set 1 weight")).toHaveValue("32.5");
});

test("numbers typed in: a comma works as a decimal point, and letters and minus signs aren't taken", async ({ page }) => {
  await samOnBlock1(page);
  await startWorkout(page);
  const weight = page.getByRole("region", { name: "Back squat" }).getByLabel("Set 1 weight");
  await weight.fill("2,5");
  await expect(weight).toHaveValue("2.5");
  await weight.fill("1.25");
  await expect(weight).toHaveValue("1.25");
  // Something that isn't a weight goes back to the last good one when you move on
  await weight.fill("abc");
  await weight.blur();
  await expect(weight).toHaveValue("1.25");
  await weight.fill("-5");
  await weight.blur();
  await expect(weight).toHaveValue("1.25");
  const reps = page.getByRole("region", { name: "Back squat" }).getByLabel("Set 1 reps");
  await reps.fill("2.5");
  await reps.blur();
  await expect(reps).toHaveValue("5");
});

test("a stand-in starts from what was lifted on it last time, the planned exercise's target is untouched, and Use last time leaves ticked sets alone", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  await samOnBlock1(page);
  await startWorkout(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  await squat.getByRole("button", { name: "Swap" }).click();
  await squat.getByRole("group", { name: "Swap Back squat" }).getByRole("button", { name: "Goblet squat", exact: true }).click();
  const goblet = page.getByRole("region", { name: "Goblet squat" });
  for (const [n, kg] of [[1, "14"], [2, "16"], [3, "16"]] as const) {
    await goblet.getByLabel(`Set ${n} weight`).fill(kg);
    await goblet.getByRole("button", { name: `Set ${n} done` }).click();
    await skipRest(page);
  }
  await finish(page);

  await page.clock.setSystemTime(new Date("2027-01-04T10:00:00"));
  await page.reload();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  // The squat wasn't done, so it stays at its planned weight with no tag
  await expect(page.locator(".preview-row", { hasText: "Back squat" })).toContainText("30kg · 5 × 5");
  await expect(page.locator(".preview-row", { hasText: "Back squat" }).locator(".tag")).toHaveCount(0);
  await startWorkout(page);
  await squat.getByRole("button", { name: "Swap" }).click();
  await squat.getByRole("group", { name: "Swap Back squat" }).getByRole("button", { name: "Goblet squat", exact: true }).click();
  await expect(goblet.getByLabel("Set 1 weight")).toHaveValue("14");
  await expect(goblet.getByLabel("Set 2 weight")).toHaveValue("16");

  // A heavier first set, ticked; Use last time fills only the rest
  await goblet.getByLabel("Set 1 weight").fill("18");
  await goblet.getByLabel("Set 1 reps").fill("3");
  await goblet.getByRole("button", { name: "Set 1 done" }).click();
  await skipRest(page);
  await goblet.getByLabel("Set 2 weight").fill("10");
  await goblet.getByRole("button", { name: "Use last time", exact: true }).click();
  await expect(goblet.getByLabel("Set 1 weight")).toHaveValue("18");
  await expect(goblet.getByLabel("Set 1 reps")).toHaveValue("3");
  await expect(goblet.getByLabel("Set 2 weight")).toHaveValue("16");
});

test("at a gym with little kit, Swap offers only what it can do, and says when there's nothing", async ({ page }) => {
  await samOnBlock1(page);
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByRole("link", { name: "Edit equipment" }).click();
  await page.getByRole("button", { name: "+ Add a gym" }).click();
  await page.getByLabel("New gym name").fill("Hotel");
  await page.getByLabel("Start the new gym from").selectOption({ label: "Nothing" });
  await page.getByRole("button", { name: "Add gym" }).click();
  await page.getByRole("button", { name: "+ Add a bar" }).click();
  await page.getByLabel("Barbell: weight").fill("20");
  await page.getByLabel("Barbell: weight").blur();

  await page.getByRole("link", { name: "Today" }).click();
  await page.getByLabel("Training at").selectOption({ label: "Hotel" });
  await startWorkout(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  await squat.getByRole("button", { name: "Swap" }).click();
  await expect(squat.getByRole("group", { name: "Swap Back squat" }).locator(".add-list button")).toHaveText(["Bodyweight squat"]);
  const rdl = page.getByRole("region", { name: "Romanian deadlift" });
  await rdl.getByRole("button", { name: "Swap" }).click();
  await expect(rdl.getByText("No close variations this gym can do.")).toBeVisible();
});

test("Finish and Discard both ask first, and Cancel keeps the workout going", async ({ page }) => {
  await samOnBlock1(page);
  await startWorkout(page);
  await page.getByRole("region", { name: "Back squat" }).getByRole("button", { name: "Set 1 done" }).click();
  await skipRest(page);
  await page.getByRole("button", { name: "Finish workout" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 of 27 sets are ticked. The rest are kept as planned but not done.");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("dialog")).toContainText("Everything logged in it so far is thrown away");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("1 of 27 sets done")).toBeVisible();
});
