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
  // A hold has no weight: its time rises, or stays the same
  await expect(page.getByLabel("Plank: next time")).toHaveValue("on");
  await page.getByLabel("Plank: next time").selectOption({ label: "Stays the same" });
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await expect(page.getByRole("button", { name: "Back squat progression: +5kg when you hit your reps" })).toBeVisible();
  // Bench press shared the squat's old rule and keeps it
  await expect(page.getByRole("button", { name: "Bench press progression: +2.5kg when you hit your reps. After 2 misses, drop 10%" })).toBeVisible();
  await expect(page.getByLabel("Plank: next time")).toHaveValue("off");

  // With "show what I did last time", there's nothing to set
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("radio", { name: /Show what I did last time/ }).check();
  await page.getByRole("link", { name: /Day 1/ }).click();
  await expect(page.getByRole("button", { name: /progression:/ })).toHaveCount(0);
  await expect(page.getByLabel(/: next time$/)).toHaveCount(0);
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
  // Removing the kettlebells now asks first, naming the exercise; Cancel keeps them
  await page.goto("./#/equipment");
  await kit.getByRole("button", { name: "Remove Kettlebells", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Remove Kettlebells?" });
  await expect(ask).toContainText("Double kettlebell front squat is done with Kettlebells.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(kit.locator(".plate-kg")).toHaveText(["12kg", "16kg"]);
  await kit.getByRole("button", { name: "Remove Kettlebells", exact: true }).click();
  await ask.getByRole("button", { name: "Remove anyway" }).click();
  await expect(kit.locator(".plate-kg")).toHaveCount(0);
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

// From the whole-app test of building a programme (chunk 7)

async function startAs(page: Page, name: string) {
  await page.goto("./");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: "Teal" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

async function createProgramme(page: Page, name: string) {
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Not saved yet.")).toBeVisible();
}

/** Opens a workout from the plan (in one week's section if given), names it, gives it these exercises, and goes back. */
async function fillWorkout(page: Page, link: RegExp, name: string, exercises: string[], week?: string) {
  const scope = week ? page.getByRole("region", { name: week }) : page.locator("main");
  await scope.getByRole("link", { name: link }).click();
  await page.getByLabel("Workout name").fill(name);
  const all = page.getByRole("listbox", { name: "All exercises" });
  for (const exercise of exercises) {
    await page.getByLabel("Search exercises").fill(exercise);
    await all.getByRole("option", { name: exercise, exact: true }).click();
    await page.getByRole("button", { name: "Add highlighted" }).click();
  }
  await page.getByRole("link", { name: "Done" }).first().click();
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
}

async function saveAndUse(page: Page, startOn?: string) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  if (startOn) await page.getByLabel("Start on").fill(startOn);
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: /is on this programme/ })).toBeVisible();
}

async function onDay(page: Page, date: string) {
  await page.clock.setSystemTime(new Date(`${date}T10:00:00`));
  await page.goto("./#/today");
  await page.reload();
}

async function doTodaysWorkout(page: Page) {
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("button", { name: /Set 1 done/ }).first().click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  // Saved once it's back on Today
  await expect(page).toHaveURL(/#\/today/);
}

test("ad hoc every 2 weeks with rest days: Today waits out the rest days and runs A, B, C, D, then A again", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-04T10:00:00") }); // a Monday
  await startAs(page, "Sam");
  await createProgramme(page, "Two-week cycle");
  await fillWorkout(page, /Day 1/, "A", ["Back squat"]);
  await page.getByRole("button", { name: "+ Add day" }).click();
  await fillWorkout(page, /Day 2/, "B", ["Deadlift"]);
  await page.getByLabel("Rest days between workouts").selectOption({ label: "At least 2" });
  await page.getByRole("radio", { name: "2 weeks", exact: true }).check();
  // Week 2 starts as a copy of week 1, to change
  await expect(page.getByRole("region", { name: "Week 2" })).toContainText("A");
  await fillWorkout(page, /^Day 1/, "C", ["Bench press"], "Week 2");
  await fillWorkout(page, /^Day 2/, "D", ["Pull-up"], "Week 2");
  await expect(page.getByRole("region", { name: "Week 1" })).not.toContainText("Bench press");
  await saveAndUse(page);

  const expected: [string, string][] = [
    ["2027-01-04", "A"],
    ["2027-01-07", "B"],
    ["2027-01-10", "C"],
    ["2027-01-13", "D"],
    ["2027-01-16", "A"],
  ];
  for (const [date, workout] of expected) {
    await onDay(page, date);
    await expect(page.getByRole("heading", { name: workout, exact: true })).toBeVisible();
    await doTodaysWorkout(page);
    // The day you trained isn't counted as a rest day
    await expect(page.locator("main")).toContainText("after 2 rest days.");
    // The next day is a rest day, saying when the next workout is
    const dayAfter = new Date(`${date}T10:00:00`);
    dayAfter.setDate(dayAfter.getDate() + 1);
    await onDay(page, dayAfter.toISOString().slice(0, 10));
    await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
    const due = new Date(`${date}T10:00:00`);
    due.setDate(due.getDate() + 3);
    await expect(page.locator("main")).toContainText(` is next, on ${due.toLocaleDateString("en-GB", { weekday: "long" })}.`);
    await expect(page.getByRole("button", { name: "Train today anyway" })).toBeVisible();
  }
});

test("set days every 3 weeks: a missed workout stays missed, walk and rest days show, and week 1 comes round again", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-06T10:00:00") }); // a Wednesday
  await startAs(page, "Sam");
  await createProgramme(page, "Three-week cycle");
  await page.getByRole("radio", { name: "Set days" }).check();
  await page.getByRole("combobox", { name: "Thu is" }).selectOption("workout");
  await page.getByRole("combobox", { name: "Sat is" }).selectOption({ label: "Walk" });
  await page.getByRole("combobox", { name: "Sun is" }).selectOption({ label: "Rest" });
  await page.getByRole("radio", { name: "3 weeks", exact: true }).check();
  const workouts: [string, string, string, string, string][] = [
    ["Week 1", "A", "Back squat", "B", "Deadlift"],
    ["Week 2", "C", "Bench press", "D", "Pull-up"],
    ["Week 3", "E", "Front squat", "F", "Overhead press"],
  ];
  for (const [week, mon, monEx, thu, thuEx] of workouts) {
    await fillWorkout(page, /^Mon/, mon, [monEx], week);
    await fillWorkout(page, /^Thu/, thu, [thuEx], week);
  }
  await saveAndUse(page);

  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByText("Nothing planned today")).toBeVisible();
  await onDay(page, "2027-01-07");
  await expect(page.getByRole("heading", { name: "B", exact: true })).toBeVisible();
  await doTodaysWorkout(page);
  await onDay(page, "2027-01-09");
  await expect(page.getByRole("heading", { name: "Walk", exact: true })).toBeVisible();
  await onDay(page, "2027-01-10");
  await expect(page.getByRole("heading", { name: "Rest day", exact: true })).toBeVisible();
  await onDay(page, "2027-01-11");
  await expect(page.getByRole("heading", { name: "C", exact: true })).toBeVisible();
  // Thursday 14th's D is missed: the calendar moves on to week 3
  await onDay(page, "2027-01-18");
  await expect(page.getByRole("heading", { name: "E", exact: true })).toBeVisible();
  await onDay(page, "2027-01-25");
  await expect(page.getByRole("heading", { name: "A", exact: true })).toBeVisible();
  await expect(page.locator("main")).toContainText("Week 1");
});

test("make a copy to change by itself, and move a start date later without losing history", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-04T10:00:00") }); // a Monday
  await startAs(page, "Sam");
  await createProgramme(page, "Base");
  await fillWorkout(page, /Day 1/, "A", ["Back squat"]);
  await page.getByRole("button", { name: "+ Add day" }).click();
  await fillWorkout(page, /Day 2/, "B", ["Deadlift"]);
  await saveAndUse(page);
  await page.getByRole("link", { name: "Today" }).click();
  await doTodaysWorkout(page);

  // The copy changes by itself, and nobody moves onto it
  await expect(page.getByRole("heading", { name: "B", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Base", exact: true }).click();
  await page.getByRole("button", { name: "Make a copy" }).click();
  await expect(page.getByRole("heading", { name: /Use this programme for Sam/ })).toBeVisible();
  await page.getByLabel("Programme name").fill("Base, lighter");
  await page.getByRole("button", { name: "Remove day 2" }).click();
  await expect(page.getByRole("dialog")).toContainText("This throws away B, with its exercises.");
  await page.getByRole("dialog").getByRole("button", { name: "Throw them away" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("link", { name: "Programmes", exact: true }).click();
  await expect(page.locator(".programme-row", { hasText: "Base, lighter" })).toContainText("1 workout a week");
  await expect(page.locator(".programme-row", { hasText: "Base, lighter" })).not.toContainText("Sam");
  await expect(page.locator(".programme-row").filter({ hasNotText: "lighter" })).toContainText("2 workouts a week · Sam");

  // Start date moved a week later: Monday's workout stays in the log, and Today says when it starts
  await page.getByRole("link", { name: "Base Ad hoc · 2 workouts a week · Sam" }).click();
  await page.getByLabel("Started on").fill("2027-01-11");
  await page.getByRole("button", { name: "Change start date" }).click();
  await expect(page.getByRole("button", { name: "Change start date" })).toBeHidden();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.locator("main")).toContainText("Starts Monday, 11 January 2027");
  await page.getByRole("link", { name: "Progress" }).click();
  await page.getByRole("gridcell", { name: /Monday, 4 January 2027/ }).click();
  await expect(page.locator(".day-log")).toContainText("Back squat");
  await onDay(page, "2027-01-11");
  await expect(page.getByRole("heading", { name: "B", exact: true })).toBeVisible();
});

test("choosing exercises: add everything shown, filters, take out, a reps range, and leaving a giant set", async ({ page }) => {
  await startAs(page, "Sam");
  await createProgramme(page, "Chooser");
  await page.getByRole("link", { name: /Day 1/ }).click();
  const all = page.getByRole("listbox", { name: "All exercises" });
  const chosen = page.getByRole("listbox", { name: "In this workout" });

  await page.getByLabel("Kit").selectOption({ label: "Dumbbells" });
  await page.getByLabel("Movement").selectOption({ label: "Isolation" });
  const shown = await all.getByRole("option").count();
  expect(shown).toBeGreaterThan(3);
  await page.getByRole("button", { name: "Add everything shown" }).click();
  await expect(chosen.getByRole("option")).toHaveCount(shown);
  await expect(all.getByRole("option")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove all" }).click();
  await expect(chosen.getByRole("option")).toHaveCount(0);

  await page.getByLabel("Kit").selectOption({ label: "Any kit" });
  await page.getByLabel("Movement").selectOption({ label: "All movements" });
  await page.getByLabel("Search exercises").fill("zzz");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await page.getByLabel("Search exercises").fill("");
  for (const exercise of ["Back squat", "Barbell row", "Plank", "Dip"]) {
    await all.getByRole("option", { name: exercise, exact: true }).click();
  }
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await chosen.getByRole("option", { name: "Dip", exact: true }).click();
  await page.getByRole("button", { name: "Remove highlighted" }).click();
  await expect(chosen.getByRole("option")).toHaveCount(3);

  // A range, typed with spaces or a dash from another keyboard, is tidied
  const reps = page.getByLabel("Back squat reps", { exact: true });
  await reps.fill("8 – 12");
  await reps.blur();
  await expect(reps).toHaveValue("8-12");

  await page.getByRole("button", { name: "Pair exercises" }).click();
  for (const exercise of ["Back squat", "Barbell row", "Plank"]) await page.getByRole("checkbox", { name: exercise }).click();
  await expect(page.getByText("3 chosen: a giant set.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await expect(page.locator(".group-giant")).toHaveCount(1);
  // Taking one out of the workout leaves a superset of the other two
  await chosen.getByRole("option", { name: "Barbell row", exact: true }).click();
  await page.getByRole("button", { name: "Remove highlighted" }).click();
  await expect(page.locator(".group-giant")).toHaveCount(0);
  await expect(page.locator(".group-superset")).toContainText("Back squat");
  await expect(page.locator(".group-superset")).toContainText("Plank");
  await expect(reps).toHaveValue("8-12");
});

test("fewer repeat weeks, a set day changed away from Workout, and Copy week 1 here ask before throwing workouts away", async ({ page }) => {
  await startAs(page, "Sam");
  await createProgramme(page, "Weeks");
  await page.getByRole("radio", { name: "Set days" }).check();
  await fillWorkout(page, /^Mon/, "Squat day", ["Back squat"]);
  await page.getByRole("radio", { name: "2 weeks", exact: true }).check();
  // Week 2's Monday gets its own exercises
  await fillWorkout(page, /Squat day/, "Deadlift day", ["Deadlift"], "Week 2");
  const week2 = page.getByRole("region", { name: "Week 2" });
  const dialog = page.getByRole("dialog");

  // Back to 1 week: asked, and Cancel keeps week 2
  await page.getByRole("radio", { name: "1 week", exact: true }).click();
  await expect(dialog).toContainText("Repeat every week?");
  await expect(dialog).toContainText("This throws away Deadlift day, with its exercises.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("radio", { name: "2 weeks", exact: true })).toBeChecked();
  await expect(week2).toContainText("Deadlift day");

  // Week 2's Monday to Rest: asked, and Cancel keeps it a workout
  await week2.getByRole("combobox", { name: "Mon is" }).selectOption({ label: "Rest" });
  await expect(dialog).toContainText("Make Mon in week 2 Rest?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(week2.getByRole("combobox", { name: "Mon is" })).toHaveValue("workout");
  await expect(week2).toContainText("Deadlift day");

  // Copy week 1 here: asked; yes replaces it
  await week2.getByRole("button", { name: "Copy week 1 here" }).click();
  await expect(dialog).toContainText("Copy week 1 over week 2?");
  await dialog.getByRole("button", { name: "Throw them away" }).click();
  await expect(week2).toContainText("Squat day");
  await expect(week2).not.toContainText("Deadlift day");

  // Now week 2 is just like week 1, going back to 1 week loses nothing, so isn't asked
  await page.getByRole("radio", { name: "1 week", exact: true }).check();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Every week" })).toBeVisible();
});

test("removing a day with exercises asks first; an empty day goes without asking", async ({ page }) => {
  await startAs(page, "Sam");
  await createProgramme(page, "Days");
  await fillWorkout(page, /Day 1/, "A", ["Back squat"]);
  await page.getByRole("button", { name: "+ Add day" }).click();
  await fillWorkout(page, /Day 2/, "B", ["Deadlift"]);
  await page.getByRole("button", { name: "+ Add day" }).click();
  const dialog = page.getByRole("dialog");

  // Day 3 has nothing in it, so nothing is lost
  await page.getByRole("button", { name: "Remove day 3" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Day 3/ })).toHaveCount(0);

  // B has an exercise: asked, Escape and Cancel both keep it
  await page.getByRole("button", { name: "Remove day 2" }).click();
  await expect(dialog).toContainText("Remove day 2?");
  await expect(dialog).toContainText("This throws away B, with its exercises.");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("link", { name: /B/ })).toBeVisible();
  await page.getByRole("button", { name: "Remove day 2" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("link", { name: /B/ })).toBeVisible();
});

test("fewer weeks names only the workouts that would really go", async ({ page }) => {
  await startAs(page, "Sam");
  await createProgramme(page, "Weeks");
  await fillWorkout(page, /Day 1/, "A", ["Back squat"]);
  await page.getByRole("button", { name: "+ Add day" }).click();
  await fillWorkout(page, /Day 2/, "B", ["Deadlift"]);
  await page.getByRole("radio", { name: "3 weeks", exact: true }).check();
  const dialog = page.getByRole("dialog");

  // Week 2's B gets its own exercises; week 3 gets its own A, still called A
  await fillWorkout(page, /B/, "B", ["Barbell row"], "Week 2");
  await fillWorkout(page, /A/, "A", ["Front squat"], "Week 3");

  // 3 weeks to 2: only week 3's A goes (its B is still week 1's)
  await page.getByRole("radio", { name: "2 weeks", exact: true }).click();
  await expect(dialog).toContainText("This throws away A, with its exercises.");
  await dialog.getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByRole("heading", { name: "Week 3" })).toHaveCount(0);

  // 2 weeks to 1: only week 2's B, not its A
  await page.getByRole("radio", { name: "1 week", exact: true }).click();
  await expect(dialog).toContainText("This throws away B, with its exercises.");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Copy week 1 here makes week 2 the same again, and then 1 week goes without asking
  await page.getByRole("region", { name: "Week 2" }).getByRole("button", { name: "Copy week 1 here" }).click();
  await dialog.getByRole("button", { name: "Throw them away" }).click();
  await page.getByRole("radio", { name: "1 week", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "1 week", exact: true })).toBeChecked();
});

test("after throwing a week away, Discard brings back the saved programme", async ({ page }) => {
  await startAs(page, "Sam");
  await createProgramme(page, "Saved");
  await fillWorkout(page, /Day 1/, "Heavy", ["Back squat"]);
  await page.getByRole("radio", { name: "2 weeks", exact: true }).check();
  await fillWorkout(page, /Heavy/, "Light", ["Front squat"], "Week 2");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("radio", { name: "1 week", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByRole("heading", { name: "Week 2" })).toHaveCount(0);
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("radio", { name: "2 weeks", exact: true })).toBeChecked();
  await expect(page.getByRole("region", { name: "Week 2" })).toContainText("Light");
});
