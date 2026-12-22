import { FieldError } from "../shared/FieldError.tsx";
import { useEffect, useState } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { WEEKDAYS, type Day, type Programme, type Weekday } from "../formats/programme.ts";
import { Confirm } from "../shared/Confirm.tsx";
import { plural } from "../shared/format.ts";
import { go, href } from "../shared/route.ts";
import { deleteProgramme, listDrafts, putDraft } from "../store/build.ts";
import { assignProgramme, localDate, ProfileError, setStartingLoads, stopProgramme } from "../store/programmes.ts";
import { db } from "../store/db.ts";
import { getGyms } from "../store/gyms.ts";
import { missingBars } from "../engine/bars.ts";
import { missingKit, unmatched, withGuesses } from "../engine/kit.ts";
import { aBar, AddBar } from "../shared/AddBar.tsx";
import { KitNotes } from "../shared/Equipment.tsx";
import { library } from "../store/household.ts";
import { useLiveQuery } from "dexie-react-hooks";
import { Frame } from "./Frame.tsx";
import {
  addDay, amberChoices, copyOf, copyWeek, lostWorkouts, MAX_DAYS, MAX_WEEKS, moveDay, removeDay, setAmber, setCheck48h, setCheckStyle, setDay,
  setLevelDescription, setMinRestDays, setMode, setWeekCount, type AmberChoices, type CheckStyle,
  DEFAULT_DELOAD, deloadOf, ownWeights, setDeload, setWeightsMode, startingWeights, type DeloadChoices,
} from "./model.ts";
import { useDraft, type DraftState } from "./useDraft.ts";
import { WorkoutEditor } from "./WorkoutEditor.tsx";
import { WideBuilder } from "./WideBuilder.tsx";
import { usePC } from "../shared/device.ts";

const DAY_NAMES: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

/** One programme in Build mode: the week planner, or one of its workouts. Both edit the same draft. */
export function BuildProgramme({ profile, profiles, id, workout }: {
  profile: JFDIProfile | undefined; profiles: JFDIProfile[]; id: string; workout: string | undefined;
}) {
  const draft = useDraft(id);
  const pc = usePC();
  if (!draft.loaded) return null;
  if (!draft.programme) {
    return (
      <Frame profile={profile} title="Programmes">
        <p className="card">This programme isn't here any more. <a href={href("programme")}>Back to programmes</a></p>
      </Frame>
    );
  }
  const p = draft.programme;
  const w = workout ? p.workouts.find((x) => x.id === workout) : undefined;
  const runners = profiles.filter((pr) => pr.programmes.active?.programme === id);
  // On the PC the whole programme is built on one wide screen, with any workout opened selected in it
  if (pc) {
    return (
      <Frame profile={profile} title={<BuildTitle p={p} workout={undefined} />} wide>
        <SaveBar draft={draft} />
        <WideBuilder draft={draft} profile={profile} runners={runners} openWorkout={w?.id} />
      </Frame>
    );
  }
  return (
    <Frame profile={profile} title={<BuildTitle p={p} workout={w?.name} />}>
      {/* Saving is for the whole programme, so it's on the plan; a workout has Done instead */}
      {!workout && <SaveBar draft={draft} />}
      {workout ? (
        w ? <WorkoutEditor draft={draft} workout={w} /> : <p className="card">This workout isn't in the programme any more.</p>
      ) : (
        <Planner draft={draft} profile={profile} runners={runners} />
      )}
    </Frame>
  );
}

function BuildTitle({ p, workout }: { p: Programme; workout: string | undefined }) {
  return (
    <nav className="crumbs" aria-label="Where you are">
      <a href={href("programme")}>Programmes</a>
      <span aria-hidden="true">/</span>
      {workout ? <a href={href("programme", p.id)}>{p.name}</a> : <span className="crumb-here">{p.name}</span>}
      {workout && <><span aria-hidden="true">/</span><span className="crumb-here">{workout}</span></>}
    </nav>
  );
}

export function SaveBar({ draft }: { draft: DraftState }) {
  const [asking, setAsking] = useState(false);
  if (draft.justSaved) return <div className="saved-bar" role="status">Saved.</div>;
  if (!draft.dirty && !draft.problems.length) return null;
  return (
    <div className="save-bar" role="region" aria-label="Unsaved changes">
      <span>{draft.isNew ? "Not saved yet." : "Unsaved changes."}</span>
      <button type="button" className="btn btn-quiet" onClick={() => setAsking(true)}>Discard</button>
      <button type="button" className="btn btn-you" onClick={() => void draft.save()}>Save</button>
      {draft.problems.length > 0 && (
        <div className="problems save-problems" role="alert">
          <p>It can't be saved yet:</p>
          <ul>{draft.problems.slice(0, 20).map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      <Confirm
        open={asking}
        title={draft.isNew ? "Throw away this programme?" : "Discard your changes?"}
        confirmLabel="Discard"
        danger
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          const id = draft.programme!.id;
          void draft.discard().then(() => { if (draft.isNew) go("programme"); else go("programme", id); });
        }}
      >
        <p>{draft.isNew ? "It has never been saved, so it will be gone." : "The programme goes back to how it was when last saved."}</p>
      </Confirm>
    </div>
  );
}

/** Starts a new programme from this one, to change without touching anyone running it. */
export function CopyProgramme({ p }: { p: Programme }) {
  const copy = async () => {
    const taken = [...(await db.programmes.toArray()).map((x) => x.id), ...(await listDrafts(db)).map((d) => d.programme.id)];
    const next = copyOf(p, taken);
    await putDraft(db, { programme: next, basedOn: null });
    go("programme", next.id);
  };
  return (
    <section className="card">
      <h2>Copy programme</h2>
      <p className="hint">A new programme just like this one, to change separately, such as for someone else. Nobody is moved onto it.</p>
      <div className="actions actions-start">
        <button type="button" className="btn btn-quiet" onClick={() => void copy()}>Make a copy</button>
      </div>
    </section>
  );
}

/** A change that would throw away workouts with exercises in them, waiting for a yes */
interface Asking { next: Programme; lost: string[]; what: string }

/**
 * Makes a change to the plan, asking first if it would throw away a workout with exercises in it
 * (fewer repeat weeks, a set day changed away from Workout, Copy week 1 here, removing a day).
 */
/** Says whether the change was made straight away (false: nothing to change, or waiting for a yes) */
export type Guard = (change: (p: Programme) => Programme, what: string, emptying?: string) => boolean;

/** Asks before a change that would throw away workouts with exercises in them; makes any other change straight away. */
export function useGuard(draft: DraftState): { guard: Guard; asking: React.ReactNode } {
  const [asking, setAsking] = useState<Asking | null>(null);
  const guard: Guard = (change, what, emptying) => {
    const p = draft.programme!;
    const next = change(p);
    if (next === p) return false;
    const lost = lostWorkouts(p, next);
    // A day being emptied asks even when the same exercises are on another day (a pasted or duplicated copy):
    // the person sees this day go, so it's this day they're asked about
    const gone = emptying ? p.workouts.find((w) => w.id === emptying) : undefined;
    if (gone && gone.items.length && !next.workouts.some((w) => w.id === gone.id) && !lost.includes(gone)) lost.push(gone);
    if (lost.length) { setAsking({ next, lost: lost.map((w) => w.name), what }); return false; }
    draft.update(() => next);
    return true;
  };
  const confirm = (
    <Confirm open={asking !== null} title={`${asking?.what ?? ""}?`} confirmLabel="Throw them away" danger
      onCancel={() => setAsking(null)}
      onConfirm={() => { const next = asking!.next; setAsking(null); draft.update(() => next); }}>
      <p>{asking && asking.lost.length === 1 ? `This throws away ${asking.lost[0]}, with its exercises.` : `This throws away ${asking?.lost.join(", ")}, with their exercises.`}</p>
      <p>Until you save, <strong>Discard</strong> still brings {asking && asking.lost.length === 1 ? "it" : "them"} back.</p>
    </Confirm>
  );
  return { guard, asking: confirm };
}

/** Notes about bars and kit the programme needs that the home gym hasn't got. */
export function KitWarnings({ p, folded }: { p: Programme; folded?: boolean }) {
  // Bars this programme's lifts use that home doesn't have: targets would rest on a guessed weight
  const gyms = useLiveQuery(() => getGyms(db));
  const home = gyms?.[0];
  const missing = home ? missingBars([p], home.kit) : [];
  // And any other kit its exercises need that home hasn't got
  const lacking = home ? missingKit([p], library.exercises, { items: withGuesses(home.kit.items) }, gyms!.map((g) => g.kit)) : [];
  const notes = (
    <>
      {home && missing.map((m) => (
        <AddBar key={m.barType} gym={home} barType={m.barType} kg={m.kg}
          lead={<><strong>This programme uses {aBar(m.barType)}, which {home.kit.name} doesn't have.</strong> Until it's added, targets assume it weighs {m.kg}kg.</>} />
      ))}
      {home && lacking.length > 0 && <KitNotes gymName={home.kit.name} lacking={lacking} unmatched={unmatched(home.kit.items).length > 0} title="Kit this programme needs" />}
    </>
  );
  if (!folded) return notes;
  // On the PC they fold into one line until opened
  const count = missing.length + lacking.length;
  if (!home || count === 0) return null;
  return (
    <details className="kit-fold">
      <summary>{count} kit {count === 1 ? "note" : "notes"}</summary>
      <div className="kit-fold-body">{notes}</div>
    </details>
  );
}

/** The programme's name, how it's scheduled and how many weeks it repeats over. */
export function PlanSettings({ draft, guard }: { draft: DraftState; guard: Guard }) {
  const p = draft.programme!;
  const plan = p.plan;
  const update = draft.update;
  return (
    <section className="card" aria-labelledby="plan-heading">
      <h2 id="plan-heading">Plan</h2>
      <label className="field field-narrow">
        <span>Programme name</span>
        <input value={p.name} maxLength={80} onChange={(e) => update((q) => ({ ...q, name: e.target.value }))} />
      </label>

      <div className="plan-controls">
        <fieldset className="segmented" aria-label="How workouts are scheduled">
          <legend>Schedule</legend>
          {(["setDays", "adhoc"] as const).map((m) => (
            <label key={m}>
              <input type="radio" name="mode" checked={plan.mode === m} onChange={() => update((q) => setMode(q, m))} />
              <span>{m === "adhoc" ? "Ad hoc" : "Set days"}</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="segmented" aria-label="Workouts repeat every">
          <legend>Workouts repeat every</legend>
          {Array.from({ length: MAX_WEEKS }, (_, i) => i + 1).map((n) => (
            <label key={n}>
              <input type="radio" name="weeks" checked={plan.weeks.length === n}
                onChange={() => guard((q) => setWeekCount(q, n), n === 1 ? "Repeat every week" : `Repeat every ${n} weeks`)} />
              <span>{n === 1 ? "1 week" : `${n} weeks`}</span>
            </label>
          ))}
        </fieldset>

        {plan.mode === "adhoc" && (
          <label className="field field-inline">
            <span>Rest days between workouts</span>
            <select
              value={plan.minRestDays || ""}
              onChange={(e) => update((q) => setMinRestDays(q, e.target.value === "" ? null : Number(e.target.value)))}
            >
              <option value="">Any</option>
              {[1, 2, 3].map((n) => <option key={n} value={n}>At least {n}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="hint">
        {plan.mode === "adhoc"
          ? "Workouts are done in order, on whichever days suit. A missed one stays next up."
          : "Workouts are on set weekdays. The calendar decides the week, and a missed workout stays missed."}
        {plan.weeks.length > 1
          ? ` Each week below has its own workouts, and after week ${plan.weeks.length} they start again from week 1. This is separate from training blocks, which set when the deload comes.`
          : " The same workouts every week."}
      </p>
    </section>
  );
}

/** Weights, training blocks, the daily check, then copying and deleting the programme. */
export function PlanExtras({ draft, runners }: { draft: DraftState; runners: JFDIProfile[] }) {
  const p = draft.programme!;
  return (
    <>
      <Weights draft={draft} />
      <Deloads draft={draft} />
      <DailyCheck draft={draft} />
      {!draft.isNew && <CopyProgramme p={p} />}
      <DeleteProgramme draft={draft} runners={runners} />
    </>
  );
}

/** Deleting the programme, once it's been saved and if nobody is running it. */
export function DeleteProgramme({ draft, runners }: { draft: DraftState; runners: JFDIProfile[] }) {
  const p = draft.programme!;
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  if (draft.isNew) return null;
  return (
    <section className="card danger-zone">
      <h2>Delete programme</h2>
      <p className="hint">
        {runners.length
          ? `${runners.map((r) => r.name).join(" and ")} ${runners.length > 1 ? "are" : "is"} running it, so it can't be deleted.`
          : "Nobody is running it. Sessions already logged keep their own copy."}
      </p>
      <div className="actions actions-start">
        <button type="button" className="btn btn-danger-quiet" disabled={runners.length > 0} onClick={() => setDeleting(true)}>Delete</button>
      </div>
      {deleteError && <p className="problems" role="alert">{deleteError}</p>}
      <Confirm
        open={deleting}
        title={`Delete ${p.name}?`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          deleteProgramme(db, p.id).then(() => go("programme")).catch((e: Error) => setDeleteError(e.message));
        }}
      >
        <p>This can't be undone, except by restoring a backup.</p>
      </Confirm>
    </section>
  );
}

function Planner({ draft, profile, runners }: { draft: DraftState; profile: JFDIProfile | undefined; runners: JFDIProfile[] }) {
  const p = draft.programme!;
  const { guard, asking } = useGuard(draft);
  return (
    <>
      <KitWarnings p={p} />
      <PlanSettings draft={draft} guard={guard} />

      {profile && <UseProgramme draft={draft} profile={profile} />}

      {p.plan.weeks.map((_, wi) => (
        <section key={wi} className="card week" aria-labelledby={`week-${wi}`}>
          <div className="week-head">
            <h2 id={`week-${wi}`}>{p.plan.weeks.length > 1 ? `Week ${wi + 1}` : "Every week"}</h2>
            {wi > 0 && (
              <button type="button" className="btn btn-quiet btn-small" onClick={() => guard((q) => copyWeek(q, 0, wi), `Copy week 1 over week ${wi + 1}`)}>
                Copy week 1 here
              </button>
            )}
          </div>
          {p.plan.mode === "adhoc" ? <AdhocWeek draft={draft} week={wi} guard={guard} /> : <SetDaysWeek draft={draft} week={wi} guard={guard} />}
        </section>
      ))}

      <PlanExtras draft={draft} runners={runners} />
      {asking}
    </>
  );
}

/** Putting the current person on this programme, with a start date. The programme's weights are their starting weights. */
export function UseProgramme({ draft, profile }: { draft: DraftState; profile: JFDIProfile }) {
  const p = draft.programme!;
  const active = profile.programmes.active;
  const onThis = active?.programme === p.id;
  const [startDate, setStartDate] = useState(active && onThis ? active.startDate : localDate(new Date()));
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const unsaved = draft.dirty || draft.isNew;

  // Someone's own starting weights: kept when only the start date changes
  const [wanted, setWanted] = useState<Record<string, number>>(() =>
    Object.fromEntries(Object.entries(onThis ? active!.startingLoads ?? {} : {}).map(([k, v]) => [k, v.kg])));
  const use = () => {
    setError("");
    assignProgramme(db, profile.id, { programme: p.id, startDate, startingLoads: ownWeights(p, wanted), unavailableEquipment: profile.unavailableEquipment ?? [] })
      .catch((e: unknown) => setError(e instanceof ProfileError ? e.problems.join(" ") : String(e)));
  };
  const setWeight = (exercise: string, kg: number | undefined) => {
    const next = { ...wanted };
    if (kg === undefined) delete next[exercise]; else next[exercise] = kg;
    setWanted(next);
    // Already on it: save straight away
    if (onThis) setStartingLoads(db, profile.id, ownWeights(p, next)).catch((e: unknown) => setError(e instanceof ProfileError ? e.problems.join(" ") : String(e)));
  };

  return (
    <section className="card use-programme" aria-labelledby="use-heading">
      <h2 id="use-heading">{onThis ? `${profile.name} is on this programme` : `Use this programme for ${profile.name}`}</h2>
      {active && !onThis && <p className="hint">This replaces the programme {profile.name} is on now.</p>}
      <div className="use-row">
        <label className="field field-inline">
          <span>{onThis ? "Started" : "Start"} on</span>
          <input type="date" value={startDate} required onChange={(e) => setStartDate(e.target.value)} />
        </label>
        {onThis ? (
          <>
            {startDate !== active!.startDate && <button type="button" className="btn" onClick={use}>Change start date</button>}
            <button type="button" className="btn btn-quiet" onClick={() => setStopping(true)}>Stop using it</button>
          </>
        ) : (
          <button type="button" className="btn btn-you" disabled={unsaved || !startDate} onClick={use}>Use this programme</button>
        )}
      </div>
      {unsaved && !onThis && <p className="hint">Save the programme first.</p>}
      <StartingWeights p={p} name={profile.name} wanted={wanted} onChange={setWeight} saved={onThis} />
      {error && <p className="problems" role="alert">{error}</p>}
      <Confirm
        open={stopping}
        title={`Stop ${p.name} for ${profile.name}?`}
        confirmLabel="Stop using it"
        onCancel={() => setStopping(false)}
        onConfirm={() => { setStopping(false); void stopProgramme(db, profile.id); }}
      >
        <p>The programme stays here, and sessions already logged are kept.</p>
      </Confirm>
    </section>
  );
}

function workoutSummary(p: Programme, id: string) {
  const w = p.workouts.find((x) => x.id === id);
  const n = w ? w.items.reduce((sum, i) => sum + i.slots.length, 0) : 0;
  return { name: w?.name ?? id, count: n ? plural(n, "exercise") : "No exercises yet" };
}

function AdhocWeek({ draft, week, guard }: { draft: DraftState; week: number; guard: Guard }) {
  const p = draft.programme!;
  const plan = p.plan as Extract<Programme["plan"], { mode: "adhoc" }>;
  const ids = plan.weeks[week]!.workouts;
  const { update } = draft;
  return (
    <>
      <ol className="days">
        {ids.map((id, d) => {
          const s = workoutSummary(p, id);
          return (
            <li key={`${id}-${d}`} className="day-card">
              <a className="day-open" href={href("programme", p.id, id)}>
                <span className="day-label">Day {d + 1}</span>
                <span className="day-name">{s.name}</span>
                <span className="muted">{s.count}</span>
              </a>
              <span className="day-tools">
                <button type="button" className="icon-btn" aria-label={`Move day ${d + 1} earlier`} disabled={d === 0} onClick={() => update((q) => moveDay(q, week, d, d - 1))}>↑</button>
                <button type="button" className="icon-btn" aria-label={`Move day ${d + 1} later`} disabled={d === ids.length - 1} onClick={() => update((q) => moveDay(q, week, d, d + 1))}>↓</button>
                <button type="button" className="icon-btn" aria-label={`Remove day ${d + 1}`} disabled={ids.length === 1} onClick={() => guard((q) => removeDay(q, week, d), `Remove day ${d + 1}`)}>×</button>
              </span>
            </li>
          );
        })}
      </ol>
      {ids.length < MAX_DAYS && (
        <button type="button" className="btn btn-quiet" onClick={() => update((q) => addDay(q, week))}>+ Add day</button>
      )}
    </>
  );
}

type DayChoice = "workout" | "conditioning" | "rest" | "free";

function SetDaysWeek({ draft, week, guard }: { draft: DraftState; week: number; guard: Guard }) {
  const p = draft.programme!;
  const plan = p.plan as Extract<Programme["plan"], { mode: "setDays" }>;
  const days = plan.weeks[week]!.days;
  const label = { workout: "Workout", conditioning: "Walk", rest: "Rest", free: "Free" } as const;
  const choose = (d: Weekday, c: DayChoice) =>
    guard((q) => setDay(q, week, d, c === "conditioning" ? { type: "conditioning", activity: "Walk" } : { type: c }),
      `Make ${DAY_NAMES[d]}${plan.weeks.length > 1 ? ` in week ${week + 1}` : ""} ${label[c]}`);
  return (
    <ol className="weekdays">
      {WEEKDAYS.map((d) => {
        const day: Day = days[d];
        return (
          <li key={d} className={`weekday weekday-${day.type}`}>
            <span className="day-label">{DAY_NAMES[d]}</span>
            {day.type === "workout" ? (
              <a className="day-open" href={href("programme", p.id, day.workout)}>
                <span className="day-name">{workoutSummary(p, day.workout).name}</span>
                <span className="muted">{workoutSummary(p, day.workout).count}</span>
              </a>
            ) : (
              <span className="day-name muted">{day.type === "conditioning" ? day.activity : day.type === "rest" ? "Rest" : "Free"}</span>
            )}
            <select aria-label={`${DAY_NAMES[d]} is`} value={day.type} onChange={(e) => choose(d, e.target.value as DayChoice)}>
              <option value="workout">Workout</option>
              <option value="conditioning">Walk</option>
              <option value="rest">Rest</option>
              <option value="free">Free</option>
            </select>
          </li>
        );
      })}
    </ol>
  );
}

const STYLES: Array<[CheckStyle, string]> = [["off", "Off"], ["freshness", "On"]];

/** The Green / Amber / Red check before each workout, and what Amber and Red do. */
export function DailyCheck({ draft }: { draft: DraftState }) {
  const p = draft.programme!;
  const { update } = draft;
  const levels = p.readiness.levels;
  const on = p.readiness.preset !== "off" && !!levels;
  const amber = amberChoices(p);
  const setA = (c: Partial<AmberChoices>) => update((q) => setAmber(q, { ...amberChoices(q), ...c }));
  const hasMain = p.workouts.some((w) => w.items.some((i) => i.tier === "primary"));
  const hasExtra = p.workouts.some((w) => w.items.some((i) => i.tier === "tertiary"));

  return (
    <section className="card daily-check" aria-labelledby="check-heading">
      <h2 id="check-heading">Daily check</h2>
      <p className="hint">Before each workout, pick Green, Amber or Red for how you feel that day. Green is the workout in full. Amber is for a day you're less able, whatever the reason, and makes it easier. Red moves it to next time. Each workout records which it was.</p>
      <fieldset className="segmented" aria-label="Daily check">
        <legend>Daily check</legend>
        {STYLES.map(([style, label]) => (
          <label key={style}>
            <input type="radio" name="check-style" checked={style === "off" ? !on : on} onChange={() => update((q) => setCheckStyle(q, style))} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {on && (
        <>
          <div className="check-level check-green">
            <h3>Green</h3>
            <Wording level="green" text={levels.green.description} draft={draft} />
            <p className="hint">The workout as written.</p>
          </div>

          <div className="check-level check-amber">
            <h3>Amber</h3>
            <Wording level="amber" text={levels.amber.description} draft={draft} />
            <div className="check-list">
              <label className="check">
                <input type="checkbox" checked={amber.halveAll} onChange={(e) => setA({ halveAll: e.target.checked })} />
                <span>Halve every exercise's sets</span>
              </label>
              <span className="check">
                <input type="checkbox" aria-label="Main exercises down to fewer sets" checked={amber.mainSets !== null}
                  onChange={(e) => setA({ mainSets: e.target.checked ? 3 : null })} />
                <span>Main exercises down to</span>
                <select aria-label="Sets for main exercises on Amber" value={amber.mainSets ?? 3} disabled={amber.mainSets === null}
                  onChange={(e) => setA({ mainSets: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span>sets</span>
              </span>
              <label className="check">
                <input type="checkbox" checked={amber.dropExtras} onChange={(e) => setA({ dropExtras: e.target.checked })} />
                <span>Drop the extras</span>
              </label>
              <span className="check">
                <input type="checkbox" aria-label="Leave more reps in the tank" checked={amber.rir !== null}
                  onChange={(e) => setA({ rir: e.target.checked ? 2 : null })} />
                <span>Leave</span>
                <select aria-label="Reps to leave in the tank on Amber" value={amber.rir ?? 2} disabled={amber.rir === null}
                  onChange={(e) => setA({ rir: Number(e.target.value) })}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span>more reps in the tank</span>
              </span>
            </div>
            <fieldset className="segmented" aria-label="After an Amber workout">
              <legend>After an Amber workout</legend>
              <label><input type="radio" name="amber-after" checked={!amber.hold} onChange={() => setA({ hold: false })} /><span>Progress as normal</span></label>
              <label><input type="radio" name="amber-after" checked={amber.hold} onChange={() => setA({ hold: true })} /><span>Repeat the weights</span></label>
            </fieldset>
            {(amber.mainSets !== null && !hasMain) || (amber.dropExtras && !hasExtra) ? (
              <p className="hint">
                Mark exercises {[amber.mainSets !== null && !hasMain && "Main", amber.dropExtras && !hasExtra && "Extra"].filter(Boolean).join(" or ")} in each workout for this to do anything.
              </p>
            ) : null}
          </div>

          <div className="check-level check-red">
            <h3>Red</h3>
            <Wording level="red" text={levels.red.description} draft={draft} />
            <p className="hint">No lifting. The workout moves to next time.</p>
          </div>

          <label className="check">
            <input type="checkbox" checked={!!p.readiness.check48h} onChange={(e) => update((q) => setCheck48h(q, e.target.checked))} />
            <span>48-hour check: the day after each workout, ask how you've felt since. It's kept in the log and doesn't change the workout.</span>
          </label>
        </>
      )}
    </section>
  );
}

function Wording({ level, text, draft }: { level: "green" | "amber" | "red"; text: string; draft: DraftState }) {
  const name = level[0]!.toUpperCase() + level.slice(1);
  return (
    <label className="field">
      <span>What {name} means</span>
      <input value={text} maxLength={200} onChange={(e) => draft.update((q) => setLevelDescription(q, level, e.target.value))} />
    </label>
  );
}

/** Whether the app suggests the next weight, or shows last time's and leaves going up to the person. */
export function Weights({ draft }: { draft: DraftState }) {
  const p = draft.programme!;
  const repeat = p.weights === "repeat";
  return (
    <section className="card" aria-labelledby="weights-heading">
      <h2 id="weights-heading">Weights</h2>
      <div className="choice-list">
        <label className="check">
          <input type="radio" name="weights" checked={!repeat} onChange={() => draft.update((q) => setWeightsMode(q, "progress"))} />
          <span><strong>Suggest the next step.</strong> When you hit your reps, the next workout adds weight. Miss them and it stays the same.</span>
        </label>
        <label className="check">
          <input type="radio" name="weights" checked={repeat} onChange={() => draft.update((q) => setWeightsMode(q, "repeat"))} />
          <span><strong>Show what I did last time.</strong> The target is last time's weight, and you decide when to go up.</span>
        </label>
      </div>
      <p className="hint">Either way, you can change the weight on the day, and each set shows what you did last time.</p>
    </section>
  );
}

const PERCENTS = [30, 40, 50, 60, 70, 80, 90];

/** Training blocks: deload weeks started from Today, at the end of every block, or both; how much lighter; and where the next block starts. */
export function Deloads({ draft }: { draft: DraftState }) {
  const p = draft.programme!;
  const d = deloadOf(p);
  const set = (c: Partial<DeloadChoices>) => draft.update((q) => setDeload(q, { onDemand: false, everyWeeks: null, ...DEFAULT_DELOAD, ...(deloadOf(q) ?? {}), ...c }));
  return (
    <section className="card" aria-labelledby="deload-heading">
      <h2 id="deload-heading">Training blocks</h2>
      <p className="hint">A block is a run of training weeks that ends with a lighter deload week to recover. Only weeks you train count, so a week away doesn't use one up.</p>
      <div className="check-list">
        <span className="check">
          <input type="checkbox" aria-label="Blocks of a set length" checked={!!d?.everyWeeks} onChange={(e) => set({ everyWeeks: e.target.checked ? 6 : null })} />
          <span>Blocks of</span>
          <BlockWeeks value={d?.everyWeeks ?? null} onCommit={(n) => set({ everyWeeks: n })} />
          <span>weeks, the last one a deload</span>
        </span>
        <label className="check">
          <input type="checkbox" checked={!!d?.onDemand} onChange={(e) => set({ onDemand: e.target.checked })} />
          <span>Let me start a deload week from Today</span>
        </label>
      </div>
      {d && (
        <>
          <div className="check-list">
            <span className="check">
              <span>Deload weights at</span>
              <select aria-label="Deload weight, percent of normal" value={d.loadPercent} onChange={(e) => set({ loadPercent: Number(e.target.value) })}>
                {PERCENTS.map((n) => <option key={n} value={n}>{n}%</option>)}
              </select>
              <span>of normal, sets at</span>
              <select aria-label="Deload sets, percent of normal" value={d.setsPercent} onChange={(e) => set({ setsPercent: Number(e.target.value) })}>
                {PERCENTS.map((n) => <option key={n} value={n}>{n}%</option>)}
              </select>
            </span>
          </div>
          <fieldset className="choice-list" aria-label="After a deload">
            <legend className="field-legend">After a deload</legend>
            <span className="check">
              <input type="radio" name="restart" aria-label="Start the next block from an earlier week's numbers" checked={!!d.restartWeek}
                onChange={() => set({ restartWeek: d.everyWeeks === 2 ? 1 : 2 })} />
              <span>Restart at week</span>
              <select aria-label="Week of the last block to start from" value={d.restartWeek ?? (d.everyWeeks === 2 ? 1 : 2)} disabled={!d.restartWeek}
                onChange={(e) => set({ restartWeek: Number(e.target.value) })}>
                {Array.from({ length: d.everyWeeks ? Math.max(1, d.everyWeeks - 1) : 6 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <span>of the last block</span>
            </span>
            <label className="check">
              <input type="radio" name="restart" checked={!d.restartWeek} onChange={() => set({ restartWeek: null })} />
              <span>Carry on from where I was before the deload</span>
            </label>
            <p className="hint">Restarting, each exercise starts from what you lifted that week, and goes up from there.</p>
          </fieldset>
        </>
      )}
    </section>
  );
}

/** Weeks in a block: typed in, 2 to 16. */
function BlockWeeks({ value, onCommit }: { value: number | null; onCommit: (n: number) => void }) {
  const [text, setText] = useState(value === null ? "6" : String(value));
  useEffect(() => { if (value !== null) setText(String(value)); }, [value]);
  const n = Number(text);
  const ok = Number.isInteger(n) && n >= 2 && n <= 16;
  return (
    <>
      <input className="small" aria-label="Weeks in a block" inputMode="numeric" value={text} disabled={value === null} aria-invalid={!ok || undefined}
        title="2 to 16" onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (Number.isInteger(v) && v >= 2 && v <= 16) onCommit(v); }} />
      {!ok && value !== null && <FieldError>A block is 2 to 16 weeks</FieldError>}
    </>
  );
}

/** Each person can start from their own weights; the programme's are used otherwise. */
function StartingWeights({ p, name, wanted, onChange, saved }: {
  p: Programme; name: string; wanted: Record<string, number>; onChange: (exercise: string, kg: number | undefined) => void; saved: boolean;
}) {
  const list = startingWeights(p);
  if (!list.length) return null;
  const own = Object.keys(ownWeights(p, wanted)).length;
  return (
    <details className="starting-weights">
      <summary>{`${name}'s starting weights`} <span className="muted">· {own ? `${plural(own, "own weight")}, the rest the programme's` : "the programme's"}</span></summary>
      <p className="hint">
        Set {name}'s own weight for any exercise. Once {name} has done an exercise, it goes up from what was actually lifted.
        {saved ? " Changes save straight away." : ""}
      </p>
      <ul className="kit-list">
        {list.map((s) => {
          const mine = wanted[s.exercise] !== undefined && Math.round(wanted[s.exercise]! * 2) / 2 !== s.kg;
          return (
            <li key={s.exercise} className="kit-row">
              <span className="sw-name">{s.name}</span>
              <span className="kg-field">
                <WeightBox label={`${s.name}: ${name}'s starting weight`} value={wanted[s.exercise] ?? s.kg} onCommit={(kg) => onChange(s.exercise, kg)} />
                <span aria-hidden="true">kg</span>
              </span>
              {mine && <button type="button" className="btn btn-quiet btn-small" onClick={() => onChange(s.exercise, undefined)}>Use {s.kg}kg</button>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function WeightBox({ label, value, onCommit }: { label: string; value: number; onCommit: (kg: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text.replace(",", "."));
  const ok = text.trim() !== "" && n >= 0 && n <= 500;
  return (
    <>
      <input className="kg-input" aria-label={label} inputMode="decimal" value={text} aria-invalid={!ok || undefined}
        onChange={(e) => setText(e.target.value)} onBlur={() => { if (ok && n !== value) onCommit(n); }} />
      {!ok && <FieldError>A weight from 0 to 500kg</FieldError>}
    </>
  );
}
