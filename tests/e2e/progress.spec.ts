import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/** Andrew, with the sample Rebuild Log history (imported on the PC and backed up), on 5 November 2026. */
async function withHistory(page: Page) {
  await page.clock.install({ time: new Date("2026-11-05T10:00:00") });
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles("tests/fixtures/andrew-rebuild-history.json");
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: "Andrew" }).click();
  await expect(page.locator(".you-bar")).toContainText("Andrew");
  await page.getByRole("link", { name: "Progress" }).click();
}

test("the calendar shows workouts and walks, and a day's log opens", async ({ page }) => {
  await withHistory(page);
  await expect(page.getByText("12 Oct to 8 Nov")).toBeVisible();
  const wed = page.getByRole("gridcell", { name: /Wednesday, 4 November 2026, 1 workout, .*walk/ });
  await wed.click();
  await expect(page.getByRole("heading", { name: "Wednesday, 4 November 2026" })).toBeVisible();
  await expect(page.locator(".day-log")).toContainText("Session B");
  await page.getByRole("button", { name: "4 weeks earlier" }).click();
  await expect(page.getByText("14 Sept to 11 Oct")).toBeVisible();
  await page.getByRole("button", { name: "This week" }).click();
  await expect(page.getByText("12 Oct to 8 Nov")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("amend a finished workout: Save changes only once something changes; delete one", async ({ page }) => {
  await withHistory(page);
  await page.getByRole("gridcell", { name: /Wednesday, 4 November 2026/ }).click();
  const log = page.locator(".day-log");
  await log.getByRole("button", { name: "Edit" }).click();
  const save = log.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();
  const weight = log.getByRole("textbox", { name: /set 1 weight/ }).first();
  const before = await weight.inputValue();
  await weight.fill(String(Number(before) + 2.5));
  await expect(save).toBeEnabled();
  await weight.fill(before);
  await expect(save).toBeDisabled();
  await weight.fill(String(Number(before) + 2.5));
  // RPE can be changed too, as the help says
  await log.getByRole("combobox", { name: /set 1 RPE/ }).first().selectOption("8.5");
  await save.click();
  await expect(log.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(log.locator(".log-sets").first()).toContainText(`${Number(before) + 2.5}kg`);
  await expect(log.locator(".log-sets").first()).toContainText("@8.5");

  await log.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(log.locator(".session-log")).toHaveCount(0);
  await expect(log).toContainText("Walk, 55 minutes");
  await expect(page.getByText("25 sessions,")).toBeVisible();
});

test("lift progress: pick a lift, switch to heaviest weight, set and clear a goal", async ({ page }) => {
  await withHistory(page);
  const lift = page.getByRole("region", { name: "Lift progress" }).or(page.locator(".card", { has: page.getByRole("heading", { name: "Lift progress" }) }));
  await lift.getByLabel("Lift").selectOption({ index: 1 });
  await expect(lift.getByRole("img")).toBeVisible();
  await lift.getByRole("radio", { name: "Heaviest weight" }).check();
  await expect(lift.getByRole("img")).toHaveAttribute("aria-label", /heaviest weight/);
  await lift.getByRole("button", { name: "Set a goal" }).click();
  await lift.getByLabel("Goal weight").fill("100");
  await lift.getByRole("button", { name: "Save goal" }).click();
  await expect(lift.locator(".chart-goal")).toContainText("Goal 100kg");
  await lift.getByRole("button", { name: "Clear goal" }).click();
  await expect(lift.locator(".chart-goal")).toHaveCount(0);
  await lift.getByText(/Every session/).click();
  await expect(lift.locator("tbody tr").first()).toBeVisible();
});

test("bodyweight: add a weigh-in and delete it", async ({ page }) => {
  await withHistory(page);
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  await bw.getByRole("textbox", { name: "Bodyweight" }).fill("76.2");
  await bw.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(bw.locator(".lift-summary")).toContainText("76.2kg");
  await bw.getByRole("button", { name: "Delete weigh-in on Thu, 5 Nov 2026" }).click();
  await expect(bw.locator(".lift-summary")).toContainText("75.3kg");
});

test("bodyweight goal: the target pace and the goal show on the chart, and it can be removed", async ({ page }) => {
  await withHistory(page);
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  await bw.getByRole("button", { name: "Set a goal weight" }).click();
  await bw.getByLabel("Goal bodyweight").fill("77");
  await bw.getByLabel("Reach it by").fill("2026-12-27");
  await bw.getByLabel("Goal name").fill("End Phase 1");
  await bw.getByRole("button", { name: "Save goal" }).click();

  await expect(bw.locator(".pace-note")).toContainText("Next: End Phase 1: 77kg by Sun, 27 Dec 2026. 1.7kg to gain in 7 weeks, about 0.23kg a week.");
  await expect(bw.locator(".chart-legend")).toContainText("Target pace, +0.5 to +1kg a month");
  await expect(bw.locator(".chart-band")).toHaveCount(1);
  await expect(bw.locator(".chart-marker text")).toHaveText("End Phase 1 · 77kg");

  await bw.getByRole("textbox", { name: "Bodyweight" }).fill("76.2");
  await bw.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(bw.locator(".lift-summary")).toContainText("Above the target pace");
  await bw.screenshot({ path: `test-results/bodyweight-goal-${test.info().project.name}.png` });

  await bw.getByRole("button", { name: "Remove goal for Sun, 27 Dec 2026" }).click();
  await expect(bw.locator(".chart-band")).toHaveCount(0);
  await expect(bw.getByText("Set a goal weight and a date")).toBeVisible();
});

test("deleting a workout keeps that day's check-in", async ({ page }) => {
  // The demo's check-ins are kept on its workouts, with nothing else on the day
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await page.getByRole("link", { name: "Progress" }).click();

  await page.getByRole("gridcell", { name: /^Wednesday, 2 December 2026, 1 workout/ }).click();
  await page.locator(".day-log").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("The day's check-in stays.");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".day-log .session-log")).toHaveCount(0);
  await expect(page.getByRole("gridcell", { name: /^Wednesday, 2 December 2026, Amber day/ })).toBeVisible();
});

test("a bodyweight goal on the same date as another asks before replacing it", async ({ page }) => {
  await withHistory(page);
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  const addGoal = async (kg: string, name: string) => {
    await bw.getByRole("button", { name: /Set a goal weight|Add another goal/ }).click();
    await bw.getByLabel("Goal bodyweight").fill(kg);
    await bw.getByLabel("Reach it by").fill("2026-12-27");
    await bw.getByLabel("Goal name").fill(name);
    await bw.getByRole("button", { name: "Save goal" }).click();
  };
  await addGoal("77", "End Phase 1");
  await expect(bw.locator(".bw-goals li > span")).toHaveText(["End Phase 1: 77kg by Sun, 27 Dec 2026"]);

  await addGoal("80", "Stretch");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Replace the goal for Sun, 27 Dec 2026?");
  await expect(dialog).toContainText("End Phase 1: 77kg by Sun, 27 Dec 2026 is already a goal on that date");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(bw.locator(".bw-goals li > span")).toHaveText(["End Phase 1: 77kg by Sun, 27 Dec 2026"]);

  await bw.getByRole("button", { name: "Save goal" }).click();
  await dialog.getByRole("button", { name: "Replace it" }).click();
  await expect(bw.locator(".bw-goals li > span")).toHaveText(["Stretch: 80kg by Sun, 27 Dec 2026"]);
});

test("deletes in Progress can be undone: a weigh-in, a walk and a workout", async ({ page }) => {
  await withHistory(page);
  const undo = page.locator(".undo-bar");
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  await bw.getByRole("button", { name: "Delete weigh-in on Mon, 2 Nov 2026" }).click();
  await expect(undo).toContainText("Weigh-in on Mon, 2 Nov 2026 deleted.");
  await expect(bw.getByRole("button", { name: "Delete weigh-in on Mon, 2 Nov 2026" })).toHaveCount(0);
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(bw.getByRole("button", { name: "Delete weigh-in on Mon, 2 Nov 2026" })).toBeVisible();
  await expect(undo).toHaveCount(0);

  await page.getByRole("gridcell", { name: /Wednesday, 4 November 2026/ }).click();
  const log = page.locator(".day-log");
  await log.getByRole("button", { name: "Remove Walk, 55 minutes" }).click();
  await expect(undo).toContainText("Walk, 55 minutes removed.");
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(log).toContainText("Walk, 55 minutes");

  await log.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(log.locator(".session-log")).toHaveCount(0);
  await expect(undo).toContainText("Session B on Wed, 4 Nov 2026 deleted.");
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(log.locator(".session-log")).toHaveCount(1);
  await expect(page.getByText("26 sessions,")).toBeVisible();
});

test("changes to a past workout ask before they're left unsaved", async ({ page }) => {
  await withHistory(page);
  await page.getByRole("gridcell", { name: /Wednesday, 4 November 2026/ }).click();
  const log = page.locator(".day-log");
  await log.getByRole("button", { name: "Edit" }).click();
  const weight = log.getByRole("textbox", { name: /set 1 weight/ }).first();
  await weight.fill("99");
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });

  // Another day: asked, and Cancel keeps the change
  await page.getByRole("gridcell", { name: /Monday, 2 November 2026/ }).click();
  await expect(dialog).toContainText("Your changes to Session B on Wed, 4 Nov 2026 aren't saved yet.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(weight).toHaveValue("99");
  await expect(page.getByRole("heading", { name: "Wednesday, 4 November 2026" })).toBeVisible();

  // Another screen: asked, and leaving goes there without saving
  await page.getByRole("link", { name: "Today" }).click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/#\/today/);
  await page.getByRole("link", { name: "Progress" }).click();
  await page.getByRole("gridcell", { name: /Wednesday, 4 November 2026/ }).click();
  await expect(page.locator(".day-log .log-sets").first()).not.toContainText("99kg");

  // The Back button and Change person ask too; Cancel stays put with the change
  await log.getByRole("button", { name: "Edit" }).click();
  await weight.fill("99");
  await page.goBack();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#\/progress/);
  await expect(weight).toHaveValue("99");
  await page.getByRole("button", { name: /Change person/ }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(weight).toHaveValue("99");
  await page.getByRole("button", { name: /Change person/ }).click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/#\/who/);
});
