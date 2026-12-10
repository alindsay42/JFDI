import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/** Block 1 as a programme someone made on this device, so it isn't removed as a retired built-in. */
function block1Backup() {
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  return { name: "block-1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) };
}

async function start(page: Page, { withBlock1 = false } = {}) {
  await page.goto("./");
  if (withBlock1) {
    await page.getByRole("link", { name: "Restore a backup instead" }).click();
    await page.getByTestId("Choose a backup to restore").setInputFiles(block1Backup());
    await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Restored");
    await page.getByRole("link", { name: "Back" }).click();
  }
  await page.getByLabel("Name").fill("Diane");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Diane");
  await page.getByRole("link", { name: "Programme", exact: true }).click();
}

const rowNames = (page: Page) => page.locator(".workout-items .ex-name").allInnerTexts();

test("build a new programme from scratch, pair exercises, save it and set someone up on it", async ({ page }) => {
  await start(page);
  await page.getByLabel("Name").fill("Andrew's strength");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Not saved yet.")).toBeVisible();
  await page.getByRole("link", { name: /Day 1/ }).click();

  const all = page.getByRole("listbox", { name: "All exercises" });
  await page.getByLabel("Search exercises").fill("back squat");
  await all.getByRole("option", { name: "Back squat", exact: true }).click();
  await page.getByLabel("Search exercises").fill("bench press");
  await all.getByRole("option", { name: "Bench press", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByLabel("Search exercises").fill("barbell row");
  await all.getByRole("option", { name: "Barbell row", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await expect(page.getByRole("listbox", { name: "In this workout" }).getByRole("option")).toHaveCount(3);

  await page.getByRole("button", { name: "Pair exercises" }).click();
  await page.getByRole("checkbox", { name: "Barbell row" }).click();
  await page.getByRole("checkbox", { name: "Back squat" }).click();
  await expect(page.getByText("2 chosen: a superset.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await expect(page.locator(".group-superset")).toContainText("Back squat");
  await expect(page.locator(".group-superset")).toContainText("Barbell row");

  await page.getByLabel("Back squat weight").fill("60");
  await page.getByLabel("Back squat reps").fill("5");
  await page.getByLabel("Rounds").fill("4");

  // Inside a workout there's no Save, just Done back to the plan
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await expect(page.getByRole("link", { name: /Day 1/ })).toBeVisible();

  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Diane is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("link", { name: "Andrew's strength" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Day 1", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await expect(page.getByRole("region", { name: "Diane's programme" }).or(page.locator(".card", { hasText: "Diane's programme" }))).toContainText("Andrew's strength");
});

test("no programmes come with the app", async ({ page }) => {
  await start(page);
  await expect(page.getByText("No programmes yet.")).toBeVisible();
  await expect(page.getByText("None yet.")).toBeVisible();
});

test("change Block 1: reorder by dragging, split a group, switch to set days with two weeks", async ({ page }) => {
  await start(page, { withBlock1: true });
  await page.getByRole("link", { name: /Strength Programme, Block 1/ }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  expect(await rowNames(page)).toEqual(["Back squat", "Bench press", "Barbell row", "Romanian deadlift", "DB lateral raise", "Plank", "Battle ropes, double waves"]);

  // Drag Romanian deadlift (4th item) to the top
  await page.locator(".workout-items").evaluate((e) => e.scrollIntoView());
  const handle = page.getByRole("button", { name: "Move 3 of 4 in Workout" });
  const target = page.getByRole("button", { name: "Move 1 of 4 in Workout" });
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 8 });
  await page.mouse.up();
  expect((await rowNames(page))[0]).toBe("Romanian deadlift");

  // Keyboard works too
  await page.getByRole("button", { name: "Move 1 of 4 in Workout" }).press("ArrowDown");
  expect((await rowNames(page)).slice(0, 2)).toEqual(["Back squat", "Romanian deadlift"]);

  // Take plank out of the giant set: it leaves a superset of the other two
  await page.locator(".group-giant").getByRole("button", { name: "Change group" }).click();
  await page.getByRole("checkbox", { name: "Plank" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await expect(page.locator(".group-superset")).toHaveCount(2);

  await page.getByRole("link", { name: "Strength Programme, Block 1" }).click();
  await page.getByRole("radio", { name: "Set days" }).check();
  await page.getByRole("radio", { name: "2 weeks", exact: true }).check();
  await expect(page.getByRole("heading", { name: "Week 2" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Mon is" }).first()).toHaveValue("workout");
  await page.getByRole("combobox", { name: "Sat is" }).first().selectOption("conditioning");
  await expect(page.locator(".weekday-conditioning").first()).toContainText("Walk");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Unsaved changes.")).toBeHidden();
});

test("unsaved changes survive closing the app, and can be discarded", async ({ page }) => {
  await start(page, { withBlock1: true });
  await page.getByRole("link", { name: /Strength Programme, Block 1/ }).click();
  await page.getByRole("button", { name: "+ Add day" }).click();
  const day3 = page.locator(".day-card", { hasText: "Day 3" });
  await expect(day3).toBeVisible();
  // The draft is on the device: the list says so
  await page.getByRole("link", { name: "Programmes", exact: true }).click();
  await expect(page.locator(".programme-row", { hasText: "Block 1" })).toContainText("Unsaved changes");
  await page.getByRole("link", { name: /Strength Programme, Block 1/ }).click();
  await page.reload();
  await expect(page.getByText("Unsaved changes.")).toBeVisible();
  await expect(day3).toBeVisible();
  await page.getByRole("link", { name: "Programmes", exact: true }).click();
  await expect(page.locator(".programme-row", { hasText: "Block 1" })).toContainText("Unsaved changes");

  await page.getByRole("link", { name: /Strength Programme, Block 1/ }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
  await expect(day3).toBeHidden();
});

test("a programme that can't be saved explains why", async ({ page }) => {
  await start(page);
  await page.getByLabel("Name").fill("Empty");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Day 1 has no exercises yet. Open it and choose some.");
});

test("changing something and changing it back leaves nothing to save", async ({ page }) => {
  await start(page);
  await page.getByLabel("Name").fill("Set days test");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("radio", { name: "Set days" }).check();
  await page.getByRole("link", { name: /^Mon/ }).click();
  await page.getByLabel("Search exercises").fill("deadlift");
  await page.getByRole("option", { name: "Deadlift", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("radio", { name: "2 weeks", exact: true }).check();
  await expect(page.getByText("Unsaved changes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this programme" })).toBeDisabled();
  await page.getByRole("radio", { name: "1 week", exact: true }).check();
  await expect(page.getByText("Unsaved changes.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Use this programme" })).toBeEnabled();
  await page.getByRole("link", { name: "Programmes", exact: true }).click();
  await expect(page.locator(".programme-row", { hasText: "Set days test" })).not.toContainText("Unsaved changes");
  await page.getByRole("link", { name: /Set days test/ }).click();
  await page.reload();
  await expect(page.getByText("Unsaved changes.")).toBeHidden();
});

test("daily check: pick a starting point, choose what Amber does, mark exercises Main", async ({ page }) => {
  await start(page);
  await page.getByLabel("Name").fill("Check test");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await page.getByLabel("Search exercises").fill("back squat");
  await page.getByRole("listbox", { name: "All exercises" }).getByRole("option", { name: "Back squat", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  // No priority on rows while the daily check is off
  await expect(page.getByLabel("Back squat priority")).toHaveCount(0);
  await page.getByRole("link", { name: "Done" }).first().click();

  const check = page.getByRole("region", { name: "Daily check" }).or(page.locator(".daily-check"));
  await check.getByRole("radio", { name: "On", exact: true }).check();
  await expect(check.getByRole("checkbox", { name: "Halve every exercise's sets" })).not.toBeChecked();
  await expect(check.getByRole("radio", { name: "Progress as normal" })).toBeChecked();
  await expect(check.getByRole("checkbox", { name: /48-hour check/ })).not.toBeChecked();
  await expect(check.getByLabel("Sets for main exercises on Amber")).toHaveValue("3");
  await expect(check.getByText("Mark exercises Main or Extra in each workout")).toBeVisible();
  await check.getByLabel("Sets for main exercises on Amber").selectOption("2");
  await check.getByLabel("What Amber means").fill("A bit flat");

  await page.getByRole("link", { name: /Day 1/ }).click();
  await page.getByLabel("Back squat priority").selectOption({ label: "Main" });
  await page.getByRole("link", { name: "Done" }).first().click();
  await expect(check.getByText("Mark exercises Main or Extra")).toBeHidden();
  await expect(check.getByText("Mark exercises Extra in each workout")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.reload();
  await expect(check.getByLabel("Sets for main exercises on Amber")).toHaveValue("2");
  await expect(check.getByLabel("What Amber means")).toHaveValue("A bit flat");
  await expect(check.getByRole("checkbox", { name: /48-hour check/ })).not.toBeChecked();
});

test("each exercise's progression: how it goes up, by how much, and what a stall does", async ({ page }) => {
  await start(page, { withBlock1: true });
  await page.getByRole("link", { name: /Strength Programme, Block 1/ }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  const squat = page.getByRole("button", { name: "Back squat progression: +2.5kg when you hit your reps. After 2 misses, drop 10%" });
  await squat.click();
  await page.getByLabel("Back squat: jump").selectOption("5");
  await page.getByLabel("Back squat: drop the weight after a stall").uncheck();
  await expect(page.getByRole("button", { name: "Back squat progression: +5kg when you hit your reps" })).toBeVisible();
  await page.getByRole("button", { name: /^Barbell row progression/ }).click();
  await page.getByLabel("Barbell row: how it goes up").selectOption({ label: "Keep it the same" });
  await expect(page.getByRole("button", { name: "Barbell row progression: Stays the same" })).toBeVisible();
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await expect(page.getByRole("button", { name: "Back squat progression: +5kg when you hit your reps" })).toBeVisible();
  // Bench press shared the squat's old rule and keeps it
  await expect(page.getByRole("button", { name: "Bench press progression: +2.5kg when you hit your reps. After 2 misses, drop 10%" })).toBeVisible();

  // With "show what I did last time", there's nothing to set
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("radio", { name: /Show what I did last time/ }).check();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await expect(page.getByRole("button", { name: /progression:/ })).toHaveCount(0);
});

test("your own exercises: add one that needs new kit, find it by that kit, make one while building, and it stays once used", async ({ page }) => {
  await start(page);
  // An ab wheel in the gym, then an exercise that needs it
  await page.getByRole("link", { name: "Edit equipment" }).click();
  await page.getByLabel("New kit name").fill("Ab wheel");
  await page.getByLabel("New kit type").selectOption({ label: "Accessory" });
  await page.getByRole("region", { name: "Other kit" }).getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("region", { name: "Other kit" }).getByLabel("Ab wheel: name")).toHaveValue("Ab wheel");
  await page.getByRole("link", { name: "Your exercises" }).click();
  await expect(page.getByText("None yet.")).toBeVisible();
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await expect(form.getByRole("button", { name: "Add exercise" })).toBeDisabled();
  await form.getByLabel("Exercise name").fill("Ab wheel rollout");
  await form.getByLabel("Movement").selectOption({ label: "Core" });
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByLabel("Done with").selectOption({ label: "Plates" });
  await expect(form.getByRole("checkbox", { name: "Two at once, so the weight is for each" })).toBeVisible();
  await form.getByLabel("What it counts").selectOption({ label: "Reps" });
  await form.getByLabel("Done with").selectOption({ label: "Other" });
  await form.getByRole("checkbox", { name: "Ab wheel" }).check();
  await form.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.locator(".kit-row", { hasText: "Ab wheel rollout" })).toContainText("Core · Other · needs Ab wheel");

  // Building a workout: filter by the kit it needs
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await expect(page.getByRole("region", { name: "Your exercises" })).toContainText("Ab wheel rollout");
  await page.getByLabel("Name").fill("Core day");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  const all = page.getByRole("listbox", { name: "All exercises" });
  await page.getByLabel("Kit").selectOption({ label: "Ab wheel" });
  await expect(all.getByRole("option")).toHaveText(["Ab wheel rollout"]);
  await all.getByRole("option", { name: "Ab wheel rollout" }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByLabel("Kit").selectOption({ label: "Any kit" });
  // Nothing is done with a kettlebell yet, so it isn't offered
  await expect(page.getByLabel("Kit").getByRole("option", { name: "Kettlebell" })).toHaveCount(0);

  // One that isn't in the list, made without leaving the workout
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const made = page.getByRole("form", { name: "New exercise" });
  await made.getByLabel("Exercise name").fill("Kettlebell swing");
  await made.getByLabel("Movement").selectOption({ label: "Hinge" });
  await made.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await made.getByLabel("Done with").selectOption({ label: "Kettlebell" });
  await expect(made.getByRole("checkbox", { name: "Two at once, so the weight is for each" })).not.toBeChecked();
  await made.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.getByRole("listbox", { name: "In this workout" }).getByRole("option")).toHaveText(["Ab wheel rollout", "Kettlebell swing"]);
  await expect(page.getByLabel("Kettlebell swing weight")).toBeVisible();
  await page.getByLabel("Kit").selectOption({ label: "Kettlebell" });
  await expect(all).toHaveText("Nothing matches");

  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  // Used now: it can be renamed, but what it counts can't change and it can't be removed
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByRole("link", { name: "Edit exercises" }).click();
  await page.getByRole("button", { name: "Edit Kettlebell swing" }).click();
  const edit = page.getByRole("form", { name: "Change Kettlebell swing" });
  await expect(edit.getByLabel("What it counts")).toBeDisabled();
  await edit.getByLabel("Exercise name").fill("Russian swing");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".kit-row", { hasText: "Russian swing" })).toBeVisible();
  await page.getByRole("button", { name: "Remove Russian swing" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("It's in Core day. Take it out of that programme first.");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // A used exercise that counts reps can still start taking a weight, and nothing else
  await page.getByRole("button", { name: "Edit Ab wheel rollout" }).click();
  const rollout = page.getByRole("form", { name: "Change Ab wheel rollout" });
  await expect(rollout.getByLabel("Done with")).toBeDisabled();
  await expect(rollout.getByLabel("What it counts").getByRole("option")).toHaveText(["Weight and reps", "Reps"]);
  await expect(rollout).toContainText("It can still go from Reps to Weight and reps");
  await rollout.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await rollout.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Edit Ab wheel rollout" }).click();
  await expect(rollout.getByLabel("What it counts")).toBeDisabled();
  await rollout.getByRole("button", { name: "Cancel" }).click();

  // The programme took the new name, and the rollout now takes a weight
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByRole("link", { name: "Core day" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await expect(page.getByRole("listbox", { name: "In this workout" }).getByRole("option")).toHaveText(["Ab wheel rollout", "Russian swing"]);
  await expect(page.getByLabel("Ab wheel rollout weight")).toBeVisible();
});

test("weighted kit: kettlebells in the gym, an exercise done with them builds reps first", async ({ page }) => {
  await start(page);
  await page.getByRole("link", { name: "Edit equipment" }).click();
  const kit = page.getByRole("region", { name: "Weighted kit" });
  await kit.getByLabel("New weighted kit name").fill("Kettlebells");
  await kit.getByRole("button", { name: "+ Add weighted kit" }).click();
  await expect(kit.getByText("No weights yet.")).toBeVisible();
  for (const kg of ["16", "12", "24"]) {
    await kit.getByLabel("Kettlebells: new weight").fill(kg);
    await kit.getByRole("button", { name: "Add a weight" }).click();
  }
  await expect(kit.locator(".plate-kg")).toHaveText(["12kg", "16kg", "24kg"]);
  await kit.getByLabel("Kettlebells: how many 16kg").fill("2");
  await kit.getByLabel("Kettlebells: how many 16kg").blur();
  await expect(kit.getByLabel("Kettlebells: how many 16kg")).toHaveValue("2");
  await kit.getByRole("button", { name: "Remove 24kg from Kettlebells" }).click();
  await expect(kit.locator(".plate-kg")).toHaveText(["12kg", "16kg"]);
  // It isn't other kit an exercise needs; it's what one is done with
  await expect(page.getByRole("region", { name: "Other kit" })).not.toContainText("Kettlebells");

  await page.getByRole("link", { name: "Your exercises" }).click();
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await form.getByLabel("Exercise name").fill("Double kettlebell front squat");
  await form.getByLabel("Movement").selectOption({ label: "Squat" });
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByLabel("Done with").selectOption({ label: "Kettlebells" });
  await expect(form.getByRole("checkbox", { name: "Ab wheel" })).toHaveCount(0);
  await expect(form.getByRole("checkbox", { name: "Kettlebells" })).toHaveCount(0);
  await form.getByRole("checkbox", { name: "Two at once, so the weight is for each" }).check();
  await form.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.locator(".kit-row", { hasText: "Double kettlebell front squat" })).toContainText("Squat · Kettlebells");

  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByLabel("Name").fill("Bells");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await page.getByLabel("Kit").selectOption({ label: "Kettlebells" });
  const all = page.getByRole("listbox", { name: "All exercises" });
  await expect(all.getByRole("option")).toHaveText(["Double kettlebell front squat"]);
  await all.getByRole("option").first().click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await expect(page.getByLabel("Double kettlebell front squat reps")).toHaveValue("8-12");
  await expect(page.getByRole("button", { name: /^Double kettlebell front squat progression: Reps to the top of the range, then \+2\.5kg/ })).toBeVisible();
});

test("the shoulder exercises, prone Y raise and push-up plus, can be chosen for a workout", async ({ page }) => {
  await start(page);
  await page.getByLabel("Name").fill("Shoulders");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();

  const all = page.getByRole("listbox", { name: "All exercises" });
  await page.getByLabel("Search exercises").fill("prone");
  await all.getByRole("option", { name: "Prone Y raise", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByLabel("Search exercises").fill("push-up plus");
  await all.getByRole("option", { name: "Push-up plus", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  const chosen = page.getByRole("listbox", { name: "In this workout" }).getByRole("option");
  await expect(chosen).toHaveCount(2);
  await expect(chosen).toHaveText([/Prone Y raise/, /Push-up plus/]);
});
