import { expect, test, type Locator, type Page } from "@playwright/test";

// A PC: a wide screen and a mouse. The programme builder spreads into three columns.
test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

async function newProgramme(page: Page, name = "Desk plan") {
  await page.goto("./");
  await page.getByLabel("Name").fill("Robin");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/programme"; });
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("region", { name: "All exercises" }).or(page.getByRole("listbox", { name: "All exercises" }))).toBeVisible();
}

/** Changes the plan on its own tab, then goes back to the workouts */
async function onPlan(page: Page, option: string) {
  await page.getByRole("tab", { name: "Plan", exact: true }).click();
  await page.getByRole("radio", { name: option }).check();
  await page.getByRole("tab", { name: "Workouts", exact: true }).click();
}

const day = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const names = (page: Page, name: string) => day(page, name).locator(".wb-ex-name").allInnerTexts();
const lib = (page: Page, name: string) =>
  page.getByRole("listbox", { name: "All exercises" }).getByRole("option").filter({ has: page.getByText(name, { exact: true }) });

/** Drags with the mouse in small steps, as a person does, so the day can show where it will land */
async function drag(page: Page, from: Locator, to: Locator, at?: { x: number; y: number }) {
  // Hovering first waits for the list to settle after a search
  await from.hover();
  await to.scrollIntoViewIfNeeded();
  await from.hover();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = b.x + (at?.x ?? b.width / 2);
  const y = b.y + (at?.y ?? b.height / 2);
  await page.mouse.move(a.x + 10, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 12, { steps: 3 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.move(x + 1, y + 1, { steps: 2 });
  await page.mouse.up();
}

async function search(page: Page, text: string) {
  await page.getByLabel("Search exercises").fill(text);
}

test("build a week at the desk: drag exercises onto days, add from the keyboard, change them on the right, undo, save", async ({ page }) => {
  await newProgramme(page);
  await onPlan(page, "Set days");
  await expect(day(page, "Mon")).toBeVisible();

  // Drag from the list onto Monday, which already has a workout, and onto Wednesday, which is free
  await search(page, "back squat");
  await drag(page, lib(page, "Back squat"), day(page, "Mon"));
  await expect.poll(() => names(page, "Mon")).toEqual(["Back squat"]);
  await search(page, "deadlift");
  await drag(page, lib(page, "Deadlift"), day(page, "Wed"));
  await expect.poll(() => names(page, "Wed")).toEqual(["Deadlift"]);
  await expect(page.getByRole("button", { name: "Wed: Wed" })).toBeVisible();

  // Wednesday is selected now: / searches, Enter adds the highlighted one there
  await page.keyboard.press("Escape");
  await day(page, "Wed").getByRole("button", { name: /^Wed/ }).click();
  await page.keyboard.press("/");
  await expect(page.getByLabel("Search exercises")).toBeFocused();
  await page.keyboard.type("barbell row");
  await page.keyboard.press("Enter");
  await expect.poll(() => names(page, "Wed")).toEqual(["Deadlift", "Barbell row"]);
  // Double-click adds too, and the same exercise twice is refused with a word
  await lib(page, "Barbell row").dblclick();
  await expect(page.getByRole("status").filter({ hasText: "Wed already has Barbell row." })).toBeVisible();

  // The details column changes what's selected
  await day(page, "Mon").getByRole("button", { name: /Back squat/ }).click();
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByLabel("Back squat weight").fill("60");
  await details.getByLabel("Back squat sets").fill("5");
  await details.getByLabel("Back squat reps").fill("5");
  await expect(day(page, "Mon").locator(".wb-ex-line")).toHaveText("5 × 5 · 60kg");

  // Undo takes the reps back, then redo puts them back
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+z");
  await expect(day(page, "Mon").locator(".wb-ex-line")).toHaveText("5 × 8 · 60kg");
  await page.keyboard.press("Control+y");
  await expect(day(page, "Mon").locator(".wb-ex-line")).toHaveText("5 × 5 · 60kg");

  // Ctrl+S saves
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect.poll(() => names(page, "Wed")).toEqual(["Deadlift", "Barbell row"]);
  await expect(day(page, "Mon").locator(".wb-ex-line")).toHaveText("5 × 5 · 60kg");
});

test("move, pair, copy, paste, duplicate and remove with the mouse and keyboard", async ({ page }) => {
  await newProgramme(page);
  await onPlan(page, "Set days");
  await day(page, "Mon").getByRole("button", { name: /^Mon/ }).click();
  for (const ex of ["Back squat", "Bench press", "Barbell row"]) {
    await search(page, ex.toLowerCase());
    await page.getByLabel("Search exercises").press("Enter");
  }
  await expect.poll(() => names(page, "Mon")).toEqual(["Back squat", "Bench press", "Barbell row"]);

  // Drag one exercise onto another day, then back above the squat
  await drag(page, day(page, "Mon").getByRole("button", { name: /Barbell row/ }), day(page, "Thu"));
  await expect.poll(() => names(page, "Thu")).toEqual(["Barbell row"]);
  await expect.poll(() => names(page, "Mon")).toEqual(["Back squat", "Bench press"]);
  await drag(page, day(page, "Thu").getByRole("button", { name: /Barbell row/ }), day(page, "Mon").getByRole("button", { name: /Back squat/ }), { x: 20, y: 4 });
  await expect.poll(() => names(page, "Mon")).toEqual(["Barbell row", "Back squat", "Bench press"]);

  // Alt+arrow moves the selected exercise down
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => names(page, "Mon")).toEqual(["Back squat", "Barbell row", "Bench press"]);

  // Ctrl-click two, and make them a superset
  await day(page, "Mon").getByRole("button", { name: /Bench press/ }).click({ modifiers: ["Control"] });
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByRole("heading", { name: "2 exercises" })).toBeVisible();
  await details.getByRole("button", { name: "Make a superset" }).click();
  await expect(day(page, "Mon").locator(".wb-group")).toContainText("Superset");
  await expect(day(page, "Mon").locator(".wb-group .wb-ex-name")).toHaveText(["Barbell row", "Bench press"]);

  // Copy Monday, paste it on Friday; duplicate Friday onto the next free day
  await day(page, "Mon").getByRole("button", { name: /^Mon/ }).click();
  await page.keyboard.press("Control+c");
  await day(page, "Fri").getByRole("button", { name: /^Fri/ }).click();
  await page.keyboard.press("Control+v");
  await expect.poll(() => names(page, "Fri")).toEqual(["Back squat", "Barbell row", "Bench press"]);
  await expect(day(page, "Fri").getByRole("button", { name: "Fri: Fri" })).toBeVisible();
  await page.keyboard.press("Control+d");
  await expect.poll(() => names(page, "Sat")).toEqual(["Back squat", "Barbell row", "Bench press"]);

  // Delete removes the selected exercise; a day with exercises asks before it's emptied
  await day(page, "Sat").getByRole("button", { name: /Back squat/ }).click();
  await page.keyboard.press("Delete");
  await expect.poll(() => names(page, "Sat")).toEqual(["Barbell row", "Bench press"]);
  await day(page, "Sat").getByRole("button", { name: /^Sat/ }).click();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText("This throws away Sat, with its exercises.");
  await page.getByRole("dialog").getByRole("button", { name: "Throw them away" }).click();
  await expect.poll(() => names(page, "Sat")).toEqual([]);
  await expect(page.getByRole("button", { name: "Sat: Free" })).toBeVisible();
  // ...and Undo brings it back
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => names(page, "Sat")).toEqual(["Barbell row", "Bench press"]);
});

test("several weeks: every week shows, and a whole week is copied over another", async ({ page }) => {
  await newProgramme(page);
  await day(page, "Day 1").getByRole("button", { name: /^Day 1/ }).click();
  await search(page, "back squat");
  await page.getByLabel("Search exercises").press("Enter");
  await onPlan(page, "2 weeks");
  await expect(day(page, "Week 2 Day 1")).toBeVisible();
  await expect.poll(() => names(page, "Week 2 Day 1")).toEqual(["Back squat"]);

  // Change week 1, then copy it over week 2
  await search(page, "deadlift");
  await drag(page, lib(page, "Deadlift"), day(page, "Week 1 Day 1").getByRole("button", { name: /^Back squat/ }), { x: 20, y: 4 });
  await page.getByRole("button", { name: "Week 1", exact: true }).click();
  await page.keyboard.press("Control+c");
  await page.getByRole("button", { name: "Week 2", exact: true }).click();
  await page.keyboard.press("Control+v");
  await expect(page.getByRole("dialog")).toContainText("Copy week 1 over week 2");
  await page.getByRole("dialog").getByRole("button", { name: "Throw them away" }).click();
  await expect.poll(() => names(page, "Week 2 Day 1")).toEqual(["Deadlift", "Back squat"]);

  // In ad hoc, dropping on + Add day makes a new day
  await search(page, "plank");
  await drag(page, lib(page, "Plank"), day(page, "New day").first());
  await expect.poll(() => names(page, "Week 1 Day 2")).toEqual(["Plank"]);
});

test("a workout opened from elsewhere on the PC opens the wide builder with its day selected", async ({ page }) => {
  await newProgramme(page);
  await page.evaluate(() => { location.hash += "/day-1"; });
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Details" }).getByLabel("Workout name")).toHaveValue("Day 1");
});

test("blank rest says the exercise's own usual rest, and a free day lights up while an exercise is dragged over it", async ({ page }) => {
  await newProgramme(page);
  await onPlan(page, "Set days");
  await day(page, "Mon").getByRole("button", { name: /^Mon/ }).click();
  for (const ex of ["Bench press", "Face pull"]) {
    await search(page, ex.toLowerCase());
    await page.getByLabel("Search exercises").press("Enter");
  }
  const details = page.getByRole("complementary", { name: "Details" });
  await day(page, "Mon").getByRole("button", { name: /^Bench press/ }).click();
  await expect(details).toContainText("Left blank, rest is 150 seconds, this exercise's usual.");
  await day(page, "Mon").getByRole("button", { name: /^Face pull/ }).click();
  await expect(details).toContainText("Left blank, rest is 45 seconds, this exercise's usual.");
  await day(page, "Mon").getByRole("button", { name: /^Bench press/ }).click({ modifiers: ["Control"] });
  await expect(details).toContainText("Left blank, each rests for its usual time.");

  // Hold a drag over Wednesday, a free day: it shows it will take it
  const from = day(page, "Mon").getByRole("button", { name: /^Face pull/ });
  await from.hover();
  const a = (await from.boundingBox())!;
  const b = (await day(page, "Wed").boundingBox())!;
  await page.mouse.move(a.x + 10, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 12, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 80, { steps: 6 });
  await page.mouse.move(b.x + b.width / 2 + 1, b.y + 81, { steps: 2 });
  await expect(day(page, "Wed")).toHaveClass(/is-over/);
  await expect(day(page, "Wed")).toHaveCSS("border-top-style", "dashed");
  await page.mouse.up();
  await expect.poll(() => names(page, "Wed")).toEqual(["Face pull"]);
});

test("the programme's parts are numbered tabs; the workouts fill the screen and say which day new exercises go to", async ({ page }) => {
  await newProgramme(page);
  const tabs = page.getByRole("tablist", { name: "Parts of the programme" }).getByRole("tab");
  await expect(tabs).toHaveText(["1Plan", "2Workouts", "3Weights and blocks", "4Daily check", "5Who's on it, copy, delete"]);
  await expect(page.getByRole("tab", { name: "Workouts", exact: true })).toHaveAttribute("aria-selected", "true");

  // The day new exercises go to is named over the list and marked in the plan
  await expect(page.getByText("Adding to Day 1")).toBeVisible();
  await expect(day(page, "Day 1")).toHaveClass(/is-target/);
  await expect(day(page, "Day 1").getByText("Adding here")).toBeVisible();
  await search(page, "back squat");
  await page.getByLabel("Search exercises").press("Enter");
  await expect.poll(() => names(page, "Day 1")).toEqual(["Back squat"]);
  await page.getByRole("tab", { name: "Plan", exact: true }).click();
  await page.getByRole("radio", { name: "Set days" }).check();
  await page.getByRole("tab", { name: "Workouts", exact: true }).click();
  await day(page, "Thu").getByRole("button", { name: /^Thu/ }).click();
  await expect(page.getByText(/^Adding to Thu/)).toBeVisible();
  await expect(day(page, "Thu")).toHaveClass(/is-target/);
  await expect(day(page, "Mon")).not.toHaveClass(/is-target/);

  // Adding many exercises doesn't make the page longer: the day scrolls inside the plan
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const before = await height();
  for (const n of ["Deadlift", "Bench press", "Barbell row", "Plank", "Goblet squat", "Face pull", "Romanian deadlift", "DB curl", "DB lateral raise", "Back squat"]) {
    await search(page, n.toLowerCase());
    await expect(lib(page, n)).toBeVisible();
    await lib(page, n).dblclick();
  }
  await expect.poll(() => names(page, "Thu")).toHaveLength(10);
  expect(await height()).toBeLessThanOrEqual(Math.max(before, 900) + 2);

  // The keys work on the workouts only while they show: Delete on another tab removes nothing
  await day(page, "Thu").getByRole("button", { name: /^Plank/ }).click();
  await page.getByRole("tab", { name: "Weights and blocks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Training blocks" })).toBeVisible();
  await page.locator("body").press("Delete");
  await page.getByRole("button", { name: "Next: Daily check" }).click();
  await expect(page.getByRole("tab", { name: "Daily check", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Workouts", exact: true }).click();
  await expect.poll(() => names(page, "Thu")).toContain("Plank");

  // The tabs go left and right with the arrow keys too
  await page.getByRole("tab", { name: "Workouts", exact: true }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Weights and blocks", exact: true })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Weights and blocks", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("supersets and giant sets by dragging: onto an exercise pairs them, into a group adds, out of one takes it out", async ({ page }) => {
  await newProgramme(page);
  for (const n of ["Back squat", "Bench press", "Barbell row", "Deadlift"]) {
    await search(page, n.toLowerCase());
    await expect(lib(page, n)).toBeVisible();
    await lib(page, n).dblclick();
  }
  await expect.poll(() => names(page, "Day 1")).toEqual(["Back squat", "Bench press", "Barbell row", "Deadlift"]);
  const heads = () => day(page, "Day 1").locator(".wb-group-head").allInnerTexts();
  const card = (n: string) => day(page, "Day 1").getByRole("button", { name: new RegExp(`^${n}`) });

  // Held over the middle of another exercise, it says what it will make
  const from = card("Bench press");
  await from.hover();
  const a = (await from.boundingBox())!;
  const b = (await card("Back squat").boundingBox())!;
  await page.mouse.move(a.x + 10, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 12, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.move(b.x + b.width / 2 + 1, b.y + b.height / 2 + 1, { steps: 2 });
  await expect(day(page, "Day 1").getByText("Makes a superset")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByRole("status")).toHaveText("Now a superset: Back squat and Bench press.");
  await expect.poll(heads).toEqual([expect.stringMatching(/^Superset/i)]);

  // A third dropped among the group's exercises makes it a giant set
  await drag(page, card("Barbell row"), card("Bench press"), { x: 20, y: 4 });
  await expect(page.getByRole("status")).toHaveText("Now a giant set: Back squat, Barbell row and Bench press.");
  await expect.poll(heads).toEqual([expect.stringMatching(/^Giant set/i)]);
  await expect.poll(() => names(page, "Day 1")).toEqual(["Back squat", "Barbell row", "Bench press", "Deadlift"]);

  // Dragged out to the end of the day it stands alone, and the giant set is a superset again
  const box = (await day(page, "Day 1").boundingBox())!;
  await drag(page, card("Barbell row"), day(page, "Day 1"), { x: 30, y: box.height - 12 });
  await expect.poll(heads).toEqual([expect.stringMatching(/^Superset/i)]);
  await expect.poll(() => names(page, "Day 1")).toEqual(["Back squat", "Bench press", "Deadlift", "Barbell row"]);

  // Two standing alone can be paired from Details too
  await card("Deadlift").click();
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByRole("button", { name: "Join the superset above" })).toBeVisible();
  await details.getByRole("button", { name: "Superset with Barbell row" }).click();
  await expect.poll(heads).toEqual([expect.stringMatching(/^Superset/i), expect.stringMatching(/^Superset/i)]);

  // From the list straight into a group
  await search(page, "plank");
  await drag(page, lib(page, "Plank"), card("Barbell row"), { x: 20, y: 4 });
  await expect(page.getByRole("status")).toHaveText("Now a giant set: Deadlift, Plank and Barbell row.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(heads).toEqual([expect.stringMatching(/^Superset/i), expect.stringMatching(/^Superset/i)]);
});
