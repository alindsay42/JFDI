import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Looks and wording (group 3): numbers that won't do say why beside the box, and the builder, the backup
// and your own exercises say what's wrong in plain words.

async function restore(page: Page, buffer: Buffer) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer });
}

async function samDemo(page: Page) {
  await restore(page, readFileSync("test-copy/demo.json"));
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

test("kit numbers that won't do say why, and nothing is saved", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/equipment");
  const plates = page.getByRole("region", { name: "Plates" });
  const count = plates.getByLabel(/how many 20kg/);
  await count.fill("0");
  await expect(plates.getByRole("alert")).toHaveText("A whole number from 1. To take this size away, use the ×.");
  await count.fill("2.5");
  await expect(plates.getByRole("alert")).toBeVisible();
  await count.fill("4");
  await expect(plates.getByRole("alert")).toHaveCount(0);

  const newSize = plates.getByLabel(/new plate size/);
  await newSize.fill("-2");
  await expect(plates.getByRole("alert")).toHaveText("A weight above 0, up to 1000kg");
  await newSize.fill("20");
  await expect(plates.getByRole("alert")).toHaveText("There's already the 20kg plates");
  await expect(plates.getByRole("button", { name: "Add a pair" })).toBeDisabled();

  const dumbbells = page.getByRole("region", { name: "Dumbbells" });
  const pair = dumbbells.getByLabel(/new pair/).first();
  const have = (await dumbbells.locator(".pair span").first().innerText()).replace("kg", "");
  await pair.fill(have);
  await expect(dumbbells.getByRole("alert")).toHaveText(`There's already a ${have}kg pair`);
  await pair.fill("abc");
  await expect(dumbbells.getByRole("alert")).toHaveText("A weight above 0, up to 1000kg");
  await pair.fill("");
  await expect(dumbbells.getByRole("alert")).toHaveCount(0);

  const bars = page.getByRole("region", { name: "Bars" });
  const barKg = bars.getByLabel(/: weight$/).first();
  const before = await barKg.inputValue();
  await barKg.fill("5000");
  await barKg.blur();
  await expect(bars.getByRole("alert")).toHaveText("A weight from 0 to 1000kg");
  await page.reload();
  await expect(page.getByRole("region", { name: "Bars" }).getByLabel(/: weight$/).first()).toHaveValue(before);
});

test("builder numbers say why, and a blank workout name is said plainly", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/programme");
  await page.getByLabel("Name").fill("Words");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  const all = page.getByRole("listbox", { name: "All exercises" });
  await page.getByLabel("Search exercises").fill("back squat");
  await all.getByRole("option", { name: "Back squat", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();

  await page.getByLabel("Back squat sets").fill("0");
  await expect(page.getByRole("alert").filter({ hasText: "A whole number, 1 to 20" })).toBeVisible();
  await page.getByLabel("Back squat sets").fill("3");
  await page.getByLabel("Back squat reps").fill("0");
  await expect(page.getByRole("alert").filter({ hasText: "A number from 1, or a range such as 8-12" })).toBeVisible();
  await page.getByLabel("Back squat reps").fill("8-12");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.getByLabel("Name").first().fill("");
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("A workout has no name. Open it and type a name in.");
  await expect(page.getByRole("alert")).not.toContainText("schema");
});

test("a backup from a newer version says to update first", async ({ page }) => {
  await restore(page, Buffer.from(JSON.stringify({ format: "jfdi-backup", formatVersion: 3, app: { version: "9.0.0" } })));
  await expect(page.getByRole("alert")).toContainText("This backup was made by a newer version of the app (9.0.0). Update the app on this device first");
});

test("an exercise of your own can't share a name, and says which it clashes with", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "+ New exercise" }).click();
  await page.getByLabel("Exercise name").fill("back SQUAT");
  await page.getByLabel("Movement").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.getByRole("alert")).toHaveText("The app already has Back squat. Use that one, or give yours a different name.");
  await page.getByLabel("Exercise name").fill("x".repeat(90));
  await expect(page.getByLabel("Exercise name")).toHaveValue("x".repeat(80));
  await expect(page.getByText("That's the longest a name can be: 80 letters.")).toBeVisible();
});

test("programmes, gyms and kit can't share a name, and a blank gym name goes back, saying so", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/programme");
  await page.getByLabel("Name").fill("demo: TWO-session strength");
  await expect(page.getByRole("alert")).toHaveText("There's already a programme called Demo: two-session strength. Choose a different name.");
  await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();

  await page.goto("./#/equipment");
  const gymName = page.getByLabel("Gym name");
  await gymName.fill("");
  await gymName.blur();
  await expect(page.getByRole("alert").filter({ hasText: "A gym needs a name, so it's still Home gym." })).toBeVisible();
  await expect(gymName).toHaveValue("Home gym");
  await page.getByRole("button", { name: "+ Add a gym" }).click();
  await page.getByLabel("New gym name").fill("home GYM");
  await expect(page.getByRole("alert").filter({ hasText: "There's already a gym called Home gym" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add gym" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Kit: a typed name that's taken is turned down; a second plate set gets a number
  const other = page.getByRole("region", { name: "Other kit" });
  const first = (await other.locator(".name-input").first().inputValue());
  await page.getByLabel("New kit name").fill(first.toUpperCase());
  await expect(other.getByRole("alert")).toHaveText(`There's already ${first} here`);
  await expect(other.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  const second = other.locator(".name-input").nth(1);
  await second.fill(first);
  await second.blur();
  await expect(other.getByRole("alert").filter({ hasText: `There's already ${first} here. Choose a different name; this isn't saved.` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Other kit" }).locator(".name-input").nth(1)).not.toHaveValue(first);

  const plates = page.getByRole("region", { name: "Plates" });
  await plates.getByRole("button", { name: "+ Add a plate set" }).click();
  await expect(plates.getByLabel("Plates 2: name")).toBeVisible();
});
