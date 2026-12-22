import { expect, test, type Locator, type Page } from "@playwright/test";

// The test thread's checks of the wide programme builder on a PC (PR 84): a wide screen and a mouse.
const pc = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };

async function newProgramme(page: Page, name = "Desk plan") {
  await page.goto("./");
  await page.getByLabel("Name").fill("Robin");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/programme"; });
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
}

/** Changes the plan on its own tab, then goes back to the workouts */
async function onPlan(page: Page, option: string) {
  await page.getByRole("tab", { name: "Plan", exact: true }).click();
  await page.getByRole("radio", { name: option }).check();
  await page.getByRole("tab", { name: "Workouts", exact: true }).click();
}

const day = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const names = (page: Page, name: string) => day(page, name).locator(".wb-ex-name").allInnerTexts();
const dayHead = (page: Page, name: string) => day(page, name).locator(".wb-day-head");
const lib = (page: Page, name: string) =>
  page.getByRole("listbox", { name: "All exercises" }).getByRole("option").filter({ has: page.getByText(name, { exact: true }) });

/** Adds an exercise to the selected day by searching and double-clicking it */
async function addTo(page: Page, dayName: string, exercise: string) {
  await page.keyboard.press("Escape");
  await dayHead(page, dayName).click();
  await page.getByLabel("Search exercises").fill(exercise);
  await lib(page, exercise).dblclick();
  await expect.poll(() => names(page, dayName)).toContain(exercise);
}

/** Drags with the mouse in small steps, as a person does */
async function drag(page: Page, from: Locator, to: Locator) {
  await from.hover();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 10, a.y + 6);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 12, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.move(b.x + b.width / 2 + 1, b.y + b.height / 2 + 1, { steps: 2 });
  await page.mouse.up();
}

test.describe("on a PC", () => {
  test.use(pc);

  test("a pasted or duplicated workout with exercises asks before Delete or Rest throws it away", async ({ page }) => {
    await newProgramme(page);
    await onPlan(page, "Set days");
    await addTo(page, "Mon", "Back squat");
    await addTo(page, "Mon", "Bench press");

    // Paste Mon onto Wed, then Delete Wed: it asks, and Cancel keeps it
    await page.keyboard.press("Escape");
    await dayHead(page, "Mon").click();
    await page.keyboard.press("Control+c");
    await dayHead(page, "Wed").click();
    await page.keyboard.press("Control+v");
    await expect.poll(() => names(page, "Wed")).toHaveLength(2);
    await page.keyboard.press("Escape");
    await dayHead(page, "Wed").click();
    await page.keyboard.press("Delete");
    const ask = page.getByRole("dialog");
    await expect(ask).toContainText("This throws away Wed, with its exercises.");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => names(page, "Wed")).toHaveLength(2);

    // Ctrl+D onto Tue, then make Tue a rest day: it asks too
    await dayHead(page, "Mon").click();
    await page.keyboard.press("Control+d");
    await expect.poll(() => names(page, "Tue")).toHaveLength(2);
    await page.keyboard.press("Escape");
    await dayHead(page, "Tue").click();
    await page.getByRole("complementary", { name: "Details" }).getByLabel("Tue is").selectOption({ label: "Rest" });
    await expect(page.getByRole("dialog")).toContainText("This throws away Tue, with its exercises.");
  });

  test("a rest typed in the builder is the rest the workout counts down; blank keeps the usual rest", async ({ page }) => {
    await newProgramme(page);
    // Today's day, so the workout is due today
    const today = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()]!;
    await onPlan(page, "Set days");
    // Monday starts as a workout: it needs something in it to save
    if (today !== "Mon") await addTo(page, "Mon", "Plank");
    await addTo(page, today, "Bench press");
    await addTo(page, today, "Face pull");
    const details = page.getByRole("complementary", { name: "Details" });
    await day(page, today).getByRole("button", { name: /^Face pull/ }).click();
    await details.getByLabel("Face pull rest").fill("200");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+s");
    await expect(page.getByText("Saved.").first()).toBeVisible();
    await page.getByRole("tab", { name: "Who's on it, copy, delete" }).click();
    await page.getByRole("button", { name: "Use this programme" }).click();
    await page.evaluate(() => { location.hash = "#/"; });
    await page.getByRole("button", { name: "Start workout" }).click();

    const face = page.locator("section, article, li").filter({ has: page.getByText("Face pull", { exact: true }) })
      .filter({ has: page.getByRole("button", { name: "Set 1 done" }) }).last();
    await face.getByRole("button", { name: "Set 1 done" }).click();
    await expect(page.getByText(/Rest 3:(20|19)/)).toBeVisible();
  });

  test("a typed rest is kept after saving and opening the programme again", async ({ page }) => {
    await newProgramme(page);
    await addTo(page, "Day 1", "Back squat");
    const details = page.getByRole("complementary", { name: "Details" });
    await day(page, "Day 1").getByRole("button", { name: /^Back squat/ }).click();
    await details.getByLabel("Back squat rest").fill("150");
    // Numbers that won't do say why and aren't used
    await details.getByLabel("Back squat rest").fill("-1");
    await expect(details.getByText("A whole number, 0 to 3600, or blank")).toBeVisible();
    await details.getByLabel("Back squat rest").fill("150");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+s");
    await expect(page.getByText("Saved.").first()).toBeVisible();
    await page.reload();
    await day(page, "Day 1").getByRole("button", { name: /^Back squat/ }).click();
    await expect(details.getByLabel("Back squat rest")).toHaveValue("150");
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  });

  test("a drag let go outside any day, or a wobble while clicking, moves nothing", async ({ page }) => {
    await newProgramme(page);
    await onPlan(page, "Set days");
    await addTo(page, "Mon", "Back squat");
    await addTo(page, "Mon", "Bench press");
    const before = await names(page, "Mon");
    const card = day(page, "Mon").getByRole("button", { name: /^Bench press/ });
    const a = (await card.boundingBox())!;
    await page.mouse.move(a.x + 10, a.y + 6);
    await page.mouse.down();
    await page.mouse.move(a.x + 40, a.y + 20, { steps: 3 });
    await page.mouse.move(700, 880, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(a.x + 20, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(a.x + 22, a.y + 12, { steps: 2 });
    await page.mouse.up();
    expect(await names(page, "Mon")).toEqual(before);
    expect(await names(page, "Wed")).toEqual([]);
    // And a real drag onto a Free day still works
    await drag(page, card, day(page, "Sat"));
    await expect.poll(() => names(page, "Sat")).toEqual(["Bench press"]);
  });

  test("long names wrap inside their columns at 1280 and 1920", async ({ page }) => {
    await newProgramme(page, "Supercalifragilisticexpialidociousprogrammenamewithoutanyspaces");
    await onPlan(page, "Set days");
    await page.getByRole("button", { name: "+ New exercise" }).click();
    const form = page.getByRole("form", { name: "New exercise" });
    await form.getByLabel("Exercise name").fill("Single-arm landmine Romanian deadlift with a pause at the knee, slow eccentric x");
    await form.getByLabel("Movement").selectOption({ label: "Hinge" });
    await form.getByRole("button", { name: "Add exercise" }).click();
    await expect.poll(() => names(page, "Mon")).toHaveLength(1);
    await dayHead(page, "Mon").click();
    await page.getByRole("complementary", { name: "Details" }).getByLabel("Workout name")
      .fill("Heavy lower body and upper pull day with extra core finisher");
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const mon = (await day(page, "Mon").boundingBox())!;
      const name = (await day(page, "Mon").locator(".wb-ex-name").boundingBox())!;
      expect(name.x + name.width).toBeLessThanOrEqual(mon.x + mon.width);
    }
  });
});

test.describe("on a touch screen 1280 wide", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true });

  test("keeps the tablet builder", async ({ page }) => {
    await newProgramme(page, "Tab plan");
    await expect(page.getByRole("link", { name: /Day 1/ })).toBeVisible();
    await expect(page.getByRole("listbox", { name: "All exercises" })).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Details" })).toHaveCount(0);
  });
});
