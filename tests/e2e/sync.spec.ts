import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
// @ts-expect-error: the PC program is plain JavaScript
import { createSyncServer } from "../../server/jfdi-sync.mjs";

/** To a screen: a fresh page loads the app there; an open one just changes screen */
async function go(page: Page, hash: string) {
  if (page.url() === "about:blank") await page.goto(`./${hash}`);
  else await page.evaluate((h) => { location.hash = h; }, hash);
}

test("two devices in step through the home PC: first connection, then changes both ways", async ({ browser }) => {
  const server = createSyncServer({ dir: mkdtempSync(join(tmpdir(), "jfdi-e2e-sync-")), token: "ABCD-2345" });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const tablet = await (await browser.newContext()).newPage();
  const pc = await (await browser.newContext()).newPage();

  const connectTo = async (page: Page) => {
    await go(page, "#/settings");
    const card = page.getByRole("region", { name: "Sync with the home PC" });
    await card.getByLabel("PC address").fill(address);
    await card.getByLabel("Pairing code").fill("abcd-2345");
    await card.getByRole("button", { name: "Connect" }).click();
    await expect(card.getByRole("button", { name: "Sync now" })).toBeVisible();
    return card;
  };

  // The tablet has a person; it's the first to connect, so it fills the PC
  await tablet.goto("./");
  await tablet.getByLabel("Name").fill("Andrew");
  await tablet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tablet.getByRole("heading", { name: "No programme yet" })).toBeVisible();
  await connectTo(tablet);
  await expect(tablet.locator(".sync-line").first()).toContainText("Synced just now");

  // The PC's browser, empty, takes the PC's copy without asking
  await connectTo(pc);
  await pc.goto("./");
  await expect(pc.getByRole("button", { name: "Andrew" })).toBeVisible();
  await pc.getByRole("button", { name: "Andrew" }).click();
  await expect(pc.getByRole("heading", { name: "No programme yet" })).toBeVisible();

  // A weigh-in on the PC reaches the tablet on its next sync
  await go(pc, "#/progress");
  const bw = pc.locator(".card", { has: pc.getByRole("heading", { name: "Bodyweight" }) });
  await bw.getByRole("textbox", { name: "Bodyweight" }).fill("80.4");
  await bw.getByRole("button", { name: "Save weigh-in" }).click();
  await go(pc, "#/settings");
  await pc.getByRole("button", { name: "Sync now" }).click();
  await expect(pc.locator(".sync-line").first()).toContainText("Synced just now");
  await expect(pc.locator(".sync-line").first()).not.toContainText("waiting");

  await go(tablet, "#/settings");
  await tablet.getByRole("button", { name: "Sync now" }).click();
  await expect(tablet.getByText(/^(Sent \d+ changes?, received \d+ changes?\.|Already up to date: nothing new on either side\.)$/)).toBeVisible();
  await go(tablet, "#/progress");
  await expect(tablet.locator(".card", { has: tablet.getByRole("heading", { name: "Bodyweight" }) })).toContainText("80.4");

  // Both show the green dot, and a change on one reaches the other without anyone pressing Sync now
  await expect(tablet.getByRole("link", { name: "Connected to the home PC" })).toBeVisible();
  await expect(pc.getByRole("link", { name: "Connected to the home PC" })).toBeVisible();
  await go(pc, "#/progress");
  await pc.locator(".card", { has: pc.getByRole("heading", { name: "Bodyweight" }) }).getByRole("textbox", { name: "Bodyweight" }).fill("80.9");
  await pc.locator(".card", { has: pc.getByRole("heading", { name: "Bodyweight" }) }).getByRole("button", { name: "Save weigh-in" }).click();
  await go(tablet, "#/progress");
  await expect(tablet.locator(".card", { has: tablet.getByRole("heading", { name: "Bodyweight" }) })).toContainText("80.9", { timeout: 8000 });

  // Can't reach the PC: the dot turns orange at once, the change waits, and the status says so
  server.close();
  server.closeAllConnections();
  await expect(tablet.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });
  await go(tablet, "#/settings");
  await tablet.getByRole("button", { name: "Sync now" }).click();
  await expect(tablet.locator(".sync-line").first()).toContainText("Can't reach the home PC");
});
