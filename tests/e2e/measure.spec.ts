import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Brodie's case: a press on the junior bar set up as Reps, in his programme and already done, that now needs a weight.

/** Block 1 with a junior bar press (Reps) added to Session A, restored with the exercise, and Brodie on it. */
async function brodie(page: Page) {
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  block1.exercises.push({ id: "own-junior-press", name: "Junior press", family: "vertical-press", measure: "reps", implement: "barbell", pattern: "push", bar: "bar-junior" });
  block1.workouts[0].items.splice(1, 0, { type: "single", tier: "secondary", slots: [{ exercise: "own-junior-press", sets: 3, reps: { min: 8, max: 8 }, progression: "accessory" }] });
  const own = { id: "own-junior-press", name: "Junior press", family: "vertical-press", measure: "reps", implement: "barbell", pattern: "push", requires: [], barTypes: ["junior"] };
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [], exercises: [own] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByLabel("Name").fill("Brodie");
  await page.getByRole("radio", { name: "Green" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Brodie");
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Brodie is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
}

test("a Reps exercise already done and in a programme can start taking a weight, and history keeps its reps", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  await brodie(page);

  // Done once as Reps: no weight box
  await expect(page.locator(".preview-row", { hasText: "Junior press" })).toContainText("3 × 8");
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  const press = page.getByRole("region", { name: "Junior press" });
  await expect(press.getByLabel("Set 1 weight")).toHaveCount(0);
  for (const n of [1, 2, 3]) await press.getByRole("button", { name: `Set ${n} done` }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();

  // Now it's used: only Reps and Weight and reps are offered, and nothing else about it can change
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "Edit Junior press" }).click();
  const form = page.getByRole("form", { name: "Change Junior press" });
  await expect(form.getByLabel("What it counts").getByRole("option")).toHaveText(["Weight and reps", "Reps"]);
  await expect(form.getByLabel("Done with")).toBeDisabled();
  await expect(form.getByLabel("Bar", { exact: true })).toBeDisabled();
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByRole("button", { name: "Save" }).click();
  // Saved, and now locked: it can't go back to Reps, which would lose the weights
  await page.getByRole("button", { name: "Edit Junior press" }).click();
  await expect(form.getByLabel("What it counts")).toBeDisabled();
  await expect(form.getByLabel("What it counts")).toHaveValue("load");
  await form.getByRole("button", { name: "Cancel" }).click();

  // Next time: a weight box, with last time's reps as the reminder
  await page.clock.setSystemTime(new Date("2027-01-04T10:00:00"));
  await page.goto("./#/today");
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(press.getByLabel("Set 1 weight")).toBeVisible();
  await expect(press.getByRole("button", { name: /Set 1: use last time, 8 reps/ })).toBeVisible();
  // Every set reached 8 with no weight, so the target rose to 10
  await press.getByLabel("Set 1 weight").fill("12.5");
  await press.getByRole("button", { name: "Set 1 done" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();

  // History has both: the first workout's reps, unchanged, and the weight since
  await page.goto("./#/progress");
  await page.getByRole("gridcell", { name: /Friday, 1 January 2027/ }).click();
  await expect(page.locator(".log-lines li", { hasText: "Junior press" })).toContainText("8, 8, 8");
  await page.getByRole("gridcell", { name: /Monday, 4 January 2027/ }).click();
  await expect(page.locator(".log-lines li", { hasText: "Junior press" })).toContainText("12.5kg × 10");
});

test("an exercise that already takes a weight stays as it is once used", async ({ page }) => {
  await brodie(page);
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "Edit Junior press" }).click();
  const form = page.getByRole("form", { name: "Change Junior press" });
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Edit Junior press" }).click();
  await expect(form.getByLabel("What it counts")).toBeDisabled();
  await expect(form).toContainText("what it counts and what it's done with stay as they are");
});
