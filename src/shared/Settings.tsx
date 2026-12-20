// Settings, grouped by who they affect. On a tablet or phone a person's settings only change things for them
// or for this device; changes for the whole household (removing someone, restoring, importing) are on the PC.
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { db } from "../store/db.ts";
import { deleteProfile, personLabel, sameName, setProfileColour, setProfileName, setProfilePhoto } from "../store/profiles.ts";
import { SyncCard } from "../sync/SyncCard.tsx";
import { Confirm } from "./Confirm.tsx";
import { BackupSection, ImportSection, RestoreSection, saveBackupFile } from "./Data.tsx";
import { BEFORE_RESTORE } from "../store/backup.ts";
import { usePC } from "./device.ts";
import { go } from "./route.ts";
import { PlainScreen, Screen } from "./Screen.tsx";
import { cssVar, youStyle } from "./style.ts";
import { PersonBadge } from "./PersonBadge.tsx";
import { framePhoto, loadPhoto } from "./photo.ts";
import { centred, pan, zoomOf, zoomTo, type Frame } from "../engine/frame.ts";
import { Swatches } from "./Swatches.tsx";
import { APP, AppearancePicker } from "./Version.tsx";

/** Reachable with no one chosen too, so a new tablet can connect or be restored. */
export function Settings({ profile, profiles }: { profile: JFDIProfile | undefined; profiles: JFDIProfile[] }) {
  const pc = usePC();
  // A device with nothing on it can always restore, such as a new tablet when the PC is lost too
  const empty = useLiveQuery(async () => (await db.profiles.count()) + (await db.sessions.count()) === 0);
  // Once seen empty, restoring stays on screen for this visit, so its result shows after the restore fills it
  const wasEmpty = useRef(false);
  if (empty) wasEmpty.current = true;
  const household = pc || wasEmpty.current;
  // A restore made on this device can be undone here, even on a tablet, for as long as it's kept
  const undoable = useLiveQuery(async () => !!(await db.settings.get(BEFORE_RESTORE)));

  const body = (
    <>
      {profile && (
        <>
          <h2 className="settings-group">You</h2>
          <PersonName profile={profile} profiles={profiles} />
          <PersonPhoto profile={profile} />
          <PersonColour profile={profile} />
        </>
      )}

      <h2 className="settings-group">This device</h2>
      <section className="card" aria-labelledby="look-heading">
        <h3 id="look-heading">Light or dark</h3>
        <p className="hint">For this device only, so a phone and a tablet can differ.</p>
        <AppearancePicker />
      </section>
      <SyncCard saveBackup={saveBackupFile} />
      <BackupSection />

      <h2 className="settings-group">Household</h2>
      <section className="card" aria-labelledby="kit-heading">
        <h3 id="kit-heading">Gyms and exercises</h3>
        <p className="hint">Shared by everyone.{!pc && " You can add a gym and change its kit here; removing a gym is on the home PC."}</p>
        <div className="settings-links">
          <a className="btn btn-quiet" href="#/equipment">Gyms and equipment</a>
          <a className="btn btn-quiet" href="#/exercises">Your exercises</a>
        </div>
      </section>
      {pc && <People profiles={profiles} />}
      {(household || undoable) && <RestoreSection canChoose={pc || !!empty || (wasEmpty.current && !undoable)} />}
      {pc && <ImportSection profiles={profiles} defaultProfile={profile?.id} />}
      {!household && (
        <p className="settings-pc-note">Removing a person, restoring a backup and importing history change things for everyone, so they're on the home PC.</p>
      )}

      <h2 className="settings-group">About</h2>
      <section className="card" aria-labelledby="about-heading">
        <h3 id="about-heading">J.F.D.I.</h3>
        <p className="hint">Version {APP.version} ({APP.commit})</p>
        <div className="settings-links">
          <a className="btn btn-quiet" href="#/help">Help</a>
          <a className="btn btn-quiet" href="#/whats-new">What's new</a>
        </div>
      </section>
    </>
  );
  return profile ? (
    <Screen profile={profile} route="settings">
      <h1 className="page-title">Settings</h1>
      {body}
    </Screen>
  ) : (
    <PlainScreen title="Settings">{body}</PlainScreen>
  );
}

function PersonName({ profile, profiles }: { profile: JFDIProfile; profiles: JFDIProfile[] }) {
  const [name, setName] = useState(profile.name);
  const [saved, setSaved] = useState(false);
  useEffect(() => setName(profile.name), [profile.name]);
  // Only once you type a new name: a same-named person already here isn't your mistake
  const twin = sameName(name, profile.name) ? undefined : profiles.find((p) => p.id !== profile.id && sameName(p.name, name));
  const changed = name.trim() !== "" && name.trim() !== profile.name && !twin;
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!changed) return;
    void setProfileName(db, profile.id, name).then(() => setSaved(true));
  }
  return (
    <form className="card" aria-labelledby="name-heading" onSubmit={submit}>
      <h3 id="name-heading">Name</h3>
      <div className="goal-form">
        <label className="field field-inline">
          <span className="visually-hidden">Name</span>
          <input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} autoComplete="off" maxLength={40} required />
        </label>
        <button type="submit" className="btn btn-you" disabled={!changed}>Rename</button>
      </div>
      {twin && <p className="field-error" role="alert">{twin.name} is already here. Choose a different name, so you can tell each other apart.</p>}
      {saved && <p className="hint" role="status">Renamed. Everything logged stays with you.</p>}
    </form>
  );
}

function PersonPhoto({ profile }: { profile: JFDIProfile }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const done = () => { image?.close(); setImage(null); };
  return (
    <section className="card" aria-labelledby="photo-heading">
      <h3 id="photo-heading">Picture</h3>
      <p className="hint">Shown at the top of the screen instead of your initial. After choosing one, drag it to frame the part you want.</p>
      {image ? (
        <PhotoFramer image={image} onCancel={done} onUse={(f) => { void setProfilePhoto(db, profile.id, framePhoto(image, f)); done(); }} />
      ) : (
        <div className="photo-row">
          <span style={youStyle(profile.colour)} className="you"><PersonBadge profile={profile} /></span>
          <button type="button" className="btn btn-quiet" onClick={() => input.current?.click()}>{profile.photo ? "Change picture" : "Choose a picture"}</button>
          {profile.photo && (
            <button type="button" className="btn btn-quiet" onClick={() => void setProfilePhoto(db, profile.id, null)}>Remove picture</button>
          )}
        </div>
      )}
      <input ref={input} type="file" accept="image/*" hidden data-testid="Choose a picture"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setProblem("");
          loadPhoto(file)
            .then(setImage)
            .catch(() => setProblem("That file couldn't be read as a picture. Try a photo saved as JPEG or PNG."));
        }} />
      {problem && <p className="problems" role="alert">{problem}</p>}
    </section>
  );
}

const VIEW = 240;

/** Choosing the square of a picture to keep: drag to move it, the slider (or the mouse wheel) to zoom. */
function PhotoFramer({ image, onUse, onCancel }: { image: ImageBitmap; onUse: (f: Frame) => void; onCancel: () => void }) {
  const { width: w, height: h } = image;
  const [frame, setFrame] = useState<Frame>(() => centred(w, h));
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, VIEW * 2, VIEW * 2);
    ctx.drawImage(image, frame.x, frame.y, frame.side, frame.side, 0, 0, VIEW * 2, VIEW * 2);
  }, [image, frame]);

  const drag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    let x = e.clientX, y = e.clientY;
    const view = e.currentTarget.getBoundingClientRect().width;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x, dy = ev.clientY - y;
      x = ev.clientX; y = ev.clientY;
      setFrame((f) => pan(f, dx, dy, view, w, h));
    };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  };
  const zoom = zoomOf(frame, w, h);
  const step = 16;

  return (
    <div className="framer">
      <div className="framer-box">
      <canvas ref={canvas} className="framer-view" width={VIEW * 2} height={VIEW * 2} role="img" aria-label="The part of the picture to keep" tabIndex={0}
        onPointerDown={drag}
        onWheel={(e) => setFrame((f) => zoomTo(f, zoomOf(f, w, h) * (e.deltaY < 0 ? 1.1 : 1 / 1.1), w, h))}
        onKeyDown={(e) => {
          const by: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
          const d = by[e.key];
          if (!d) return;
          e.preventDefault();
          setFrame((f) => pan(f, d[0], d[1], VIEW, w, h));
        }} />
      </div>
      <label className="field framer-zoom"><span>Zoom</span>
        <input type="range" min={1} max={4} step={0.05} value={Math.min(4, zoom)} onChange={(e) => setFrame((f) => zoomTo(f, Number(e.target.value), w, h))} />
      </label>
      <p className="hint">Drag the picture to move it; the circle shows what's kept at the top of the screen.</p>
      <div className="actions actions-start">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-you" onClick={() => onUse(frame)}>Use this picture</button>
      </div>
    </div>
  );
}

function PersonColour({ profile }: { profile: JFDIProfile }) {
  const others = useLiveQuery(async () => {
    const by: Record<string, string[]> = {};
    for (const p of await db.profiles.toArray()) if (p.id !== profile.id) (by[p.colour] ??= []).push(p.name);
    return by;
  }, [profile.id]);
  // Shows the pick at once; follows the saved colour too, such as one changed on another device
  const [picked, setPicked] = useState(profile.colour);
  useEffect(() => setPicked(profile.colour), [profile.colour]);
  return (
    <section className="card" aria-labelledby="colour-heading">
      <h3 id="colour-heading">Colour</h3>
      <p className="hint">Frames every screen and marks you on the charts. A change shows straight away, and on the other synced devices.</p>
      <fieldset className="field">
        <legend className="visually-hidden">Colour</legend>
        <Swatches value={picked} onChange={(hex) => { setPicked(hex); void setProfileColour(db, profile.id, hex); }} others={others} />
      </fieldset>
    </section>
  );
}

/** Everyone on this device, each with a way to remove them. PC only. */
function People({ profiles }: { profiles: JFDIProfile[] }) {
  const [removing, setRemoving] = useState<JFDIProfile | null>(null);
  return (
    <section className="card" aria-labelledby="people-heading">
      <h3 id="people-heading">People</h3>
      <p className="hint">Add someone from Who's training. Removing someone deletes their history from every synced device, so back up first.</p>
      <ul className="people-list">
        {profiles.map((p) => (
          <li key={p.id}>
            <span className="person-dot" style={cssVar("--swatch", p.colour)} aria-hidden="true" />
            <span className="person-name">{personLabel(p, profiles)}</span>
            <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => setRemoving(p)}>Remove {personLabel(p, profiles)}</button>
          </li>
        ))}
      </ul>
      <Confirm
        open={!!removing}
        title={`Remove ${removing ? personLabel(removing, profiles) : ""}?`}
        confirmLabel={`Remove ${removing ? personLabel(removing, profiles) : ""}`}
        danger
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const id = removing!.id;
          setRemoving(null);
          void deleteProfile(db, id).then(() => go("who"));
        }}
      >
        <p>Their setup and every session, check-in and weigh-in will be deleted. This can't be undone, except by restoring a backup.</p>
      </Confirm>
    </section>
  );
}
