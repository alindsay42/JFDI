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
