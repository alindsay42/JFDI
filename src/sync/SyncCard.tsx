// Connecting this device to the home PC, and how syncing is going.
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Confirm } from "../shared/Confirm.tsx";
import { formatDateTime, plural } from "../shared/format.ts";
import { db } from "../store/db.ts";
import { nudgeSync, syncNow, useLink } from "./runner.ts";
import { connect, disconnect, hello, SyncError, type FirstSync, type SyncConfig } from "./sync.ts";

export interface SyncStatus {
  config: SyncConfig | null;
  lastSyncAt: number | null;
  lastAttemptAt: number | null;
  lastError: string | null;
  waiting: number;
}

/** How syncing stands on this device, kept live. */
export function useSyncStatus(): SyncStatus | undefined {
  return useLiveQuery(async () => {
    const state = new Map((await db.syncState.toArray()).map((r) => [r.key, r.value]));
    return {
      config: (state.get("config") as SyncConfig | undefined) ?? null,
      lastSyncAt: (state.get("lastSyncAt") as number | undefined) ?? null,
      lastAttemptAt: (state.get("lastAttemptAt") as number | undefined) ?? null,
      lastError: (state.get("lastError") as string | null | undefined) ?? null,
      waiting: await db.syncMeta.filter((m) => m.pending).count(),
    };
  });
}

/** "just now", "5 min ago", or a date and time */
export function syncedWhen(at: number, now = Date.now()): string {
  const mins = Math.round((now - at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return `at ${formatDateTime(new Date(at).toISOString())}`;
}

/** One line on how syncing stands, for the foot of every screen. Nothing when this device doesn't sync. */
export function SyncLine() {
  const s = useSyncStatus();
  if (!s?.config) return null;
  const last = s.lastSyncAt ? `Synced ${syncedWhen(s.lastSyncAt)}` : "Not synced yet";
  const trouble = s.lastError && (!s.lastSyncAt || (s.lastAttemptAt ?? 0) > s.lastSyncAt);
  return (
    <p className={`sync-line${trouble ? " sync-trouble" : ""}`} role="status">
      {trouble ? `${s.lastError} · ${last.toLowerCase()}` : last}
      {s.waiting > 0 && ` · ${plural(s.waiting, "change")} waiting`}
    </p>
  );
}

/** Whether this device can reach the home PC, at the right-hand end of every screen's top bar while it
 * syncs: a green dot and "Synced", or an orange dot and "PC offline" (the word is dropped on narrow screens).
 * Tapping it opens Backup, which says more. */
export function SyncDot() {
  const link = useLink();
  if (link !== "on" && link !== "off") return null;
  const label = link === "on" ? "Connected to the home PC" : "Can't reach the home PC";
  return (
    <a href="#/settings/sync" className={`sync-status sync-status-${link}`} aria-label={label} title={label}>
      <span className="sync-dot" aria-hidden="true" />
      <span className="sync-word" aria-hidden="true">{link === "on" ? "Synced" : "PC offline"}</span>
    </a>
  );
}

export function SyncCard({ saveBackup }: { saveBackup: () => Promise<void> }) {
  // Opened from the sync dot or Connect to the home PC: bring this card into view, once
  const card = useRef<HTMLElement>(null);
  // The cards above fill in a moment later and push it down, so it's brought back into view as they do,
  // until the screen settles or the person scrolls themselves
  useEffect(() => {
    if (!location.hash.startsWith("#/settings/sync")) return;
    let stopped = false;
    const stop = () => { stopped = true; };
    const timers = [0, 100, 250, 500, 900, 1500].map((ms) => setTimeout(() => { if (!stopped) card.current?.scrollIntoView({ block: "start" }); }, ms));
    addEventListener("wheel", stop, { once: true });
    addEventListener("touchstart", stop, { once: true });
    addEventListener("keydown", stop, { once: true });
    return () => { timers.forEach(clearTimeout); removeEventListener("wheel", stop); removeEventListener("touchstart", stop); removeEventListener("keydown", stop); };
  }, []);
  const s = useSyncStatus();
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<{ records: number } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [outcome, setOutcome] = useState("");

  async function syncByHand() {
    setSyncing(true);
    setOutcome("");
    const r = await syncNow(db);
    setSyncing(false);
    if (!r) return; // the status line says what went wrong
    setOutcome(r.sent || r.received
      ? `Sent ${plural(r.sent, "change")}, received ${plural(r.received, "change")}.`
      : "Already up to date: nothing new on either side.");
  }
  const [leaving, setLeaving] = useState(false);
  const config: SyncConfig = { address, code };

  async function go(first: FirstSync) {
    setBusy(true);
    setError("");
    setChoice(null);
    try {
      if (first === "use-pc") await saveBackup();
      await connect(db, config, first, db.name);
    } catch (err) {
      setError(err instanceof SyncError ? err.message : String(err));
    } finally {
      setBusy(false);
      nudgeSync();
    }
  }

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const pc = await hello(config, db.name);
      const here = await db.profiles.count();
      setBusy(false);
      if (pc.records === 0) return void go("combine");
      if (here === 0) return void go("use-pc");
      setChoice(pc);
    } catch (err) {
      setBusy(false);
      setError(err instanceof SyncError ? err.message : String(err));
    }
  }

  if (s === undefined) return null;
  return (
    <section className="card" aria-labelledby="sync-heading" id="sync" ref={card}>
      <h3 id="sync-heading">Sync with the home PC</h3>
      {s.config ? (
        <>
          <p>This device syncs with the home PC at <strong>{s.config.address}</strong> whenever the app is open and the PC can be reached.</p>
          <SyncLine />
          {outcome && <p className="hint" role="status">{outcome}</p>}
          <div className="actions actions-start">
            <button type="button" className="btn btn-you" disabled={syncing} onClick={() => void syncByHand()}>{syncing ? "Syncing…" : "Sync now"}</button>
            <button type="button" className="btn btn-quiet" onClick={() => setLeaving(true)}>Stop syncing</button>
            <a className="btn btn-quiet" href="./jfdi-sync.zip" download>Download the sync program</a>
          </div>
          <Confirm open={leaving} title="Stop syncing this device?" confirmLabel="Stop syncing" onCancel={() => setLeaving(false)}
            onConfirm={() => { setLeaving(false); void disconnect(db).then(nudgeSync); }}>
            <p>Everything stays on this device, and on the PC. Changes here won't reach the other devices until it's connected again.</p>
          </Confirm>
        </>
      ) : (
        <form onSubmit={(e) => void check(e)}>
          <p>Keeps this device, the PC and any other connected device in step, through the J.F.D.I. sync program on the home PC. It syncs whenever the app is open and the PC is on the same Wi-Fi.</p>
          <div className="sync-fields">
            <label className="field"><span>PC address</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.20:8765" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </label>
            <label className="field"><span>Pairing code</span>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-2345" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
            </label>
          </div>
          <p className="hint">Both are shown when the sync program is set up on the PC, and again by its show-pairing file. On the PC itself, use 127.0.0.1:8765. To set up the PC, download the sync program there and follow its README.</p>
          <div className="actions actions-start">
            <button type="submit" className="btn btn-you" disabled={busy || !address.trim() || !code.trim()}>{busy ? "Connecting…" : "Connect"}</button>
            <a className="btn btn-quiet" href="./jfdi-sync.zip" download>Download the sync program</a>
          </div>
          {busy && <p className="hint" role="status">If Chrome asks to reach devices on your network, or apps on this device, choose <strong>Allow</strong>.</p>}
        </form>
      )}
      {error && <p className="problems" role="alert">{error}</p>}
      <Confirm open={choice !== null} title="The PC already has J.F.D.I. data" confirmLabel="Use the PC's data" danger
        onCancel={() => setChoice(null)} other={{ label: "Combine both", onClick: () => void go("combine") }}
        onConfirm={() => void go("use-pc")}>
        <p>The PC holds {plural(choice?.records ?? 0, "record")} from another device, and this device has its own.</p>
        <p><strong>Use the PC's data</strong> replaces what's on this device with the PC's. A backup of this device is saved first.</p>
        <p><strong>Combine both</strong> keeps everything from both; where both have the same thing, this device's copy wins.</p>
      </Confirm>
    </section>
  );
}
