import { useLiveQuery } from "dexie-react-hooks";
import { useRef, useState, type ReactNode } from "react";
import type { JFDIBackup } from "../formats/generated/backup.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { anything, combine, isEmpty, loss, sessionCount, type Counts } from "../engine/restore.ts";
import {
  BEFORE_RESTORE, BackupError, backupFileName, buildBackup, importRebuildLog, parseBackup, recordBackup, restoreSafely, undoRestore,
  type BeforeRestore, type ImportSummary, type RestoreKind,
} from "../store/backup.ts";
import { db } from "../store/db.ts";
import { Confirm } from "./Confirm.tsx";
import { formatDateTime, formatShortDate, plural } from "./format.ts";
import { APP } from "./Version.tsx";
import { useSyncStatus } from "../sync/SyncCard.tsx";
import { usePC } from "./device.ts";

type Outcome = { kind: "ok"; text: ReactNode } | { kind: "error"; text: string; problems?: string[] };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function failure(err: unknown): Outcome {
  if (err instanceof BackupError) return { kind: "error", text: err.message, problems: err.problems };
  return { kind: "error", text: `Something went wrong: ${String(err)}` };
}

function Result({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return null;
  return outcome.kind === "ok" ? (
    <div className="result result-ok" role="status">{outcome.text}</div>
  ) : (
    <div className="problems" role="alert">
      <p>{outcome.text}</p>
      {outcome.problems && outcome.problems.length > 0 && (
        <details>
          <summary>{plural(outcome.problems.length, "problem")}</summary>
          <ul>{outcome.problems.slice(0, 50).map((p) => <li key={p}>{p}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

function FileButton({ label, onFile, disabled }: { label: string; onFile: (text: string) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        data-testid={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void file.text().then(onFile);
        }}
      />
    </>
  );
}

/** Whether this device can hand a file to another app, such as Drive or email (Android's share sheet). */
export function canShareFiles(): boolean {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File(["{}"], "x.json", { type: "application/json" })] });
  } catch {
    return false;
  }
}

/** Shares a backup file through the device's share sheet. False if it was cancelled there. */
export async function shareBackupFile(now = new Date()): Promise<boolean> {
  const backup = await buildBackup(db, APP, now);
  const file = new File([JSON.stringify(backup, null, 1)], backupFileName(now), { type: "application/json" });
  try {
    await navigator.share({ files: [file], title: "J.F.D.I. backup" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return false;
    throw err;
  }
  await recordBackup(db, now);
  return true;
}

/** Saves a backup file of everything on this device. */
export async function saveBackupFile(now = new Date()): Promise<void> {
  const backup = await buildBackup(db, APP, now);
  download(backupFileName(now), JSON.stringify(backup, null, 1));
  await recordBackup(db, now);
}

export function BackupSection() {
  const last = useLiveQuery(async () => (await db.settings.get("lastBackupAt"))?.value as string | undefined);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The tablet and phone hand the file to Drive or email; the PC saves it where it's kept
  const pc = usePC();
  const [canShare] = useState(canShareFiles);
  const sharing = canShare && !pc;
  async function share() {
    try {
      const now = new Date();
      if (await shareBackupFile(now)) setOutcome({ kind: "ok", text: <>Shared <strong>{backupFileName(now)}</strong>.</> });
    } catch (err) {
      setOutcome(failure(err));
    }
  }
  async function save() {
    try {
      const now = new Date();
      await saveBackupFile(now);
      setOutcome({ kind: "ok", text: <>Saved <strong>{backupFileName(now)}</strong> to Downloads. Keep a copy somewhere other than this tablet.</> });
    } catch (err) {
      setOutcome(failure(err));
    }
  }
  return (
    <section className="card" aria-labelledby="backup-heading">
      <h3 id="backup-heading">Save a backup</h3>
      <p>One file with everyone's setup and history.</p>
      <p className="hint">Last backup: {last ? formatDateTime(last) : "never"}</p>
      <div className="actions actions-start">
        <button type="button" className="btn btn-you" onClick={() => void save()}>Save a backup</button>
        {sharing && <button type="button" className="btn" onClick={() => void share()}>Share a backup…</button>}
      </div>
      {sharing && <p className="hint">Share sends the file straight to another app, such as Google Drive or email.</p>}
      <Result outcome={outcome} />
    </section>
  );
}

/** "3 sessions, 2 check-ins and 1 weigh-in" */
function countsText(c: Counts): string {
  const parts = [
    c.people && plural(c.people, "person", "people"),
    c.programmes && plural(c.programmes, "programme"),
    c.sessions && plural(c.sessions, "session"),
    c.days && plural(c.days, "day", "days") + " of check-ins and walks",
    c.weighIns && plural(c.weighIns, "weigh-in"),
    c.exercises && plural(c.exercises, "own exercise"),
    c.gyms && plural(c.gyms, "gym"),
  ].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "nothing";
}

const KIND_DONE: Record<RestoreKind, string> = {
  add: "added what was missing from the backup of",
  replace: "replaced everything with the backup of",
  undo: "undid the restore of",
};

type Step = { file: JFDIBackup; here: JFDIBackup; stage: "choose" | "replace" };

export function RestoreSection() {
  const syncing = !!useSyncStatus()?.config;
  const before = useLiveQuery(async () => (await db.settings.get(BEFORE_RESTORE))?.value as BeforeRestore | undefined);
  const [step, setStep] = useState<Step | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const empty = step ? isEmpty(step.here) : false;
  const added = step ? combine(step.here, step.file).added : null;
  const lost = step ? loss(step.here, step.file) : null;
  const losing = !!lost && anything(lost.removed);
  const fileSummary = step && (
    <p>
      The backup from <strong>{formatDateTime(step.file.exportedAt)}</strong> has {plural(step.file.profiles.length, "person", "people")}
      {step.file.profiles.length > 0 && ` (${step.file.profiles.map((p) => p.name).join(", ")})`} and {plural(sessionCount(step.file), "session")}.
    </p>
  );

  function run(kind: "add" | "replace") {
    const s = step!;
    setStep(null);
    restoreSafely(db, s.file, kind, APP)
      .then((got) => setOutcome({
        kind: "ok",
        text: kind === "add"
          ? got && anything(got) ? `Added ${countsText(got)} from the backup of ${formatDateTime(s.file.exportedAt)}. Nothing else changed.`
            : `Everything in the backup of ${formatDateTime(s.file.exportedAt)} was already here, so nothing changed.`
          : isEmpty(s.here) ? `Restored the backup from ${formatDateTime(s.file.exportedAt)}.`
            : `Replaced everything with the backup of ${formatDateTime(s.file.exportedAt)}.`,
      }))
      .catch((err) => setOutcome(failure(err)));
  }

  return (
    <section className="card" aria-labelledby="restore-heading">
      <h3 id="restore-heading">Restore a backup</h3>
      <p>Brings back what's in a J.F.D.I. backup file. You choose whether to add what's missing from this device, or replace everything. Either way, it can be undone.</p>
      <p className="hint">To move to a new tablet, connect it to the home PC instead.</p>
      <div className="actions actions-start">
        <FileButton
          label="Choose a backup to restore"
          onFile={(text) => {
            setOutcome(null);
            setUnderstood(false);
            try {
              const file = parseBackup(text);
              void buildBackup(db, APP).then((here) => setStep({ file, here, stage: "choose" }));
            } catch (err) { setOutcome(failure(err)); }
          }}
        />
      </div>
      <Result outcome={outcome} />
      {before && (
        <div className="restore-undo">
          <p>Last restore: on {formatDateTime(before.at)}, {KIND_DONE[before.kind]} {formatDateTime(before.from)}.</p>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setUndoing(true)}>Undo this restore</button>
        </div>
      )}

      {/* An empty device, such as a new test copy: nothing to lose, so it simply restores */}
      <Confirm
        open={step?.stage === "choose" && empty}
        title="Restore this backup?"
        confirmLabel="Restore"
        onCancel={() => setStep(null)}
        onConfirm={() => run("replace")}
      >
        {fileSummary}
        <p>This device has nothing on it yet, so nothing will be lost.</p>
      </Confirm>

      <Confirm
        open={step?.stage === "choose" && !empty}
        title="Restore this backup?"
        confirmLabel="Add what's missing"
        onCancel={() => setStep(null)}
        onConfirm={() => run("add")}
        other={{ label: "Replace everything…", onClick: () => setStep({ ...step!, stage: "replace" }) }}
      >
        {fileSummary}
        <p>
          <strong>Add what's missing</strong> keeps everything on this device and adds{" "}
          {added && anything(added) ? countsText(added) : "nothing, because everything in this backup is already here"}.
        </p>
        <p><strong>Replace everything</strong> makes this device match the backup exactly. You'll see what it would remove first.</p>
      </Confirm>

      <Confirm
        open={step?.stage === "replace"}
        title="Replace everything on this device?"
        confirmLabel="Replace everything"
        danger
        confirmDisabled={losing && !understood}
        onCancel={() => setStep(null)}
        onConfirm={() => run("replace")}
      >
        {fileSummary}
        {(lost?.older || losing) && (
          <div className="restore-warning">
            {lost?.older && (
              <p>
                <strong>This backup is older than what's on this device.</strong> The newest session here is {formatShortDate(lost.older.here)};
                {lost.older.file ? ` the backup's newest is ${formatShortDate(lost.older.file)}.` : " the backup has no sessions."}
              </p>
            )}
            {losing && (
              <p>
                <strong>These are on this device but not in the backup, so they'd be removed: {countsText(lost!.removed)}.</strong>
                {lost!.people.length > 0 && ` People: ${lost!.people.join(", ")}.`}
                {lost!.programmes.length > 0 && ` Programmes: ${lost!.programmes.join(", ")}.`}
              </p>
            )}
            {losing && syncing && <p><strong>This device syncs with the home PC, so they'd be removed from every synced device.</strong></p>}
          </div>
        )}
        {losing ? (
          <label className="check">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>I understand these will be removed</span>
          </label>
        ) : (
          <p>Nothing on this device is missing from the backup, so nothing would be removed. Anything changed since the backup goes back to how it was then.</p>
        )}
        <p className="hint">You can undo this afterwards on this device.</p>
      </Confirm>

      <Confirm
        open={undoing}
        title="Undo the last restore?"
        confirmLabel="Undo the restore"
        onCancel={() => setUndoing(false)}
        onConfirm={() => {
          setUndoing(false);
          undoRestore(db, APP)
            .then(() => setOutcome({ kind: "ok", text: "Put everything back as it was before the restore. You can undo this too." }))
            .catch((err) => setOutcome(failure(err)));
        }}
      >
        {before && <p>This puts everything back as it was on {formatDateTime(before.at)}, just before the restore.</p>}
        <p>Anything changed on this device since then goes back too.{syncing && " The change reaches every synced device."}</p>
      </Confirm>
    </section>
  );
}

export function ImportSection({ profiles, defaultProfile }: { profiles: JFDIProfile[]; defaultProfile: string | undefined }) {
  const [who, setWho] = useState(defaultProfile ?? profiles[0]?.id ?? "");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const person = profiles.find((p) => p.id === who);
  return (
    <section className="card" aria-labelledby="import-heading">
      <h3 id="import-heading">Import from Rebuild Log</h3>
      <p>Brings sessions, walks, check-ins and weigh-ins from a Rebuild Log backup into one person's history. Safe to repeat later with a newer backup: nothing is doubled.</p>
      {profiles.length === 0 ? (
        <p className="hint">Add a person first.</p>
      ) : (
        <>
          <label className="field field-narrow">
            <span>Whose history</span>
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="actions actions-start">
            <FileButton
              label="Choose a Rebuild Log backup"
              disabled={busy || !person}
              onFile={(text) => {
                setBusy(true);
                setOutcome(null);
                importRebuildLog(db, who, text)
                  .then((s) => setOutcome({ kind: "ok", text: <ImportResult name={person!.name} s={s} /> }))
                  .catch((err) => setOutcome(failure(err)))
                  .finally(() => setBusy(false));
              }}
            />
          </div>
        </>
      )}
      <Result outcome={outcome} />
    </section>
  );
}

function ImportResult({ name, s }: { name: string; s: ImportSummary }) {
  return (
    <>
      <p>
        Imported into {name}'s history: {plural(s.sessionsAdded, "new session")}
        {s.sessionsUpdated > 0 && `, ${s.sessionsUpdated} updated`}, {plural(s.daysAdded, "day")}, {plural(s.weighInsAdded, "weigh-in")}.
        {s.skipped > 0 && ` ${plural(s.skipped, "entry", "entries")} already there, left as they were.`}
      </p>
      {s.problems.length > 0 && (
        <>
          <p>Couldn't bring across:</p>
          <ul>{s.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      )}
    </>
  );
}
