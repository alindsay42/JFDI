import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
// @ts-expect-error: the PC program is plain JavaScript
import { createSyncServer } from "../../server/jfdi-sync.mjs";

// From the test thread for 0.38.0 (sync keeps both walks, a wrong clock no longer wins): a tablet whose clock
// is fast, with the PC on and with it off, and notes and a check-in for one day changed on two devices.
// Each test has its own throwaway sync program, and each device is its own browser.

const CODE = "ABCD-2345";
const TWO_HOURS = 2 * 3600 * 1000;

/** A throwaway sync program in its own folder. start() again after stop() is the PC coming back on. */
async function homePc() {
  const dir = mkdtempSync(join(tmpdir(), "jfdi-e2e-sync-clock-"));
  let server = createSyncServer({ dir, token: CODE });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  return {
    address: `127.0.0.1:${port}`,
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

/** A device in its own browser; clockAhead moves its clock forward (or back, if negative) */
async function newDevice(browser: Browser, clockAhead = 0, options: BrowserContextOptions = {}) {
  const context = await browser.newContext(options);
  if (clockAhead)
    await context.addInitScript((ahead) => {
      const RealDate = Date;
      const now = () => RealDate.now() + ahead;
      class ShiftedDate extends RealDate {
        constructor(...args: [] | [string | number | Date]) {
          if (args.length === 0) super(now());
          else super(...args);
        }
        static now() {
          return now();
        }
      }
      globalThis.Date = ShiftedDate as DateConstructor;
    }, clockAhead);
  return context.newPage();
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

async function connect(page: Page, address: string) {
  await go(page, "#/settings");
  const card = page.getByRole("region", { name: "Sync with the home PC" });
  await card.getByLabel("PC address").fill(address);
  await card.getByLabel("Pairing code").fill(CODE);
  await card.getByRole("button", { name: "Connect" }).click();
  await expect(card.getByRole("button", { name: "Sync now" })).toBeVisible();
}

async function syncNow(page: Page) {
  await go(page, "#/settings");
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText(/^(Sent \d+ changes?, received \d+ changes?\.|Already up to date: nothing new on either side\.)$/)).toBeVisible();
  await expect(page.locator(".sync-line").first()).toContainText("Synced just now");
}

async function rename(page: Page, name: string) {
  await go(page, "#/settings");
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

/** Who's training on this device, once it has the PC's latest: the same name after another Sync now */
async function settledName(page: Page, name: string) {
  await syncNow(page);
  await go(page, "#/today");
  await expect(page.locator(".you-bar")).toContainText(name);
}

/** A second device, empty, takes the first's person from the PC */
async function joinAs(page: Page, address: string, name: string) {
  await connect(page, address);
  await go(page, "#/today");
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

test("a tablet whose clock is 2 hours fast doesn't win: a later rename on the PC shows on both", async ({ browser }) => {
  const pc = await homePc();
  const pcBrowser = await newDevice(browser);
  const tablet = await newDevice(browser, TWO_HOURS);
  await addPerson(pcBrowser, "Alex");
  await connect(pcBrowser, pc.address);
  await joinAs(tablet, pc.address, "Alex");

  await rename(tablet, "Alex T");
  await syncNow(tablet);
  await syncNow(pcBrowser);
  await expect(pcBrowser.locator(".you-bar")).toContainText("Alex T");

  // Later, in real time, the PC's browser renames: it counts, though the tablet's clock says its rename is newer
  await rename(pcBrowser, "Alex P");
  await syncNow(pcBrowser);
  await syncNow(tablet);
  await settledName(pcBrowser, "Alex P");
  await settledName(tablet, "Alex P");
  pc.stop();
});

test("PC off, a tablet 2 hours fast: the rename made later in real time wins, and both devices agree", async ({ browser }) => {
  const pc = await homePc();
  const pcBrowser = await newDevice(browser);
  const tablet = await newDevice(browser, TWO_HOURS);
  await addPerson(pcBrowser, "Alex");
  await connect(pcBrowser, pc.address);
  await joinAs(tablet, pc.address, "Alex");

  pc.stop();
  await rename(tablet, "Alex T");
  await tablet.waitForTimeout(1500);
  await rename(pcBrowser, "Alex P");
  await pc.start();
  await syncNow(pcBrowser);
  await syncNow(tablet);

  // The tablet's change lost, so it takes the PC's copy rather than showing its own while saying Synced
  await settledName(tablet, "Alex P");
  await settledName(pcBrowser, "Alex P");
  pc.stop();
});

test("PC off: one day's notes and check-in from two devices are kept together, with both walks", async ({ browser }) => {
  test.setTimeout(60_000);
  const pc = await homePc();
  // Restoring a backup is on the home PC, so both devices here are PC-sized browsers
  const onPc = { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false };
  const first = await newDevice(browser, 0, onPc);
  const second = await newDevice(browser, 0, onPc);
  await addPerson(first, "Alex");
  await connect(first, pc.address);
  await joinAs(second, pc.address, "Alex");

  // Each device gets the same day from its own backup: one with an Amber check-in and a note, the other a different note
  await go(first, "#/settings");
  const download = first.waitForEvent("download");
  await first.getByRole("button", { name: "Save a backup" }).click();
  const saved = await (await download).path();
  const backup = JSON.parse(readFileSync(saved, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "jfdi-e2e-sync-days-"));
  const withDay = (day: object, file: string) => {
    const copy = JSON.parse(JSON.stringify(backup));
    const log = copy.logs.find((l: { profile: string }) => l.profile === copy.profiles[0].id);
    log.days = [{ date: "2026-12-10", ...day }];
    writeFileSync(join(dir, file), JSON.stringify(copy));
    return join(dir, file);
  };
  const a = withDay({ readiness: "amber", notes: "Knee sore on the stairs", activities: [{ exercise: "walk", minutes: 20 }] }, "a.json");
  const b = withDay({ notes: "Slept badly", activities: [{ exercise: "walk", minutes: 35 }] }, "b.json");

  pc.stop();
  for (const [page, file] of [[first, a], [second, b]] as const) {
    await go(page, "#/settings");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose a backup to restore" }).click();
    await (await chooser).setFiles(file);
    await page.getByRole("button", { name: "Add what's missing" }).click();
    await expect(page.getByText(/^Added .* from the backup/)).toBeVisible();
  }
  await pc.start();
  await syncNow(second);
  await syncNow(first);
  await syncNow(second);

  for (const page of [first, second]) {
    await go(page, "#/progress");
    await page.locator('[aria-label^="Thursday, 10 December 2026"]').click();
    const log = page.locator(".card", { hasText: "Thursday, 10 December 2026" }).filter({ has: page.getByRole("button", { name: "Close" }) });
    await expect(log).toContainText("Amber day");
    await expect(log).toContainText("Knee sore on the stairs");
    await expect(log).toContainText("Slept badly");
    await expect(log.getByText(/^Walk, \d+ minutes/)).toHaveCount(2);
    await expect(log).toContainText("Walk, 20 minutes");
    await expect(log).toContainText("Walk, 35 minutes");
  }
  pc.stop();
});
