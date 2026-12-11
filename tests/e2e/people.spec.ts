import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
// @ts-expect-error: the PC program is plain JavaScript
import { createSyncServer } from "../../server/jfdi-sync.mjs";

// People, from the test plan's chunk 12: names (same, odd and long), removing someone mid-workout,
// putting people in order on a touch screen, and a person's name, colour, picture and place in the order
// reaching another device. Removing people is a home PC job, so those tests use a PC's screen and mouse.

const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };

async function addPerson(page: Page, name: string, colour?: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  if (colour) await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name.trim());
}

async function samDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
}

async function choose(page: Page, name: string) {
  await page.goto("./#/who");
  await page.locator(".people button", { hasText: name }).first().click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

const people = (page: Page) => page.locator(".people .person-name");
/** Just the people, whether or not the Add person tile is showing (a device just connected may show the form instead) */
const named = (page: Page) => people(page).filter({ hasNotText: "Add person" });

test("names: spaces trimmed, blanks refused, 40 letters at most, odd names shown as typed", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Name").fill("   ");
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await page.getByLabel("Name").fill("");
  await page.getByLabel("Name").pressSequentially("A".repeat(45));
  await expect(page.getByLabel("Name")).toHaveValue("A".repeat(40));

  await addPerson(page, "  Zoë  ", "Teal");
  await expect(page.locator(".you-bar")).toContainText("Zoë");
  for (const name of ["O'Neil", "<b>Bold</b>", "محمد", "Alexandra Bartholomew-Fitzwilliam the Th"]) await addPerson(page, name);
  await page.goto("./#/who");
  await expect(people(page)).toContainText(["<b>Bold</b>", "Alexandra Bartholomew-Fitzwilliam the Th", "O'Neil", "Zoë", "محمد", "Add person"]);
  await expect(page.locator(".people b")).toHaveCount(0);

  // Renaming to nothing but spaces isn't offered
  await page.goto("./#/settings");
  const rename = page.locator("form", { has: page.getByRole("heading", { name: "Name" }) });
  await rename.getByRole("textbox").fill("   ");
  await expect(rename.getByRole("button", { name: "Rename" })).toBeDisabled();

  for (const route of ["#/who", "#/today", "#/settings", "#/progress"]) {
    await page.goto(`./${route}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, route).toBeLessThanOrEqual(0);
  }
});

test("on a touch screen, a person held and dragged moves; a tap still chooses them", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "touch screens only");
  await page.goto("./");
  for (const [name, colour] of [["Alex", "Blue"], ["Jamie", "Green"], ["Robin", "Purple"]] as const) await addPerson(page, name, colour);
  await page.goto("./#/who");
  await expect(people(page)).toHaveText(["Alex", "Jamie", "Robin", "Add person"]);

  const middle = async (name: string) => {
    const box = (await page.locator(".people button", { hasText: name }).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const from = await middle("Robin");
  const to = await middle("Alex");
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await page.waitForTimeout(700); // held
  for (let i = 1; i <= 8; i++) {
    const at = { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 };
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at] });
    await page.waitForTimeout(30);
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(people(page)).toHaveText(["Robin", "Alex", "Jamie", "Add person"]);
  await expect(page.locator(".who")).toBeVisible();

  await page.reload();
  await expect(people(page)).toHaveText(["Robin", "Alex", "Jamie", "Add person"]);
  await page.locator(".people button", { hasText: "Jamie" }).tap();
  await expect(page.locator(".you-bar")).toContainText("Jamie");
});

test("a person's name, colour, picture and place in the order reach another device", async ({ browser }) => {
  const dir = mkdtempSync(join(tmpdir(), "jfdi-e2e-people-"));
  const server = createSyncServer({ dir, token: "ABCD-2345" });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const connect = async (page: Page) => {
    await page.goto("./#/settings");
    const card = page.getByRole("region", { name: "Sync with the home PC" });
    await card.getByLabel("PC address").fill(address);
    await card.getByLabel("Pairing code").fill("ABCD-2345");
    await card.getByRole("button", { name: "Connect" }).click();
    await expect(card.getByRole("button", { name: "Sync now" })).toBeVisible();
  };

  const tablet = await (await browser.newContext()).newPage();
  await tablet.goto("./");
  for (const [name, colour] of [["Alex", "Blue"], ["Jamie", "Green"], ["Robin", "Purple"]] as const) await addPerson(tablet, name, colour);
  await connect(tablet);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto("./");
  await connect(phone);
  await phone.goto("./#/who");
  await expect(named(phone)).toHaveText(["Alex", "Jamie", "Robin"]);

  // On the phone, Alex becomes Al, in teal, with a picture
  await choose(phone, "Alex");
  await phone.goto("./#/settings");
  await phone.getByRole("textbox", { name: "Name" }).fill("Al");
  await phone.getByRole("button", { name: "Rename" }).click();
  await phone.getByRole("region", { name: "Colour" }).getByRole("radio", { name: /^Teal/ }).check();
  await phone.getByTestId("Choose a picture").setInputFiles("tests/fixtures/photo.jpg");
  await phone.getByRole("button", { name: "Use this picture" }).click();
  await expect(phone.locator(".you-bar img.person-photo")).toBeVisible();

  // The tablet sees all three, and puts Robin first with the keyboard
  await tablet.goto("./#/who");
  await expect(named(tablet)).toHaveText(["Al", "Jamie", "Robin"]);
  await expect(tablet.locator(".people img.person-photo")).toHaveCount(1);
  await tablet.locator(".people button", { hasText: "Robin" }).focus();
  await tablet.keyboard.press("Shift+ArrowLeft");
  await tablet.keyboard.press("Shift+ArrowLeft");
  await expect(named(tablet)).toHaveText(["Robin", "Al", "Jamie"]);
  await choose(tablet, "Al");
  await tablet.goto("./#/settings");
  await expect(tablet.getByRole("region", { name: "Colour" }).getByRole("radio", { name: /^Teal/ })).toBeChecked();

  await phone.goto("./#/who");
  await expect(named(phone)).toHaveText(["Robin", "Al", "Jamie"]);
  // Someone new goes at the end, on both
  await addPerson(phone, "Bo", "Red");
  await tablet.goto("./#/who");
  await expect(named(tablet)).toHaveText(["Robin", "Al", "Jamie", "Bo"]);

  server.close();
  server.closeAllConnections();
});

test.describe("on the home PC", () => {
  test.use(PC);

  test("two people with the same name stay apart, and removing one removes only theirs", async ({ page }) => {
    await samDemo(page);
    await addPerson(page, "Sam (demo)", "Orange");
    await page.goto("./#/who");
    await expect(people(page)).toHaveText(["Sam (demo)", "Sam (demo)", "Add person"]);

    // The new Sam starts with nothing; the demo Sam keeps 138 workouts
    await page.goto("./#/dashboard");
    await page.getByLabel("When").selectOption({ label: "All time" });
    const workouts = page.locator(".dash-tile", { has: page.getByRole("heading", { name: "Workouts" }) }).locator(".dash-big");
    await expect(workouts).toHaveText("0");

    // The second in the list is the new one (orange); removing it leaves the demo Sam and all their history
    await page.goto("./#/settings");
    const list = page.getByRole("region", { name: "People" });
    await expect(list.getByRole("button", { name: "Remove Sam (demo)" })).toHaveCount(2);
    await list.getByRole("button", { name: "Remove Sam (demo)" }).nth(1).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove Sam (demo)" }).click();
    await expect(page.getByText("Who's training?")).toBeVisible();
    await expect(people(page)).toHaveText(["Sam (demo)", "Add person"]);
    await choose(page, "Sam (demo)");
    await page.goto("./#/settings");
    await expect(page.getByRole("region", { name: "Colour" }).getByRole("radio", { name: "Teal" })).toBeChecked();
    await page.goto("./#/dashboard");
    await page.getByLabel("When").selectOption({ label: "All time" });
    await expect(workouts).toHaveText("138");
  });

  test("removing the person who's mid-workout: back to Who's training, everyone else's things kept", async ({ page }) => {
    await samDemo(page);
    await addPerson(page, "Robin", "Purple");
    await page.goto("./#/today");
    await page.getByRole("button", { name: "Log a walk" }).click();
    await page.getByLabel("Walk minutes").fill("45");
    await page.getByRole("button", { name: "Log walk" }).click();
    await expect(page.getByText("Walk, 45 minutes")).toBeVisible();

    // Sam starts a workout, then hands over to Robin: the workout stays Sam's
    await choose(page, "Sam (demo)");
    await page.goto("./#/today");
    await page.locator("input[name=readiness]").first().check();
    await page.getByRole("button", { name: "Start workout" }).click();
    await expect(page.getByText(/0 of \d+ sets done/)).toBeVisible();
    await choose(page, "Robin");
    await page.goto("./#/today");
    await expect(page.getByText("No programme yet")).toBeVisible();
    await choose(page, "Sam (demo)");
    await page.goto("./#/today");
    await expect(page.getByText("Session A is under way")).toBeVisible();

    await page.goto("./#/settings");
    await page.getByRole("button", { name: "Remove Sam (demo)" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove Sam (demo)" }).click();
    await expect(page.getByText("Who's training?")).toBeVisible();
    await expect(people(page)).toHaveText(["Robin", "Add person"]);
    await choose(page, "Robin");
    await page.goto("./#/today");
    await expect(page.getByText("Walk, 45 minutes")).toBeVisible();
  });
});
