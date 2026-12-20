import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { backupDue } from "../store/backup.ts";
import { db } from "../store/db.ts";
import { addProfile, PROFILE_COLOURS, sameName, setCurrentProfileId, setPeopleOrder } from "../store/profiles.ts";
import { SyncDot } from "../sync/SyncCard.tsx";
import { go } from "./route.ts";
import { youStyle } from "./style.ts";
import { PersonBadge } from "./PersonBadge.tsx";
import { Swatches } from "./Swatches.tsx";
import { Version } from "./Version.tsx";

interface Props {
  profiles: JFDIProfile[];
  currentId: string | null;
}

async function choose(id: string) {
  await setCurrentProfileId(db, id);
  go("today");
}

/**
 * Dragging people into order: hold a person (on a touch screen) or press and move (with a mouse), then
 * drag over the others. A tap still chooses. With the keyboard, Shift and an arrow moves the focused person.
 */
function useArrange(profiles: JFDIProfile[]) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const moved = useRef(false);
  // A new order being saved: an older list of people arriving meanwhile mustn't undo it on screen
  const saving = useRef(0);
  // A change from elsewhere (another device) wins over an arrangement that's finished and saved
  useEffect(() => { if (!dragging && !saving.current) setOrder(null); }, [profiles, dragging]);
  const ids = order ?? profiles.map((p) => p.id);

  const save = (next: string[]) => {
    setOrder(next);
    saving.current++;
    void setPeopleOrder(db, next).finally(() => { saving.current--; });
  };
  const moveTo = (list: string[], id: string, to: number) => {
    const next = list.filter((x) => x !== id);
    next.splice(to, 0, id);
    return next;
  };

  const start = (id: string, e: ReactPointerEvent) => {
    if (e.button !== 0 || profiles.length < 2) return;
    moved.current = false;
    const x0 = e.clientX, y0 = e.clientY;
    let live = false;
    let current = ids;
    const begin = () => { live = true; moved.current = true; setDragging(id); };
    // On touch, a hold starts the drag, so a swipe still scrolls and a tap still chooses
    const hold = e.pointerType === "mouse" ? undefined : setTimeout(begin, 350);
    // Once dragging on a touch screen, the page mustn't scroll instead
    const noScroll = (ev: TouchEvent) => { if (live) ev.preventDefault(); };
    addEventListener("touchmove", noScroll, { passive: false });
    const move = (ev: PointerEvent) => {
      if (!live) {
        const far = Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8;
        if (far && e.pointerType === "mouse") begin();
        else if (far) { clearTimeout(hold); return stop(); }
        if (!live) return;
      }
      ev.preventDefault();
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-person]")?.dataset.person;
      if (over && over !== id) {
        current = moveTo(current, id, current.indexOf(over));
        setOrder(current);
      }
    };
    const stop = () => {
      clearTimeout(hold);
      removeEventListener("touchmove", noScroll);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", stop);
      setDragging(null);
    };
    const end = () => {
      const wasLive = live;
      stop();
      if (wasLive && current.join() !== profiles.map((p) => p.id).join()) save(current);
    };
    addEventListener("pointermove", move, { passive: false });
    addEventListener("pointerup", end);
    addEventListener("pointercancel", stop);
  };

  const nudge = (id: string, by: -1 | 1) => {
    const i = ids.indexOf(id);
    if (i + by < 0 || i + by >= ids.length) return;
    save(moveTo(ids, id, i + by));
  };

  const ordered = ids.map((id) => profiles.find((p) => p.id === id)).filter((p): p is JFDIProfile => !!p);
  /** Whether the last press was a drag, so it shouldn't count as choosing */
  const wasDrag = () => { const d = moved.current; moved.current = false; return d; };
  return { ordered, dragging, start, nudge, wasDrag };
}

export function WhoIsTraining({ profiles, currentId }: Props) {
  const [adding, setAdding] = useState(profiles.length === 0);
  const arrange = useArrange(profiles);

  return (
    <main className="who">
      <header className="who-head">
        <SyncDot />
        <h1 className="brand"><img className="brand-logo" src={`${import.meta.env.BASE_URL}icons/logo.webp`} alt="J.F.D.I." width={240} height={240} /></h1>
        <p className="who-question">{profiles.length ? "Who's training?" : "Add the first person to get started."}</p>
      </header>

      {profiles.length > 0 && (
        <ul className="people" aria-label="People">
          {arrange.ordered.map((p) => (
            <li key={p.id} data-person={p.id} className={arrange.dragging === p.id ? "is-dragging" : undefined}>
              <button
                type="button"
                className="person you"
                style={youStyle(p.colour)}
                aria-current={p.id === currentId ? "true" : undefined}
                aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
                onPointerDown={(e) => arrange.start(p.id, e)}
                onClick={() => { if (!arrange.wasDrag()) void choose(p.id); }}
                onKeyDown={(e) => {
                  if (!e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                  e.preventDefault();
                  arrange.nudge(p.id, e.key === "ArrowLeft" ? -1 : 1);
                }}
                onContextMenu={(e) => e.preventDefault()}
              >
                <PersonBadge profile={p} />
                <span className="person-name">{p.name}</span>
              </button>
            </li>
          ))}
          {!adding && (
            <li>
              <button type="button" className="person person-add" onClick={() => setAdding(true)}>
                <span className="person-initial" aria-hidden="true">+</span>
                <span className="person-name">Add person</span>
              </button>
            </li>
          )}
        </ul>
      )}

      {profiles.length > 1 && <p className="hint who-hint">Drag a person to change the order (on a touch screen, hold them first). The order is the same on every device.</p>}

      {adding && <AddPerson people={profiles} onCancel={profiles.length ? () => setAdding(false) : undefined} />}

      <BackupReminder />

      <p className="who-links">
        {profiles.length ? <a href="#/settings">Settings, backup and sync</a> : (
          <>
            <a href="#/settings/sync">Connect to the home PC</a>
            {" · "}
            <a href="#/settings">Restore a backup instead</a>
          </>
        )}
      </p>

      <Version />
    </main>
  );
}

function AddPerson({ people, onCancel }: { people: ReadonlyArray<{ name: string; colour: string }>; onCancel: (() => void) | undefined }) {
  const [name, setName] = useState("");
  // Who has each colour already, and the first one nobody has to start on
  const others: Record<string, string[]> = {};
  for (const p of people) (others[p.colour] ??= []).push(p.name);
  const [colour, setColour] = useState<string>(() => (PROFILE_COLOURS.find((c) => !others[c.hex]) ?? PROFILE_COLOURS[0]).hex);
  const [busy, setBusy] = useState(false);
  const twin = people.find((p) => sameName(p.name, name));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy || twin) return;
    setBusy(true);
    try {
      const p = await addProfile(db, name, colour);
      await choose(p.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card add-person you" onSubmit={(e) => void submit(e)} style={youStyle(colour)}>
      <h2>Add person</h2>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={40} required aria-invalid={!!twin || undefined} />
        {twin && <span className="field-error" role="alert">{twin.name} is already here. Choose a different name, such as adding an initial, so you can tell them apart.</span>}
      </label>
      <fieldset className="field">
        <legend>Colour</legend>
        <p className="hint">Shown on every screen, so nobody logs into the wrong person.</p>
        <Swatches value={colour} onChange={setColour} others={others} />
      </fieldset>
      <div className="actions">
        {onCancel && <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="btn btn-you" disabled={!name.trim() || busy || !!twin}>Add</button>
      </div>
    </form>
  );
}

function BackupReminder() {
  const due = useLiveQuery(async () => {
    const [change, backup] = await db.settings.bulkGet(["lastChangeAt", "lastBackupAt"]);
    return backupDue((backup?.value as string) ?? null, (change?.value as string) ?? null) ? (backup ? "due" : "never") : null;
  });
  if (!due) return null;
  return (
    <div className="reminder" role="status">
      <span>{due === "never" ? "Nothing on this device has been backed up yet." : "It's been a while since the last backup."}</span>
      <a className="btn" href="#/settings">Back up now</a>
    </div>
  );
}
