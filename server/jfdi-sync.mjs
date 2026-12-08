// J.F.D.I. home sync: keeps the household's master copy on this PC and swaps changes with the app on each
// device over the home network. No dependencies: run it with Node (node jfdi-sync.mjs).
//
// Each app database (the real app, the test copy, a test version) is its own "space", kept in its own file,
// so test data never mixes with real data. A record is the newest change anyone made to it: a change that's
// older than what's here is turned down, and the device takes this copy instead.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION = "2";
/** How long a device's "tell me when something changes" request is held open */
export const WAIT_MS = 25_000;
const SPACE = /^[a-z0-9-]{1,60}$/;
const ORIGINS = [/^https:\/\/alindsay42\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const KEEP_BACKUPS = 30;

/** Applies a device's changes to a space: each one is taken unless the copy here changed later. */
export function applyChanges(space, changes) {
  const rejected = [];
  for (const c of changes) {
    const k = `${c.table}|${JSON.stringify(c.key)}`;
    const here = space.records[k];
    if (here && here.at > c.at) {
      rejected.push(k);
      continue;
    }
    space.seq += 1;
    space.records[k] = { table: c.table, key: c.key, at: c.at, seq: space.seq, ...(c.deleted ? { deleted: true } : { value: c.value }) };
  }
  return rejected;
}

/** Everything that's changed in a space since a device last heard. */
export function changesSince(space, since) {
  return Object.values(space.records).filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
}

const day = (d = new Date()) => d.toISOString().slice(0, 10);

/** The sync service, storing its files in `dir`. Returns the http server, not yet listening. */
export function createSyncServer({ dir, token, origins = ORIGINS, log = () => {} }) {
  mkdirSync(join(dir, "backups"), { recursive: true });
  const spaces = new Map();
  const file = (name) => join(dir, `${name}.json`);
  const load = (name) => {
    if (!spaces.has(name)) spaces.set(name, existsSync(file(name)) ? JSON.parse(readFileSync(file(name), "utf8")) : { seq: 0, records: {} });
    return spaces.get(name);
  };
  // Devices waiting to hear of a change, by space
  const waiters = new Map();
  const wake = (name) => {
    for (const w of [...(waiters.get(name) ?? [])]) w();
  };
  const save = (name) => {
    const tmp = `${file(name)}.tmp`;
    writeFileSync(tmp, JSON.stringify(spaces.get(name)));
    renameSync(tmp, file(name));
  };

  const server = createServer((req, res) => {
    const origin = req.headers.origin ?? "";
    const allowed = origins.some((o) => o.test(origin));
    const head = {
      "Content-Type": "application/json",
      ...(allowed ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      } : {}),
    };
    const send = (status, body) => { res.writeHead(status, head); res.end(JSON.stringify(body)); };
    if (req.method === "OPTIONS") { res.writeHead(allowed ? 204 : 403, head); res.end(); return; }
    if (origin && !allowed) return send(403, { error: "This address isn't allowed to sync here" });
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: "The pairing code doesn't match this PC's" });

    const url = new URL(req.url ?? "/", "http://pc");
    const name = url.searchParams.get("space") ?? "";
    if (!SPACE.test(name)) return send(400, { error: "No space given" });

    if (req.method === "GET" && url.pathname === "/api/hello") {
      const space = load(name);
      return send(200, { app: "jfdi-sync", version: VERSION, records: Object.values(space.records).filter((r) => !r.deleted).length });
    }
    // Held open until this space changes (or WAIT_MS passes), so devices hear of a change at once. A device
    // keeping one of these open is also how it knows the PC is there.
    if (req.method === "GET" && url.pathname === "/api/wait") {
      const since = Number(url.searchParams.get("since") ?? 0);
      const space = load(name);
      if (space.seq > since) return send(200, { seq: space.seq });
      if (!waiters.has(name)) waiters.set(name, new Set());
      const set = waiters.get(name);
      const done = () => {
        clearTimeout(timer);
        set.delete(done);
        if (!res.writableEnded) send(200, { seq: load(name).seq });
      };
      const timer = setTimeout(done, WAIT_MS);
      set.add(done);
      res.on("close", () => { clearTimeout(timer); set.delete(done); });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/sync") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; if (body.length > 50e6) req.destroy(); });
      req.on("end", () => {
        let input;
        try { input = JSON.parse(body); } catch { return send(400, { error: "Not JSON" }); }
        if (!Array.isArray(input.changes) || typeof input.since !== "number") return send(400, { error: "Expected since and changes" });
        const space = load(name);
        const rejected = applyChanges(space, input.changes);
        if (input.changes.length) save(name);
        if (input.changes.length > rejected.length) wake(name);
        log(`${name}: ${input.changes.length - rejected.length} in, ${rejected.length} turned down`);
        send(200, { seq: space.seq, changes: changesSince(space, input.since), rejected });
      });
      return;
    }
    send(404, { error: "Not found" });
  });

  /** One copy a day of each space's file, keeping the last 30 days. */
  server.backUp = (today = day()) => {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "config.json")) {
      const name = f.slice(0, -5);
      const copy = join(dir, "backups", `${name}-${today}.json`);
      if (!existsSync(copy)) copyFileSync(join(dir, f), copy);
      const old = readdirSync(join(dir, "backups")).filter((b) => b.startsWith(`${name}-`) && /\d{4}-\d\d-\d\d\.json$/.test(b)).sort();
      for (const b of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) unlinkSync(join(dir, "backups", b));
    }
  };
  return server;
}

/** A code that's easy to type on a tablet: 8 letters and digits, no look-alikes. */
export function pairingCode() {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const pick = [...randomBytes(8)].map((b) => letters[b % letters.length]).join("");
  return `${pick.slice(0, 4)}-${pick.slice(4)}`;
}

// Run directly: node jfdi-sync.mjs
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.env.JFDI_SYNC_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "data");
  mkdirSync(dir, { recursive: true });
  const configFile = join(dir, "config.json");
  const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile, "utf8")) : { token: pairingCode(), port: 8765 };
  writeFileSync(configFile, JSON.stringify(config, null, 2));
  const addresses = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a.address);
  const info = () => {
    console.log(`  On this PC, connect to: 127.0.0.1:${config.port}`);
    for (const a of addresses) console.log(`  From the tablet or phone: ${a}:${config.port}`);
    console.log(`  Pairing code: ${config.token}`);
    console.log(`  Data and daily backups: ${dir}`);
  };
  if (process.argv.includes("--info")) {
    console.log("J.F.D.I. sync");
    info();
    process.exit(0);
  }
  const server = createSyncServer({ dir, token: config.token, log: (m) => console.log(`${new Date().toLocaleTimeString()} ${m}`) });
  server.backUp();
  setInterval(() => server.backUp(), 60 * 60 * 1000);
  server.on("error", (err) => {
    // Already running (started at sign-in, say): nothing to do
    if (err.code === "EADDRINUSE") { console.log(`J.F.D.I. sync is already running on port ${config.port}.`); process.exit(0); }
    throw err;
  });
  server.listen(config.port, "0.0.0.0", () => {
    console.log(`${new Date().toLocaleString()} J.F.D.I. sync is running.`);
    info();
  });
}
