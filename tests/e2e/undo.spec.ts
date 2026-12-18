import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Undo, and asking before unsaved edits go (0.43.0), from its test thread. Sam from the demo backup on
// Tuesday 8 December 2026, the day after the backup was made; and a made-up person run through a block to
// reach a new one.

async function samDemo(page: Page) {
  await page.clock.install({ time: new Date("2026-12-08T10:00:00") });
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.locator(".people button", { hasText: "Sam" }).first().click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });

test("× on sets: Undo puts back only the last set removed, where it was, with its weight, reps and RPE", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  const squat = page.getByRole("region", { name: "Back squat" });
  const weights = () => squat.getByRole("textbox", { name: /weight/ }).evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value));
  await squat.getByLabel("Set 1 weight").fill("41");
  await squat.getByLabel("Set 2 weight").fill("42");
  await squat.getByLabel("Set 3 weight").fill("43");
  await squat.getByLabel("Set 3 reps").fill("4");
  await squat.getByLabel("Set 3 RPE").selectOption("8");
  await expect(squat.getByLabel("Set 3 RPE")).toHaveValue("8");

  await squat.getByRole("button", { name: "Remove Set 1" }).click();
  await expect.poll(weights).toEqual(["42", "43"]);
  await squat.getByRole("button", { name: "Remove Set 2" }).click();
  await expect.poll(weights).toEqual(["42"]);
  await expect(page.getByText("Set 2 of Back squat removed.")).toBeVisible();
  await undo(page).click();
  await expect.poll(weights).toEqual(["42", "43"]);
  await expect(squat.getByLabel("Set 2 reps")).toHaveValue("4");
  await expect(squat.getByLabel("Set 2 RPE")).toHaveValue("8");
  await expect(undo(page)).toHaveCount(0);

  // A round of a superset comes back too
  await page.getByRole("button", { name: "Remove Bench press" }).click();
  await expect(page.getByText("Bench press in round 3 removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Bench press done" })).toHaveCount(2);
  await undo(page).click();
  await expect(page.getByRole("button", { name: "Bench press done" })).toHaveCount(3);
});

test("Progress: a removed bodyweight goal and a cleared lift goal come back with Undo; Undo goes after a while", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  await page.getByRole("button", { name: "Remove goal for Sat, 16 Jan 2027" }).click();
  await expect(bw).toContainText("Next: Spring: 83kg");
  await undo(page).click();
  await expect(bw).toContainText("Next: End of block: 81.5kg by Sat, 16 Jan 2027");
  await expect(bw).toContainText("Spring: 83kg by Mon, 26 Apr 2027");

  const lift = page.locator(".card", { has: page.getByRole("heading", { name: "Lift progress" }) });
  await lift.getByRole("button", { name: "Set a goal" }).click();
  await lift.getByLabel("Goal weight").fill("45");
  await lift.getByRole("button", { name: "Save goal" }).click();
  await expect(lift).toContainText("Goal 45kg");
  await lift.getByRole("button", { name: "Clear goal" }).click();
  await expect(lift).not.toContainText("Goal 45kg");
  await undo(page).click();
  await expect(lift).toContainText("Goal 45kg");

  // A weigh-in deleted and left: Undo stays a while, then goes, and the weigh-in stays deleted
  await page.getByRole("button", { name: "Delete weigh-in on Sat, 5 Dec 2026" }).click();
  await page.clock.runFor(25_000);
  await expect(undo(page)).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(undo(page)).toHaveCount(0);
  await expect(bw).not.toContainText("Sat, 5 Dec 2026");
});

test("editing a past workout: no question when nothing really changed or it's saved; a note or removed set counts", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const log = page.locator(".day-log");
  const wed = page.getByRole("gridcell", { name: /Wednesday, 2 December 2026/ });
  const mon = page.getByRole("gridcell", { name: /Monday, 30 November 2026/ });
  const asks = page.getByRole("dialog").filter({ hasText: "Leave without saving?" });
  const weight = log.getByRole("textbox", { name: /set 1 weight/ }).first();

  // Changed and changed back: nothing to lose
  await wed.click();
  await log.getByRole("button", { name: "Edit" }).click();
  await weight.fill("99");
  await weight.fill("110");
  await mon.click();
  await expect(log.getByRole("heading", { name: "Monday, 30 November 2026" })).toBeVisible();
  await expect(asks).toHaveCount(0);

  // A note counts; Cancel keeps it; Settings asks too
  await wed.click();
  await log.getByRole("button", { name: "Edit" }).click();
  await log.locator("textarea").first().fill("Felt strong");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(asks).toContainText("Your changes to Session B on Wed, 2 Dec 2026 aren't saved yet.");
  await asks.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#\/progress/);
  await expect(log.locator("textarea").first()).toHaveValue("Felt strong");

  // Saved: no question
  await log.getByRole("button", { name: "Save changes" }).click();
  await mon.click();
  await expect(asks).toHaveCount(0);

  // A removed set counts; Leave without saving throws it away
  await wed.click();
  await log.getByRole("button", { name: "Edit" }).click();
  await log.getByRole("button", { name: "Remove Deadlift set 1" }).click();
  await log.getByRole("button", { name: "Close" }).click();
  await asks.getByRole("button", { name: "Leave without saving" }).click();
  await wed.click();
  await expect(log).toContainText("110kg × 3, 110kg × 3, 110kg × 3 @9");
  await expect(log).toContainText("Felt strong");
});

test("a new block: Use week 3's numbers, then Back to week 2's numbers, and the choice stays after reopening", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByLabel("Name").fill("Robin");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Robin");
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  const blocks = page.locator("section", { has: page.getByRole("heading", { name: "Training blocks" }) });
  await blocks.getByLabel("Weeks in a block").fill("8");
  await blocks.getByRole("checkbox", { name: "Let me start a deload week from Today" }).check();
  await blocks.getByRole("radio", { name: "Start the next block from an earlier week's numbers" }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("link", { name: "Today" }).click();

  // One Session A a week, squat set 1 only; the fourth a deload
  for (const [date, kg, deload] of [["2027-01-01", "30", false], ["2027-01-04", "32.5", false], ["2027-01-11", "35", false], ["2027-01-18", null, true]] as const) {
    await page.clock.setSystemTime(new Date(`${date}T10:00:00`));
    await page.reload();
    await page.getByRole("button", { name: "Start workout" }).waitFor();
    if (await page.getByRole("heading", { name: "Session B" }).isVisible()) await page.getByRole("button", { name: "Skip to next workout" }).click();
    if (deload) await page.getByRole("button", { name: "Make this a deload week" }).click();
    await page.getByRole("radio", { name: /Green/ }).check();
    await page.getByRole("button", { name: "Start workout" }).click();
    const squat = page.getByRole("region", { name: "Back squat" });
    if (kg) await squat.getByLabel("Set 1 weight").fill(kg);
    await squat.getByRole("button", { name: "Set 1 done" }).click();
    await page.getByRole("button", { name: "Finish workout" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
    await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
  }

  await page.clock.setSystemTime(new Date("2027-01-25T10:00:00"));
  await page.reload();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await page.getByRole("radio", { name: /Green/ }).check();
  const squat = page.locator(".preview-row", { hasText: "Back squat" }).locator(".preview-target");
  await expect(page.getByText("New block: starting from week 2's numbers of the last block.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Back to week/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Use week 3's numbers" }).click();
  await expect(squat).toContainText("35kg");
  await page.getByRole("button", { name: "Back to week 2's numbers" }).click();
  await expect(page.getByText("New block: starting from week 2's numbers of the last block.")).toBeVisible();
  await expect(squat).toContainText("32.5kg");

  await page.getByRole("button", { name: "Use week 3's numbers" }).click();
  await expect(squat).toContainText("35kg");
  await page.reload();
  await page.getByRole("radio", { name: /Green/ }).check();
  await expect(page.getByText("New block: starting from week 3's numbers of the last block.")).toBeVisible();
  await page.getByRole("button", { name: "Back to week 2's numbers" }).click();
  await expect(squat).toContainText("32.5kg");
});
