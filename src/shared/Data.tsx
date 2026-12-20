import { useLiveQuery } from "dexie-react-hooks";
import { personLabel } from "../store/profiles.ts";
import { useRef, useState, type ReactNode } from "react";
import type { JFDIBackup } from "../formats/generated/backup.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { anything, combine, isEmpty, loss, sessionCount, type Counts, type Loss } from "../engine/restore.ts";
import {
  BEFORE_RESTORE, BackupError, backupFileName, buildBackup, checkRebuildLog, importRebuildLogSafely, parseBackup, recordBackup, restoreSafely,
  undoRestore, type BeforeRestore, type ImportCheck, type ImportSummary,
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
      <button type="button" className="btn btn-quiet" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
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
      const empty = await nothingHere();
      if (await shareBackupFile(now)) setOutcome({ kind: "ok", text: <>Shared <strong>{backupFileName(now)}</strong>.{empty && EMPTY}</> });
    } catch (err) {
      setOutcome(failure(err));
    }
  }
  async function save() {
    try {
      const now = new Date();
      const empty = await nothingHere();
      await saveBackupFile(now);
      setOutcome({ kind: "ok", text: <>Saved <strong>{backupFileName(now)}</strong> to Downloads. Keep a copy somewhere other than this {pc ? "PC, such as a USB stick or an online drive" : "device"}.{empty && EMPTY}</> });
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

/** "Last restore: on 9 Dec 2026, 10:00, added what was missing from the backup of 8 Dec 2026, 20:00." */
function lastChange(b: BeforeRestore): string {
  const at = formatDateTime(b.at);
  if (b.kind === "import") return `Last change: on ${at}, imported a Rebuild Log backup into ${b.from}'s history.`;
  const done = { add: "added what was missing from the backup of", replace: "replaced everything with the backup of", undo: "undid the restore of" }[b.kind];
  return `Last restore: on ${at}, ${done} ${formatDateTime(b.from)}.`;
}

/** What would go, for Replace everything and Undo: counts, people, programmes, and any workout under way. */
function LossList({ lead, lost, syncing }: { lead: string; lost: Loss; syncing: boolean }) {
  if (!anything(lost.removed)) return null;
  return (
    <>
      <p>
        <strong>{lead}, so they'd be removed: {countsText(lost.removed)}.</strong>
        {lost.people.length > 0 && ` People: ${lost.people.join(", ")}.`}
        {lost.programmes.length > 0 && ` Programmes: ${lost.programmes.join(", ")}.`}
      </p>
      {lost.inProgress.length > 0 && <p><strong>That includes a workout under way: {lost.inProgress.join(", ")}.</strong></p>}
      {syncing && <p><strong>This device syncs with the home PC, so they'd be removed from every synced device.</strong></p>}
    </>
  );
}

type Step = { file: JFDIBackup; here: JFDIBackup; stage: "choose" | "replace" };

/** Restoring a backup. `canChoose` is false on a tablet with data: it can only undo a restore made on it. */
export function RestoreSection({ canChoose = true }: { canChoose?: boolean }) {
  const syncing = !!useSyncStatus()?.config;
  const before = useLiveQuery(async () => (await db.settings.get(BEFORE_RESTORE))?.value as BeforeRestore | undefined);
  const [step, setStep] = useState<Step | null>(null);
  const [understood, setUnderstood] = useState(false);
  // Undo: what would go, worked out when it's asked
  // since: what was added on this device after it, which would go too; brought: what it brought in
  const [undoing, setUndoing] = useState<{ since: Loss; brought: Loss | null } | null>(null);
  const [undoUnderstood, setUndoUnderstood] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const undoWhat = before?.kind === "import" ? "import" : "restore";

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
          ? got && anything(got.added)
            ? <>
              Added {countsText(got.added)} from the backup of {formatDateTime(s.file.exportedAt)}. Nothing else changed.
              {got.renamed.map((r) => <p key={r.to}>The backup's "{r.from}" is a different exercise from the one here, so it's kept as "{r.to}". Rename it under Your exercises.</p>)}
            </>
            : `Everything in the backup of ${formatDateTime(s.file.exportedAt)} was already here, so nothing changed.`
          : isEmpty(s.here) ? `Restored the backup from ${formatDateTime(s.file.exportedAt)}.`
            : `Replaced everything with the backup of ${formatDateTime(s.file.exportedAt)}.`,
      }))
      .catch((err) => setOutcome(failure(err)));
  }

  return (
    <section className="card" aria-labelledby="restore-heading">
      <h3 id="restore-heading">Restore a backup</h3>
      {canChoose ? (
        <>
          <p>Brings back what's in a J.F.D.I. backup file. You choose whether to add what's missing from this device, or replace everything. Either way, it can be undone.</p>
          <p className="hint">To move to a new tablet, connect it to the home PC instead.</p>
        </>
      ) : (
        <p className="hint">Restoring a backup is on the home PC. A restore made on this device can still be undone here.</p>
      )}
      {canChoose && <div className="actions actions-start">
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
      </div>}
      <Result outcome={outcome} />
      {before && (
        <div className="restore-undo">
          <p>{lastChange(before)}</p>
          <button type="button" className="btn btn-quiet btn-small"
            onClick={() => { setUndoUnderstood(false); void buildBackup(db, APP).then((here) => setUndoing(before.after
              ? { since: loss(here, before.after), brought: loss(before.after, before.backup) }
              : { since: loss(here, before.backup), brought: null })); }}>
            {before.kind === "import" ? "Undo this import" : "Undo this restore"}
          </button>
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
            {losing && <LossList lead="These are on this device but not in the backup" lost={lost!} syncing={syncing} />}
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
        open={undoing !== null}
        title={before?.kind === "import" ? "Undo the last import?" : "Undo the last restore?"}
        confirmLabel={before?.kind === "import" ? "Undo the import" : "Undo the restore"}
        danger={!!undoing && (anything(undoing.since.removed) || !!undoing.brought?.inProgress.length)}
        confirmDisabled={!!undoing && (anything(undoing.since.removed) || !!undoing.brought?.inProgress.length) && !undoUnderstood}
        onCancel={() => setUndoing(null)}
        onConfirm={() => {
          setUndoing(null);
          const what = before?.kind === "import" ? "import" : "restore";
          undoRestore(db, APP)
            .then(() => setOutcome({ kind: "ok", text: `Put everything back as it was before the ${what}. You can undo this too.` }))
            .catch((err) => setOutcome(failure(err)));
        }}
      >
        {before && <p>This puts everything back as it was on {formatDateTime(before.at)}, just before the {undoWhat}.</p>}
        {undoing?.brought && anything(undoing.brought.removed) && (
          <p>
            It takes out what the {undoWhat} brought in: {countsText(undoing.brought.removed)}.
            {undoing.brought.people.length > 0 && ` People: ${undoing.brought.people.join(", ")}.`}
            {undoing.brought.programmes.length > 0 && ` Programmes: ${undoing.brought.programmes.join(", ")}.`}
          </p>
        )}
        {undoing?.brought && undoing.brought.inProgress.length > 0 && (
          <p><strong>That includes a workout under way: {undoing.brought.inProgress.join(", ")}.</strong></p>
        )}
        {undoing && anything(undoing.since.removed) ? (
          <LossList lead={`These were added on this device since the ${undoWhat}`} lost={undoing.since} syncing={syncing} />
        ) : (
          <p>
            Nothing added since then would be removed. Anything changed on this device since then goes back too.
            {syncing && " The change reaches every synced device."}
          </p>
        )}
        {undoing && (anything(undoing.since.removed) || undoing.brought?.inProgress.length) ? (
          <label className="check">
            <input type="checkbox" checked={undoUnderstood} onChange={(e) => setUndoUnderstood(e.target.checked)} />
            <span>I understand these will be removed</span>
          </label>
        ) : null}
      </Confirm>
    </section>
  );
}

export function ImportSection({ profiles, defaultProfile }: { profiles: JFDIProfile[]; defaultProfile: string | undefined }) {
  const [who, setWho] = useState(defaultProfile ?? profiles[0]?.id ?? "");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  // A file chosen, waiting for a yes, with what importing it would do
  const [asking, setAsking] = useState<{ text: string; check: ImportCheck } | null>(null);
  const [understood, setUnderstood] = useState(false);
  const person = profiles.find((p) => p.id === who);
  const doubled = !!asking && asking.check.elsewhere.length > 0;
  const run = (text: string) => {
    setAsking(null);
    setBusy(true);
    importRebuildLogSafely(db, who, text, APP)
      .then((s) => setOutcome({ kind: "ok", text: <ImportResult name={person!.name} s={s} /> }))
      .catch((err) => setOutcome(failure(err)))
      .finally(() => setBusy(false));
  };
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
              {profiles.map((p) => <option key={p.id} value={p.id}>{personLabel(p, profiles)}</option>)}
            </select>
          </label>
          <div className="actions actions-start">
            <FileButton
              label="Choose a Rebuild Log backup"
              disabled={busy || !person}
              onFile={(text) => {
                setOutcome(null);
                setUnderstood(false);
                checkRebuildLog(db, who, text)
                  .then((check) => setAsking({ text, check }))
                  .catch((err) => setOutcome(failure(err)));
              }}
            />
          </div>
        </>
      )}
      <Result outcome={outcome} />
      <Confirm open={asking !== null} title={`Import into ${person?.name ?? ""}'s history?`} confirmLabel="Import"
        danger={doubled} confirmDisabled={doubled && !understood}
        onCancel={() => setAsking(null)} onConfirm={() => run(asking!.text)}>
        <p>This Rebuild Log backup has {plural(asking?.check.sessions ?? 0, "session")}, with their walks, check-ins and weigh-ins. They go into <strong>{person?.name}</strong>'s history.</p>
        {asking?.check.alreadyHere && <p>They're all in {person?.name}'s history already, so only anything changed is brought up to date. Nothing is doubled.</p>}
        {doubled && (
          <div className="restore-warning">
            <p><strong>
              {asking!.check.elsewhere.map((e) => `${plural(e.sessions, "of these sessions is", "of these sessions are")} already in ${e.name}'s history`).join("; ")}.
              {" "}Importing into {person?.name} as well would put them in both. Is {person?.name} the right person?
            </strong></p>
            <label className="check">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
              <span>Yes, import them into {person?.name}'s history too</span>
            </label>
          </div>
        )}
        <p className="hint">You can undo this afterwards on this device, under Restore a backup.</p>
      </Confirm>
    </section>
  );
}

/** Whether this device has nobody and nothing logged, so a backup of it would be empty */
const nothingHere = async () => (await db.profiles.count()) + (await db.sessions.count()) === 0;
const EMPTY = " There's nothing on this device yet, so this backup is empty.";

function ImportResult({ name, s }: { name: string; s: ImportSummary }) {
  return (
    <>
      <p>
        Imported into {name}'s history: {plural(s.sessionsAdded, "new session")}
        {s.sessionsUpdated > 0 && `, ${s.sessionsUpdated} brought up to date as they'd changed`}, {plural(s.daysAdded, "day")}, {plural(s.weighInsAdded, "weigh-in")}.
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
