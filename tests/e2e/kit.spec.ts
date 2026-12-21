import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/** Sam's demo: a home gym with a rack, bench, plates, dumbbells and a pull-up bar, and a programme that uses more. */
async function samDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

test("kit is matched to the app's list, edited in place, and kit a programme needs that the gym hasn't got is pointed out", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/equipment");

  // What the programme needs that the gym hasn't got, kit by kit
  const needs = page.getByRole("region", { name: "Kit the programmes need" });
  await expect(needs.getByRole("note").filter({ hasText: "cable" })).toHaveText(
    "Demo: two-session strength has Cable triceps pushdown, which needs cable and pulleys, and Home gym hasn't got any. It stays in the plan: swap on the day, or change the programme.");
  // The bench is there under its own name, and its guess counts before it's saved
  const match = page.getByRole("region", { name: "Match your kit" });
  await expect(match.getByLabel("Bench is")).toHaveValue("abx-bench");
  await expect(needs.getByRole("note").filter({ hasText: "adjustable bench" })).toHaveCount(0);
  await expect(needs).toContainText("This counts the guesses under Match your kit.");
  await match.getByRole("button", { name: "Save this match" }).click();
  await expect(match).toHaveCount(0);
  await expect(needs).not.toContainText("This counts the guesses");
  const other = page.getByRole("region", { name: "Other kit" });
  await expect(other.getByLabel("Bench: counts as")).toHaveValue("abx-bench");

  // Adding a cable machine: it's guessed, matched, and the cable note goes
  await page.getByLabel("New kit name").fill("Cable machine");
  await other.getByRole("button", { name: "Add" }).click();
  await expect(match.getByLabel("Cable machine is")).toHaveValue("cable-pulleys");
  await expect(needs.getByRole("note").filter({ hasText: "cable" })).toHaveCount(0);
  await match.getByRole("button", { name: "Save this match" }).click();
  await expect(match).toHaveCount(0);

  // Renamed and retyped in place, it keeps its match
  await other.getByLabel("Cable machine: name").fill("Cable tower");
  await other.getByLabel("Cable machine: name").blur();
  await other.getByLabel("Cable tower: type").selectOption({ label: "Cable" });
  await expect(other.getByLabel("Cable tower: type")).toHaveValue("cable");
  await expect(other.getByLabel("Cable tower: counts as")).toHaveValue("cable-pulleys");

  // Saying it's nothing on the list brings the note back, and doesn't ask again
  await other.getByLabel("Cable tower: counts as").selectOption({ label: "Nothing on the list" });
  await expect(needs.getByRole("note").filter({ hasText: "cable" })).toHaveCount(1);
  await expect(match).toHaveCount(0);

  // The builder says the same about its programme
  await page.goto("./#/programme/demo-strength");
  await expect(page.getByRole("region", { name: "Kit this programme needs" }).getByRole("note").filter({ hasText: "battle ropes" }))
    .toContainText("Demo: two-session strength has Battle ropes, double waves, which needs battle ropes, and Home gym hasn't got any.");
});

test("removing kit an exercise needs is pointed out, and renaming kit keeps your exercises' link to it", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/equipment");
  await page.getByRole("region", { name: "Match your kit" }).getByRole("button", { name: "Save this match" }).click();
  const needs = page.getByRole("region", { name: "Kit the programmes need" });
  await expect(needs.getByRole("note").filter({ hasText: "adjustable bench" })).toHaveCount(0);

  // An exercise of your own that needs the bench
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await form.getByLabel("Exercise name").fill("Bench hip thrust");
  await form.getByLabel("Movement").selectOption({ label: "Hinge" });
  await form.getByRole("checkbox", { name: "Bench" }).check();
  await form.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.locator(".kit-row", { hasText: "Bench hip thrust" })).toContainText("needs Bench");

  // Renamed in place: still the same kit, so the exercise still needs it by its new name
  await page.goto("./#/equipment");
  const other = page.getByRole("region", { name: "Other kit" });
  await other.getByLabel("Bench: name").fill("Flat bench");
  await other.getByLabel("Bench: name").blur();
  await expect(other.getByLabel("Flat bench: counts as")).toHaveValue("abx-bench");
  await page.goto("./#/exercises");
  await expect(page.locator(".kit-row", { hasText: "Bench hip thrust" })).toContainText("needs Flat bench");

  // Removed: the programme's bench work is pointed out
  await page.goto("./#/equipment");
  await other.getByRole("button", { name: "Remove Flat bench" }).click();
  await expect(needs.getByRole("note").filter({ hasText: "adjustable bench" }))
    .toContainText("Demo: two-session strength has Bench press and Chest-supported DB row, which need an adjustable bench, and Home gym hasn't got one.");
});

// From the whole-app test, chunk 8 (gyms and equipment). Sam (and Alex) on Block 1, from 1 January 2027.
async function onBlock1(page: Page, name = "Sam", tweak?: (p: Record<string, any>) => void) {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const block1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  block1.updatedAt = "2026-11-07T17:00:00Z";
  tweak?.(block1);
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [block1], logs: [] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await addOnBlock1(page, name);
}

async function addOnBlock1(page: Page, name: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
  await page.goto("./#/programme/strength-block-1");
  // On the PC, who's on it has its own tab
  const use = page.getByRole("button", { name: "Use this programme" });
  const tab = page.getByRole("tab", { name: "Who's on it, copy, delete" });
  await use.or(tab).first().waitFor();
  if (await tab.isVisible()) await tab.click();
  await use.click();
  await expect(page.getByRole("heading", { name: `${name} is on this programme` })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
}

async function addGym(page: Page, name: string, from: string) {
  await page.getByRole("button", { name: "+ Add a gym" }).click();
  await page.getByLabel("New gym name").fill(name);
  await page.getByLabel("Start the new gym from").selectOption({ label: from });
  await page.getByRole("button", { name: "Add gym" }).click();
  await expect(page.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
}

const target = (page: Page, exercise: string) => page.locator(".preview-row", { hasText: exercise }).locator(".preview-target");

test("a gym copied from home has its own kit, and a gym started from nothing says what it's missing", async ({ page }) => {
  await onBlock1(page);
  await page.goto("./#/equipment");
  await addGym(page, "Hotel", "A copy of Home gym");
  const plates = "Bodymax iron plates (carry cut-outs)";
  await expect(page.getByLabel(`${plates}: how many 1.25kg`)).toHaveValue("4");
  await page.getByRole("button", { name: `Remove 1.25kg plates from ${plates}` }).click();
  await expect(page.getByLabel(`${plates}: how many 1.25kg`)).toHaveCount(0);
  // Home keeps its 1.25s
  await page.getByRole("link", { name: "Home gym (home)" }).click();
  await expect(page.getByLabel(`${plates}: how many 1.25kg`)).toHaveValue("4");

  await addGym(page, "Empty", "Nothing");
  await expect(page.getByRole("region", { name: "Bars" })).toContainText("No bars.");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByLabel("Training at").locator("option")).toHaveText(["Home gym", "Hotel", "Empty"]);
  await page.getByLabel("Training at").selectOption({ label: "Empty" });
  await page.goto("./#/equipment/empty");
  await expect(page.getByRole("region", { name: "Kit the programmes need" }).getByRole("note").filter({ hasText: "dumbbells" }))
    .toContainText("which need dumbbells, and Empty hasn't got any.");
  await expect(page.getByRole("region", { name: "Bars" }).getByRole("note").filter({ hasText: "uses a barbell" }))
    .toContainText("Until it's added, targets assume it weighs 20kg.");
  // Only what a bare gym can do is offered as a swap
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("button", { name: "Swap" }).first().click();
  await expect(page.getByRole("button", { name: "Bodyweight squat" })).toBeVisible();
});

test("dumbbells: an unticked pair is skipped, and loadable handles with enough plates fill the gaps", async ({ page }) => {
  await onBlock1(page, "Sam", (p) => p.workouts[0].items.unshift(
    { type: "single", tier: "secondary", slots: [{ exercise: "goblet-squat", sets: 3, reps: { min: 10, max: 12 }, progression: "double-2-5", start: { kg: 12.5 } }] }));
  await page.goto("./#/equipment");
  await addGym(page, "DB", "Nothing");
  await page.getByRole("button", { name: "+ Add fixed dumbbells" }).click();
  for (const kg of ["10", "12", "16"]) {
    await page.getByLabel("Dumbbells: new pair").fill(kg);
    await page.getByLabel("Dumbbells: new pair").press("Enter");
    await expect(page.getByRole("checkbox", { name: `${kg}kg`, exact: true })).toBeChecked();
  }
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByLabel("Training at").selectOption({ label: "DB" });
  await expect(target(page, "Goblet squat")).toContainText("12kg");

  // The 12s are lent out
  await page.goto("./#/equipment/db");
  await page.getByRole("checkbox", { name: "12kg", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "12kg", exact: true })).not.toBeChecked();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "Goblet squat")).toContainText("10kg");

  // Handles of 2.5kg, with 4 of each small plate, can make 12.5kg
  await page.goto("./#/equipment/db");
  await page.getByRole("button", { name: "+ Add a plate set" }).click();
  for (const kg of ["1.25", "2.5", "5"]) {
    await page.getByLabel("Plates: new plate size").fill(kg);
    await page.getByLabel("Plates: new plate size").press("Enter");
    await page.getByLabel(`Plates: how many ${kg}kg`).fill("4");
    await page.getByLabel(`Plates: how many ${kg}kg`).blur();
    await expect(page.getByLabel(`Plates: how many ${kg}kg`)).toHaveValue("4");
  }
  await page.getByRole("button", { name: "+ Add loadable handles" }).click();
  await page.getByLabel(/handle weight/).fill("2.5");
  await page.getByLabel(/handle weight/).blur();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "Goblet squat")).toContainText("12.5kg");
});

test("weighted kit done two at once rounds only to weights there are two of", async ({ page }) => {
  await onBlock1(page);
  await page.goto("./#/equipment");
  const kit = page.getByRole("region", { name: "Weighted kit" });
  await kit.getByLabel("New weighted kit name").fill("Kettlebells");
  await kit.getByRole("button", { name: "+ Add weighted kit" }).click();
  for (const kg of ["12", "16", "24"]) {
    await kit.getByLabel("Kettlebells: new weight").fill(kg);
    await kit.getByRole("button", { name: "Add a weight" }).click();
  }
  await kit.getByLabel("Kettlebells: how many 16kg").fill("2");
  await kit.getByLabel("Kettlebells: how many 16kg").blur();
  await expect(kit.getByLabel("Kettlebells: how many 16kg")).toHaveValue("2");

  for (const [name, two] of [["KB swing", false], ["Double KB front squat", true]] as const) {
    await page.goto("./#/exercises");
    await page.getByRole("button", { name: "+ New exercise" }).click();
    const form = page.getByRole("form", { name: "New exercise" });
    await form.getByLabel("Exercise name").fill(name);
    await form.getByLabel("Movement").selectOption({ label: two ? "Squat" : "Hinge" });
    await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
    await form.getByLabel("Done with").selectOption({ label: "Kettlebells" });
    if (two) await form.getByRole("checkbox", { name: "Two at once, so the weight is for each" }).check();
    await form.getByRole("button", { name: "Add exercise" }).click();
    await expect(page.locator(".kit-row", { hasText: name })).toBeVisible();
  }
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("link", { name: /Session A/ }).first().click();
  await page.getByLabel("Kit").selectOption({ label: "Kettlebells" });
  await page.getByRole("button", { name: "Add everything shown" }).click();
  for (const name of ["KB swing", "Double KB front squat"]) {
    await page.getByLabel(`${name} weight`).fill("22");
    await page.getByLabel(`${name} weight`).blur();
  }
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // One 24kg bell: a single 22kg swing goes up to it, a pair of 22s comes down to the 16s
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "KB swing")).toContainText("24kg");
  await expect(target(page, "Double KB front squat")).toContainText("16kg each");
  await page.goto("./#/equipment");
  await kit.getByLabel("Kettlebells: how many 24kg").fill("2");
  await kit.getByLabel("Kettlebells: how many 24kg").blur();
  await expect(kit.getByLabel("Kettlebells: how many 24kg")).toHaveValue("2");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "Double KB front squat")).toContainText("24kg each");
});

test.describe("on the PC", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

  test("removing a gym someone is training at sends them home, and their workout there carries on and is kept", async ({ page }) => {
    await onBlock1(page);
    await page.goto("./#/equipment");
    await addGym(page, "Hotel", "Nothing");
    await page.getByRole("button", { name: "+ Add a bar" }).click();
    await page.getByRole("button", { name: "+ Add a plate set" }).click();
    await page.getByLabel("Plates: new plate size").fill("10");
    await page.getByLabel("Plates: new plate size").press("Enter");
    await expect(page.getByLabel("Plates: how many 10kg")).toHaveValue("2");

    // Alex trains at the hotel and starts a workout there; Sam stays home
    await page.getByRole("button", { name: "Sam. Change person" }).click();
    await page.getByRole("button", { name: "Add person" }).click();
    await addOnBlock1(page, "Alex");
    await page.getByLabel("Training at").selectOption({ label: "Hotel" });
    await page.getByRole("radio", { name: /Green/ }).check();
    // 30kg can't be made from a 20kg bar and a pair of 10s: 20 or 40, and a tie goes down
    await expect(target(page, "Back squat")).toContainText("20kg");
    await page.getByRole("button", { name: "Start workout" }).click();
    await page.getByRole("region", { name: "Back squat" }).getByRole("button", { name: "Set 1 done" }).click();
    await expect(page.getByText("1 of 27 sets done")).toBeVisible();

    await page.getByRole("button", { name: "Alex. Change person" }).click();
    await page.getByRole("button", { name: "Sam", exact: true }).click();
    await page.getByRole("link", { name: "Today" }).click();
    await expect(page.getByLabel("Training at")).toHaveValue("home");
    await page.goto("./#/equipment/hotel");
    await expect(page.getByText("Alex also trains at Hotel.")).toBeVisible();
    await page.getByRole("button", { name: "Remove this gym" }).click();
    await expect(page.getByRole("dialog")).toContainText("Alex trains there, and will go back to Home gym. Workouts already done aren't affected.");
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("link", { name: "Hotel" })).toHaveCount(0);
    // Home can't be removed
    await expect(page.getByRole("button", { name: "Remove this gym" })).toHaveCount(0);

    await page.getByRole("button", { name: "Sam. Change person" }).click();
    await page.getByRole("button", { name: "Alex", exact: true }).click();
    await page.getByRole("link", { name: "Today" }).click();
    await expect(page.getByText("Session A is under way")).toBeVisible();
    await page.getByRole("link", { name: "Carry on" }).click();
    await expect(page.getByRole("region", { name: "Back squat" }).getByLabel("Set 2 weight")).toHaveValue("20");
    await page.getByRole("button", { name: "End early" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "Out of time" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "End workout" }).click();
    await page.getByRole("link", { name: "Progress" }).click();
    await expect(page.locator(".history-row")).toContainText("Ended early");
  });
});

async function addWeightedKit(page: Page, name: string, weights: string[]) {
  const kit = page.getByRole("region", { name: "Weighted kit" });
  await kit.getByLabel("New weighted kit name").fill(name);
  await kit.getByRole("button", { name: "+ Add weighted kit" }).click();
  for (const kg of weights) {
    await kit.getByLabel(`${name.trim()}: new weight`).fill(kg);
    await kit.getByLabel(`${name.trim()}: new weight`).press("Enter");
  }
  return kit;
}

async function addOwnExercise(page: Page, name: string, doneWith: string) {
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await form.getByLabel("Exercise name").fill(name);
  await form.getByLabel("Movement").selectOption({ label: "Hinge" });
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByLabel("Done with").selectOption({ label: doneWith });
  await form.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.locator(".kit-row", { hasText: name })).toBeVisible();
}

test("removing weighted kit asks only when no other gym has it, naming every exercise done with it", async ({ page }) => {
  await onBlock1(page);
  await page.goto("./#/equipment");
  const kit = await addWeightedKit(page, "Kettlebells", ["12", "16"]);
  await addWeightedKit(page, "Sandbags", ["10"]);
  await addOwnExercise(page, "KB swing", "Kettlebells");
  await addOwnExercise(page, "KB clean", "Kettlebells");
  await page.goto("./#/equipment");

  // Kit nothing is done with goes without a question
  await expect(kit.getByLabel("Sandbags: name")).toBeVisible();
  await kit.getByRole("button", { name: "Remove Sandbags", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(kit.getByLabel("Sandbags: name")).toHaveCount(0);

  // Home still has kettlebells, so taking them out of the hotel doesn't ask
  await addGym(page, "Hotel", "A copy of Home gym");
  await expect(kit.locator(".plate-kg")).toHaveText(["12kg", "16kg"]);
  await kit.getByRole("button", { name: "Remove Kettlebells", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(kit.getByLabel("Kettlebells: name")).toHaveCount(0);

  // Home is the last gym with them: it asks, naming both exercises; Escape keeps them
  await page.getByRole("link", { name: "Home gym (home)" }).click();
  await kit.getByRole("button", { name: "Remove Kettlebells", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Remove Kettlebells?" });
  await expect(ask).toContainText("KB swing and KB clean are done with Kettlebells.");
  await expect(ask).toContainText("Adding Kettlebells back here, with the same name, puts them right again.");
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await page.reload();
  await expect(kit.locator(".plate-kg")).toHaveText(["12kg", "16kg"]);
});

test("after Remove anyway, adding the weighted kit back puts the exercise and Today's target right", async ({ page }) => {
  await onBlock1(page);
  await page.goto("./#/equipment");
  const kit = await addWeightedKit(page, "Kettlebells", ["12", "16", "24"]);
  await addOwnExercise(page, "KB swing", "Kettlebells");
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("link", { name: /Session A/ }).first().click();
  await page.getByLabel("Search exercises").fill("KB swing");
  await page.getByRole("listbox", { name: "All exercises" }).getByRole("option", { name: "KB swing", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByLabel("KB swing weight").fill("14");
  await page.getByLabel("KB swing weight").blur();
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "KB swing")).toContainText("12kg");

  await page.goto("./#/equipment");
  await kit.getByRole("button", { name: "Remove Kettlebells", exact: true }).click();
  await page.getByRole("dialog", { name: "Remove Kettlebells?" }).getByRole("button", { name: "Remove anyway" }).click();
  await expect(kit.getByLabel("Kettlebells: name")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("has KB swing, which needs kit that's been removed");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "KB swing")).toContainText("14kg");

  // Added back, even typed in small letters, the exercise is done with it again and rounds
  await page.goto("./#/equipment");
  await addWeightedKit(page, "kettlebells", ["12", "16", "24"]);
  await page.goto("./#/exercises");
  await expect(page.locator(".kit-row", { hasText: "KB swing" })).toContainText("Hinge · kettlebells");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "KB swing")).toContainText("12kg");
});

test("kit added while another waits under Match your kit gets its own guess, and Save keeps every match", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/equipment");
  const match = page.getByRole("region", { name: "Match your kit" });
  const other = page.getByRole("region", { name: "Other kit" });
  await expect(match.getByLabel("Bench is")).toHaveValue("abx-bench");
  // Added while the bench still waits
  await page.getByLabel("New kit name").fill("Cable machine");
  await other.getByRole("button", { name: "Add" }).click();
  await expect(match.getByLabel("Cable machine is")).toHaveValue("cable-pulleys");
  await match.getByLabel("Bench is").selectOption({ label: "Nothing on the list" });
  await page.getByLabel("New kit name").fill("Cable tower");
  await other.getByRole("button", { name: "Add" }).click();
  await expect(match.getByLabel("Cable tower is")).toHaveValue("cable-pulleys");
  await match.getByRole("button", { name: "Save these 3 matches" }).click();
  await expect(match).toHaveCount(0);
  await expect(other.getByLabel("Bench: counts as")).not.toHaveValue("abx-bench");
  await expect(other.getByLabel("Cable machine: counts as")).toHaveValue("cable-pulleys");
  await expect(other.getByLabel("Cable tower: counts as")).toHaveValue("cable-pulleys");
});
