import "fake-indexeddb/auto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error: the PC program is plain JavaScript
import { applyChanges, createSyncServer, mergeDays, pairingCode } from "../../server/jfdi-sync.mjs";
import { parseBackup, restoreBackup } from "../../src/store/backup.ts";
import { JfdiDatabase } from "../../src/store/db.ts";
import { connect, disconnect, getConfig, hashOf, heardUpTo, hello, isSynced, scan, stableJson, syncOnce, tidyCode, urlOf, waitForChange } from "../../src/sync/sync.ts";

const dir = mkdtempSync(join(tmpdir(), "jfdi-sync-"));
const code = "ABCD-2345";
const server = createSyncServer({ dir, token: code });
let address = "";
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const demo = readFileSync("test-copy/demo.json", "utf8");
const fresh = () => new JfdiDatabase(`sync-${Math.random()}`);
const config = () => ({ address, code });
const counts = async (db: JfdiDatabase) => ({
  profiles: await db.profiles.count(), programmes: await db.programmes.count(), sessions: await db.sessions.count(),
  days: await db.days.count(), weighIns: await db.weighIns.count(),
});

describe("syncing with the home PC", () => {
  it("a device waiting to hear of a change hears at once, and an older sync program is told apart", async () => {
    const a = fresh(), b = fresh();
    await connect(a, config(), "combine", "wait");
    await connect(b, config(), "combine", "wait");
    const since = await heardUpTo(b);
    // Already behind: answered at once
    expect(await waitForChange(config(), "wait", since - 1)).toEqual({ seq: since });
    // Up to date: held until a has something to send
    const started = Date.now();
    const heard = waitForChange(config(), "wait", since);
    await new Promise((r) => setTimeout(r, 300));
    await a.weighIns.put({ profile: "x", date: "2026-12-08", kg: 80 } as never);
    await syncOnce(a, "wait");
    expect((await heard)!.seq).toBeGreaterThan(since);
    expect(Date.now() - started).toBeLessThan(5000);
    // A sync program without /api/wait
    const old: typeof fetch = async () => new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    expect(await waitForChange(config(), "wait", 0, old)).toBeNull();
    // Anything else is a failure
    const wrong = { address, code: "WXYZ-2345" };
    await expect(waitForChange(wrong, "wait", 0)).rejects.toThrow("The pairing code doesn't match this PC's");
  });

  it("the tablet uploads; the PC's browser takes its copy; changes then go both ways", async () => {
    const tablet = fresh(), pc = fresh();
    await restoreBackup(tablet, parseBackup(demo));
    await tablet.settings.put({ key: "currentProfile", value: "sam-demo" });
    expect(await hello(config(), "jfdi")).toEqual({ app: "jfdi-sync", version: "3", records: 0 });

    const up = await connect(tablet, config(), "combine", "jfdi");
    expect(up.sent).toBeGreaterThan(50);
    expect((await hello(config(), "jfdi")).records).toBe(up.sent);

    // The PC's browser had a person of its own from trying things out: "use the PC's copy" replaces it
    await pc.profiles.put({ ...(await tablet.profiles.toArray())[0]!, id: "someone-else", name: "Someone" });
    await pc.settings.put({ key: "currentProfile", value: "someone-else" });
    const down = await connect(pc, config(), "use-pc", "jfdi");
    expect(down.received).toBe(up.sent);
    expect(await counts(pc)).toEqual(await counts(tablet));
    expect(await pc.profiles.get("someone-else")).toBeUndefined();
    // Who's using the device isn't shared
    expect((await pc.settings.get("currentProfile"))?.value).toBe("someone-else");

    // A weigh-in on the tablet reaches the PC
    await tablet.weighIns.put({ profile: "sam-demo", date: "2026-12-07", kg: 80.4, fasted: true });
    expect(await syncOnce(tablet, "jfdi")).toMatchObject({ sent: 1 });
    expect(await syncOnce(pc, "jfdi")).toMatchObject({ received: 1 });
    expect(await pc.weighIns.get(["sam-demo", "2026-12-07"])).toMatchObject({ kg: 80.4 });
    // Nothing more to do on either side
    expect(await syncOnce(pc, "jfdi")).toEqual({ sent: 0, received: 0, turnedDown: 0 });
    expect(await syncOnce(tablet, "jfdi")).toEqual({ sent: 0, received: 0, turnedDown: 0 });

    // Deleted on the PC, gone from the tablet
    await pc.weighIns.delete(["sam-demo", "2026-12-07"]);
    await syncOnce(pc, "jfdi");
    await syncOnce(tablet, "jfdi");
    expect(await tablet.weighIns.get(["sam-demo", "2026-12-07"])).toBeUndefined();

    // A workout in progress stays on its device until it's finished
    const one = (await tablet.sessions.toArray())[0]!;
    await tablet.sessions.put({ ...one, id: "in-progress", status: "active" });
    expect(await syncOnce(tablet, "jfdi")).toMatchObject({ sent: 0 });
    await tablet.sessions.put({ ...one, id: "in-progress", status: "done" });
    expect(await syncOnce(tablet, "jfdi")).toMatchObject({ sent: 1 });
    await syncOnce(pc, "jfdi");
    expect(await pc.sessions.get(["sam-demo", "in-progress"])).toBeDefined();
  });

  it("the same record changed on both: the later change wins on both devices", async () => {
    const a = fresh(), b = fresh();
    await restoreBackup(a, parseBackup(demo));
    await connect(a, config(), "combine", "conflict");
    await connect(b, config(), "use-pc", "conflict");
    const p = (await a.profiles.get("sam-demo"))!;

    // Both offline: a renames, then b a second later
    const t0 = Date.now() + 1000;
    await a.profiles.put({ ...p, name: "Sam from A" });
    await scan(a, t0);
    await b.profiles.put({ ...p, name: "Sam from B" });
    await scan(b, t0 + 1000);
    expect(await syncOnce(b, "conflict", fetch, t0 + 1000)).toMatchObject({ sent: 1 });
    // A's older change is turned down, and A takes B's
    expect(await syncOnce(a, "conflict", fetch, t0 + 2000)).toMatchObject({ sent: 0, turnedDown: 1, received: 1 });
    expect((await a.profiles.get("sam-demo"))!.name).toBe("Sam from B");
    expect(await syncOnce(b, "conflict")).toMatchObject({ received: 0 });
    expect((await b.profiles.get("sam-demo"))!.name).toBe("Sam from B");
  });

  it("a walk logged for the same day on two devices while the PC is off: both are kept, whichever syncs first", async () => {
    for (const first of ["tablet", "desk"] as const) {
      const space = `walks-${first}`;
      const tablet = fresh(), desk = fresh();
      await connect(tablet, config(), "combine", space);
      await connect(desk, config(), "combine", space);
      const t = Date.now();
      await desk.days.put({ profile: "alex", date: "2026-12-10", readiness: "green", activities: [{ exercise: "walk", minutes: 30 }], notes: "Sunny" } as never);
      await scan(desk, t);
      await tablet.days.put({ profile: "alex", date: "2026-12-10", activities: [{ exercise: "walk", minutes: 50 }], notes: "Windy" } as never);
      await scan(tablet, t + 1000);
      const [a, b] = first === "tablet" ? [tablet, desk] : [desk, tablet];
      await syncOnce(a, space);
      await syncOnce(b, space);
      await syncOnce(a, space);
      for (const db of [tablet, desk]) {
        const day = (await db.days.get(["alex", "2026-12-10"])) as unknown as { readiness: string; activities: { minutes: number }[]; notes: string };
        expect(day.activities.map((x) => x.minutes).sort()).toEqual([30, 50]);
        expect(day.readiness).toBe("green");
        expect(day.notes).toBe("Windy\nSunny");
      }
      expect(await syncOnce(tablet, space)).toEqual({ sent: 0, received: 0, turnedDown: 0 });
      expect(await syncOnce(desk, space)).toEqual({ sent: 0, received: 0, turnedDown: 0 });
    }
  });

  it("a device with a fast clock doesn't win every clash, and a device turned down takes the PC's copy", async () => {
    const tablet = fresh(), desk = fresh();
    await restoreBackup(tablet, parseBackup(demo));
    await connect(tablet, config(), "combine", "clock");
    await connect(desk, config(), "use-pc", "clock");
    const p = (await tablet.profiles.get("sam-demo"))!;
    const fast = 2 * 60 * 60 * 1000;

    // The tablet's clock is 2 hours fast. It renames Sam; the desk hears of it, then renames Sam again.
    await tablet.profiles.put({ ...p, name: "Sam on the tablet" });
    await syncOnce(tablet, "clock", fetch, Date.now() + fast);
    await syncOnce(desk, "clock");
    expect((await desk.profiles.get("sam-demo"))!.name).toBe("Sam on the tablet");
    await desk.profiles.put({ ...p, name: "Sam on the desk" });
    expect(await syncOnce(desk, "clock")).toMatchObject({ sent: 1, turnedDown: 0 });
    await syncOnce(tablet, "clock", fetch, Date.now() + fast);
    expect((await tablet.profiles.get("sam-demo"))!.name).toBe("Sam on the desk");

    // Both offline: the tablet renames first, the desk a minute later. The desk's later change wins on both.
    const t = Date.now();
    await tablet.profiles.put({ ...p, name: "Early" });
    await scan(tablet, t + fast);
    await desk.profiles.put({ ...p, name: "Late" });
    await scan(desk, t + 60_000);
    await syncOnce(desk, "clock", fetch, t + 60_000);
    expect(await syncOnce(tablet, "clock", fetch, t + fast + 60_000)).toMatchObject({ turnedDown: 1, received: 1 });
    expect((await tablet.profiles.get("sam-demo"))!.name).toBe("Late");
    await syncOnce(desk, "clock");
    expect((await desk.profiles.get("sam-demo"))!.name).toBe("Late");
    expect(await syncOnce(tablet, "clock", fetch, Date.now() + fast)).toEqual({ sent: 0, received: 0, turnedDown: 0 });
  });

  it("a device turned down takes the PC's copy, even one it had heard of before", () => {
    const space = { seq: 0, records: {} as Record<string, { at: number; seq: number; value?: unknown }> };
    const key = ["alex", "2026-12-10"];
    applyChanges(space, [{ table: "profiles", key: "alex", at: 2000, value: { name: "A" } }], 0);
    // Heard of it at seq 1, but sends an older change made with a slow clock: still taken, it's newer in fact
    expect(applyChanges(space, [{ table: "profiles", key: "alex", at: 1000, value: { name: "B" } }], 1)).toEqual([]);
    expect(space.records['profiles|"alex"']).toMatchObject({ at: 2000, value: { name: "B" } });
    // A clash with an older change is turned down
    expect(applyChanges(space, [{ table: "profiles", key: "alex", at: 1500, value: { name: "C" } }], 0)).toEqual(['profiles|"alex"']);
    // A day deleted on one device and changed on another: the later wins
    applyChanges(space, [{ table: "days", key, at: 3000, value: { activities: [] } }], 2);
    expect(applyChanges(space, [{ table: "days", key, at: 2500, deleted: true }], 0)).toHaveLength(1);
    // Merging days: no walks either side, and notes where one already has the other's
    expect(mergeDays({ notes: "Sunny" }, { notes: "Sunny, then rain" })).toEqual({ notes: "Sunny, then rain" });
    expect(mergeDays({ readiness: "red" }, {})).toEqual({ readiness: "red" });
    expect(mergeDays({ activities: [{ exercise: "walk", minutes: 30 }] }, { activities: [{ minutes: 30, exercise: "walk" }] }))
      .toEqual({ activities: [{ minutes: 30, exercise: "walk" }] });
  });

  it("keeps each app's data apart, needs the pairing code, and disconnects cleanly", async () => {
    const a = fresh();
    await restoreBackup(a, parseBackup(demo));
    await connect(a, config(), "combine", "jfdi-test-copy");
    expect((await hello(config(), "jfdi-test-copy")).records).toBeGreaterThan(50);
    expect((await hello(config(), "jfdi-other")).records).toBe(0);
    await expect(hello({ address, code: "WRON-GCOD" }, "jfdi")).rejects.toThrow("The pairing code doesn't match this PC's");
    await expect(hello({ address: "127.0.0.1:1", code }, "jfdi")).rejects.toThrow("Can't reach the home PC");
    await expect(syncOnce(fresh(), "jfdi")).rejects.toThrow("Not connected to a home PC");
    await disconnect(a);
    expect(await getConfig(a)).toBeNull();
    expect(await a.syncMeta.count()).toBe(0);
    expect(await a.sessions.count()).toBeGreaterThan(0);
  });

  it("the PC keeps a copy a day of each app's data", () => {
    server.backUp("2026-12-07");
    server.backUp("2026-12-07");
    expect(readdirSync(join(dir, "backups")).filter((f) => f.endsWith("2026-12-07.json")).sort()).toEqual(
      ["clock-2026-12-07.json", "conflict-2026-12-07.json", "jfdi-2026-12-07.json", "jfdi-test-copy-2026-12-07.json", "wait-2026-12-07.json", "walks-desk-2026-12-07.json", "walks-tablet-2026-12-07.json"]);
    expect(pairingCode()).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  it("small parts", () => {
    expect(urlOf("192.168.1.20")).toBe("http://192.168.1.20:8765");
    expect(urlOf("192.168.1.20:9000/")).toBe("http://192.168.1.20:9000");
    expect(urlOf("https://pc.example.net")).toBe("https://pc.example.net:8765");
    expect(stableJson({ b: 1, a: [2, { d: undefined, c: 3 }] })).toBe('{"a":[2,{"c":3}],"b":1}');
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf({ b: 2, a: 1 }));
    expect(hashOf({ a: 1 })).not.toBe(hashOf({ a: 2 }));
    expect(isSynced("settings", { key: "gyms" })).toBe(true);
    expect(isSynced("settings", { key: "seenVersion" })).toBe(false);
  });
});

describe("pairing codes", () => {
  it("are taken however they're typed: a space, no dash, small letters", () => {
    expect(tidyCode("8G9K UG98")).toBe("8G9K-UG98");
    expect(tidyCode("8g9kug98")).toBe("8G9K-UG98");
    expect(tidyCode(" 8g9k-ug98 ")).toBe("8G9K-UG98");
    expect(tidyCode("abc")).toBe("ABC");
  });
});
