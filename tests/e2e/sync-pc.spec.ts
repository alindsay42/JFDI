import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
// @ts-expect-error: the PC program is plain JavaScript
import { createSyncServer } from "../../server/jfdi-sync.mjs";

// Sync with the home PC, from the test plan's chunk 2: first connection choices, mistakes when connecting,
// a workout in progress, the PC switched off, two devices changing the same thing, and removing someone.
// Each test has its own throwaway sync program, and each device is its own browser.

const CODE = "ABCD-2345";

/** A throwaway sync program in its own folder. start() again after stop() is the PC coming back on. */
async function homePc() {
  const dir = mkdtempSync(join(tmpdir(), "jfdi-e2e-sync-pc-"));
  let server = createSyncServer({ dir, token: CODE });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  return {
    address: `127.0.0.1:${port}`,
    port,
    stop() {
      server.close();
      server.closeAllConnections();
    },
    async start() {
      server = createSyncServer({ dir, token: CODE });
      await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
    },
  };
}

async function newDevice(browser: Browser) {
  return (await browser.newContext()).newPage();
}

/** To a screen: a fresh page loads the app there; an open one just changes screen */
async function go(page: Page, hash: string) {
  if (page.url() === "about:blank") await page.goto(`./${hash}`);
  else await page.evaluate((h) => { location.hash = h; }, hash);
}

async function addPerson(page: Page, name: string) {
  await page.goto("./");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

function syncCard(page: Page) {
  return page.getByRole("region", { name: "Sync with the home PC" });
}

async function typeIn(page: Page, address: string, code = CODE) {
  await go(page, "#/settings");
  const card = syncCard(page);
  await card.getByLabel("PC address").fill(address);
  await card.getByLabel("Pairing code").fill(code);
  await card.getByRole("button", { name: "Connect" }).click();
  return card;
}

async function connected(page: Page) {
  await expect(syncCard(page).getByRole("button", { name: "Sync now" })).toBeVisible();
  await expect(page.locator(".sync-line").first()).toContainText("Synced just now");
}

async function rename(page: Page, name: string) {
  await go(page, "#/settings");
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

/** Picks someone on Who's training and waits until they're the one training */
async function choose(page: Page, name: RegExp) {
  await page.getByRole("button", { name }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

async function whoIsTraining(page: Page) {
  await go(page, "#/who");
  await expect(page.getByRole("list", { name: "People" })).toBeVisible();
}

test("connecting: a wrong code or address is explained; no port and a lower-case code still connect", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await addPerson(tablet, "Alex");

  let card = await typeIn(tablet, pc.address, "WXYZ-2345");
  await expect(card).toContainText("The pairing code doesn't match this PC's");
  await expect(card.getByRole("button", { name: "Connect" })).toBeVisible();

  card = await typeIn(tablet, `127.0.0.1:${pc.port === 1 ? 2 : 1}`);
  await expect(card).toContainText("Can't reach the home PC");
  await expect(card.getByRole("button", { name: "Connect" })).toBeVisible();

  // http:// in front and the code in lower case are both fine
  card = await typeIn(tablet, `http://${pc.address}`, CODE.toLowerCase());
  await connected(tablet);
  await expect(card).toContainText(`syncs with the home PC at`);
  pc.stop();
});

test("both have data: Use the PC's data saves a backup of this device first; Combine both keeps both, this device's copy winning", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await addPerson(tablet, "Alex");
  await typeIn(tablet, pc.address);
  await connected(tablet);

  // A phone with someone of its own takes the PC's data: a backup of the phone downloads first
  const phone = await newDevice(browser);
  await addPerson(phone, "Robin");
  let card = await typeIn(phone, pc.address);
  await expect(card).toContainText("The PC already has J.F.D.I. data");
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByRole("button", { name: "Connect" })).toBeVisible();
  card = await typeIn(phone, pc.address);
  const download = phone.waitForEvent("download");
  await card.getByRole("button", { name: "Use the PC's data" }).click();
  const saved = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  expect(saved.profiles.map((p: { name: string }) => p.name)).toEqual(["Robin"]);
  await connected(phone);
  await whoIsTraining(phone);
  await expect(phone.getByRole("button", { name: /Alex/ })).toBeVisible();
  await expect(phone.getByRole("button", { name: /Robin/ })).toHaveCount(0);

  // The tablet stops syncing (everything stays), Alex is renamed on the phone, then on the tablet:
  // the tablet comes back with Combine both, so its copy wins everywhere, and its own new person goes across
  await go(tablet, "#/settings");
  await syncCard(tablet).getByRole("button", { name: "Stop syncing" }).click();
  await tablet.getByRole("dialog").getByRole("button", { name: "Stop syncing" }).click();
  await expect(syncCard(tablet).getByRole("button", { name: "Connect" })).toBeVisible();
  await whoIsTraining(tablet);
  await expect(tablet.getByRole("button", { name: /Alex/ })).toBeVisible();

  await whoIsTraining(phone);
  await choose(phone, /Alex/);
  await rename(phone, "Alex on the phone");
  // A change goes to the PC a moment after it's made; let it get there before the tablet's
  await phone.waitForTimeout(2500);
  await rename(tablet, "Alex on the tablet");
  await whoIsTraining(tablet);
  await tablet.getByRole("button", { name: "Add person" }).click();
  await tablet.getByLabel("Name").fill("Jamie");
  await tablet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tablet.locator(".you-bar")).toContainText("Jamie");

  card = await typeIn(tablet, pc.address);
  await card.getByRole("button", { name: "Combine both" }).click();
  await connected(tablet);
  await whoIsTraining(phone);
  await expect(phone.getByRole("button", { name: /Alex on the tablet/ })).toBeVisible({ timeout: 8000 });
  await expect(phone.getByRole("button", { name: /Jamie/ })).toBeVisible();
  await expect(phone.getByRole("button", { name: /Alex on the phone/ })).toHaveCount(0);
  pc.stop();
});

test("a workout in progress stays on its device; once finished it reaches the PC", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await tablet.goto("./");
  await tablet.getByRole("link", { name: "Restore a backup instead" }).click();
  await tablet.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await tablet.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(tablet.getByRole("status")).toContainText("Restored");
  await typeIn(tablet, pc.address);
  await connected(tablet);
  const desk = await newDevice(browser);
  await typeIn(desk, pc.address);
  await connected(desk);

  await whoIsTraining(tablet);
  await choose(tablet, /Sam/);
  await go(tablet, "#/");
  const anyway = tablet.getByRole("button", { name: "Train today anyway" });
  if (await anyway.isVisible()) await anyway.click();
  await tablet.getByRole("radio", { name: /Green/ }).check();
  await tablet.getByRole("button", { name: "Start workout" }).click();
  await tablet.getByRole("button", { name: "Use last time", exact: true }).first().click();
  await tablet.getByRole("button", { name: "Set 1 done" }).first().click();
  await expect(tablet.getByText(/1 of \d+ sets done/)).toBeVisible();

  // The other device knows nothing of it while it's going
  await whoIsTraining(desk);
  await choose(desk, /Sam/);
  await go(desk, "#/");
  // Today's plan shown, not still loading, before noting what the screen says
  const plan = desk.locator("main h2:not(#walks-heading):not(#updated-heading)").first();
  await expect(plan).toBeVisible();
  await expect(desk.getByText(/is under way/)).toHaveCount(0);
  const before = await desk.locator("body").innerText();

  await tablet.getByRole("button", { name: "Finish workout" }).click();
  await tablet.getByRole("dialog").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(tablet.getByRole("button", { name: "Finish workout" })).toHaveCount(0);

  // Finished, it reaches the other device, whose Today moves on
  await expect(async () => {
    await desk.reload();
    await expect(plan).toBeVisible();
    expect(await desk.locator("body").innerText()).not.toBe(before);
  }).toPass({ timeout: 15000 });
  pc.stop();
});

test("PC off: changes wait and go across when the app is next opened; the later change to the same thing wins on both", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await addPerson(tablet, "Alex");
  await typeIn(tablet, pc.address);
  await connected(tablet);
  const desk = await newDevice(browser);
  await typeIn(desk, pc.address);
  await connected(desk);
  await whoIsTraining(desk);
  await choose(desk, /Alex/);

  pc.stop();
  await expect(tablet.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });
  await expect(desk.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });

  // Both rename Alex while the PC is off: the tablet first, the desk a moment later
  await rename(tablet, "Alex early");
  await expect(tablet.locator(".sync-line").first()).toContainText("1 change waiting");
  await tablet.waitForTimeout(1100);
  await rename(desk, "Alex late");

  // The PC comes back. The device with the later change reconnects first, the earlier one second.
  await pc.start();
  await desk.reload();
  await connected(desk);
  await tablet.reload();
  await connected(tablet);
  await expect(tablet.locator(".you-bar")).toContainText("Alex late", { timeout: 8000 });
  await expect(tablet.locator(".sync-line").first()).not.toContainText("waiting");
  await desk.reload();
  await expect(desk.locator(".you-bar")).toContainText("Alex late");
  pc.stop();
});

test("PC off when the app is opened: it reconnects by itself once the PC comes on", async ({ browser }) => {
  const pc = await homePc();
  const context = await browser.newContext();
  const first = await context.newPage();
  await addPerson(first, "Alex");
  await typeIn(first, pc.address);
  await connected(first);
  await first.close();

  // The tablet is opened before the PC is switched on
  pc.stop();
  const tablet = await context.newPage();
  await tablet.goto("./");
  await expect(tablet.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });
  await rename(tablet, "Alex waiting");
  await expect(tablet.locator(".sync-line").first()).toContainText("1 change waiting");

  // The PC comes on: no reload, no Sync now
  await tablet.waitForTimeout(12_000);
  await pc.start();
  await expect(tablet.getByRole("link", { name: "Connected to the home PC" })).toBeVisible({ timeout: 20_000 });
  await expect(tablet.locator(".sync-line").first()).not.toContainText("waiting", { timeout: 5000 });
  pc.stop();
});

test("PC off: a walk logged for the same person on the same day on two devices keeps both", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await addPerson(tablet, "Alex");
  await typeIn(tablet, pc.address);
  await connected(tablet);
  const desk = await newDevice(browser);
  await typeIn(desk, pc.address);
  await connected(desk);
  await whoIsTraining(desk);
  await choose(desk, /Alex/);

  pc.stop();
  await expect(tablet.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });
  await expect(desk.getByRole("link", { name: "Can't reach the home PC" })).toBeVisible({ timeout: 8000 });
  for (const [page, minutes] of [[desk, "30"], [tablet, "50"]] as const) {
    await go(page, "#/today");
    await page.getByRole("button", { name: "Log a walk" }).click();
    await page.getByLabel("Walk minutes").fill(minutes);
    await page.getByRole("button", { name: "Log walk" }).click();
    await expect(page.getByText(`Walk, ${minutes} minutes`)).toBeVisible();
  }

  await pc.start();
  for (const page of [desk, tablet]) {
    await go(page, "#/settings");
    await page.reload();
    await connected(page);
  }
  await desk.reload();
  for (const page of [tablet, desk]) {
    await go(page, "#/today");
    await expect(page.getByText("Walk, 30 minutes")).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Walk, 50 minutes")).toBeVisible();
  }
  pc.stop();
});

test("someone removed on the home PC goes from the other devices; Stop syncing keeps everything here", async ({ browser }) => {
  const pc = await homePc();
  const tablet = await newDevice(browser);
  await addPerson(tablet, "Alex");
  await whoIsTraining(tablet);
  await tablet.getByRole("button", { name: "Add person" }).click();
  await tablet.getByLabel("Name").fill("Robin");
  await tablet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tablet.locator(".you-bar")).toContainText("Robin");
  await typeIn(tablet, pc.address);
  await connected(tablet);

  const desk = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false })).newPage();
  await typeIn(desk, pc.address);
  await connected(desk);
  await go(desk, "#/settings");
  await desk.getByRole("button", { name: "Remove Robin" }).click();
  await desk.getByRole("dialog").getByRole("button", { name: "Remove Robin" }).click();
  await expect(desk.getByRole("button", { name: "Remove Robin" })).toHaveCount(0);

  await whoIsTraining(tablet);
  await expect(tablet.getByRole("button", { name: /Robin/ })).toHaveCount(0, { timeout: 8000 });
  await expect(tablet.getByRole("button", { name: /Alex/ })).toBeVisible();

  await go(tablet, "#/settings");
  await syncCard(tablet).getByRole("button", { name: "Stop syncing" }).click();
  await expect(tablet.getByRole("dialog")).toContainText("Everything stays on this device, and on the PC.");
  await tablet.getByRole("dialog").getByRole("button", { name: "Stop syncing" }).click();
  await expect(syncCard(tablet).getByRole("button", { name: "Connect" })).toBeVisible();
  await expect(tablet.locator(".sync-line")).toHaveCount(0);
  await whoIsTraining(tablet);
  await expect(tablet.getByRole("button", { name: /Alex/ })).toBeVisible();
  pc.stop();
});
