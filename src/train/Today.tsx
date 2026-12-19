import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { today as planToday, type LoggedSession, type Readiness, type Today as TodayPlan } from "../engine/prescription.ts";
import type { Next } from "../engine/progression.ts";
import { WHY } from "./why.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { asProgramme, type Item, type Programme } from "../formats/programme.ts";
import { withLibraryLoads } from "../store/household.ts";
import { daysUntil, formatDayMonthShort, formatKg, formatLongDate, plural } from "../shared/format.ts";
import { go, href } from "../shared/route.ts";
import { Check48h } from "./Check48h.tsx";
import { Text } from "../help/Help.tsx";
import { getSeenVersion, newSince, RELEASES, setSeenVersion } from "../help/releases.ts";
import { APP } from "../shared/Version.tsx";
import { kitOf, type Kit } from "../engine/loading.ts";
import { chooseGym, getGymChoice, getGyms, gymFor, type Gym } from "../store/gyms.ts";
import { setDayReadiness } from "../store/progress.ts";
import { Walks } from "./Walks.tsx";
import { setDaysOn } from "../engine/schedule.ts";
import { afterDeload, restartWeekOf } from "../engine/blocks.ts";
import { Screen } from "../shared/Screen.tsx";
import { offerUndo, UndoBar } from "../shared/UndoBar.tsx";
import { useNow } from "../shared/useToday.ts";
import { db, type DayRecord, type SessionRecord } from "../store/db.ts";
import { localDate } from "../store/programmes.ts";
import { addDays } from "../engine/progress.ts";
import { placesOf } from "../build/model.ts";
import {
  activeSession, deloadInForce, endDeloadWeek, fieldOf, getDeloadWeek, getRestartSkip, getSkip, putBackSkip, restartSkipFor, setRestartSkip, skipInForce, skipWorkout,
  startDeloadWeek, startSession, type DeloadWeek, type RestartSkip,
} from "../store/session.ts";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long" });

const todayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const LEVELS: Readiness[] = ["green", "amber", "red"];

export const toLogged = (s: SessionRecord): LoggedSession => ({
  date: s.date,
  status: s.status,
  readiness: s.readiness,
  programme: s.programme ? { id: s.programme.id, week: s.programme.week ?? 1 } : null,
  workout: s.session.id,
  ...(s.deload ? { deload: true } : {}),
  exercises: s.exercises,
});

/** After an update, what's changed, until it's been seen. A first install has nothing to say. */
function UpdatedNote() {
  const seen = useLiveQuery(() => getSeenVersion(db));
  useEffect(() => { if (seen === null) void setSeenVersion(db, APP.version); }, [seen]);
  if (seen === undefined || seen === null || seen === APP.version) return null;
  const releases = newSince(RELEASES, seen);
  const [newest, ...earlier] = releases;
  return (
    <section className="card updated" aria-labelledby="updated-heading">
      <h2 id="updated-heading">Updated to version {APP.version}</h2>
      {newest && <ul>{newest.items.map((it, i) => <li key={i}><Text parts={it} /></li>)}</ul>}
      {earlier.length > 0 && <p className="hint">And {plural(earlier.length, "earlier update")} since you last looked.</p>}
      <div className="actions actions-start">
        <a className="btn btn-quiet" href="#/whats-new">What's new</a>
        <button type="button" className="btn btn-quiet" onClick={() => void setSeenVersion(db, APP.version)}>Got it</button>
      </div>
    </section>
  );
}

export function Today({ profile, now: fixed }: { profile: JFDIProfile; now?: Date }) {
  // Moves on to the new day when a Today left open overnight is woken
  const live = useNow();
  const now = fixed ?? live;
  const date = localDate(now);
  const active = profile.programmes.active;
  const loaded = useLiveQuery(async () => ({
    date,
    programme: active ? await db.programmes.get(active.programme) : undefined,
    sessions: await db.sessions.where("profile").equals(profile.id).toArray(),
    inProgress: await activeSession(db, profile.id),
    skip: await getSkip(db, profile.id),
    day: await db.days.get([profile.id, date]),
    deloadWeek: await getDeloadWeek(db, profile.id),
    restartSkip: await getRestartSkip(db, profile.id),
    gyms: await getGyms(db),
    gymChoice: await getGymChoice(db, profile.id),
  }), [profile.id, active?.programme, date]);
  // Until the new day's records are in, show nothing rather than yesterday's check-in
  const data = loaded?.date === date ? loaded : undefined;
  const gym = data ? gymFor(data.gyms, data.gymChoice) : undefined;

  return (
    <Screen profile={profile} route="today">
      <h1 className="page-title">{todayFormat.format(now)}</h1>
      <UpdatedNote />
      {data && !data.inProgress && <GymPicker profileId={profile.id} gyms={data.gyms} current={gym} />}
      {data === undefined ? null : data.inProgress ? (
        <InProgress s={data.inProgress} date={date} />
      ) : !active || !data.programme ? (
        <section className="card empty">
          <h2>No programme yet</h2>
          <p>Build one, or choose one, on the Programme tab.</p>
          <div className="actions actions-start">
            <a className="btn btn-you" href="#/programme">Go to programmes</a>
          </div>
        </section>
      ) : (
        <>
          <Check48h p={asProgramme(data.programme)} sessions={data.sessions} now={now} />
          <Plan key={date} profile={profile} p={withLibraryLoads(asProgramme(data.programme))} sessions={data.sessions} skipped={data.skip} now={now} stamp={() => fixed ?? new Date()} checkedIn={data.day?.readiness ?? null} deloadWeek={data.deloadWeek} restartSkip={data.restartSkip}
            kit={gym ? kitOf(gym.kit) : undefined} />
        </>
      )}
      <UndoBar />
      {data && !data.inProgress && <TodayWalks key={date} profile={profile} p={data.programme ? asProgramme(data.programme) : null} day={data.day} now={now} />}
    </Screen>
  );
}

/** Where they're training: home unless they've picked somewhere else, such as a hotel gym. */
function GymPicker({ profileId, gyms, current }: { profileId: string; gyms: Gym[]; current: Gym | undefined }) {
  if (gyms.length < 2 || !current) return null;
  return (
    <div className="gym-picker">
      <label className="field field-inline">
        <span>Training at</span>
        <select value={current.id} onChange={(e) => void chooseGym(db, profileId, e.target.value)}>
          {gyms.map((g) => <option key={g.id} value={g.id}>{g.kit.name}</option>)}
        </select>
      </label>
      <a className="btn btn-quiet btn-small" href="#/equipment">Edit gyms</a>
    </div>
  );
}

/** Walks for today: in view straight away on a planned walk day, a quiet button on any other. */
function TodayWalks({ profile, p, day, now }: { profile: JFDIProfile; p: Programme | null; day: DayRecord | undefined; now: Date }) {
  const date = localDate(now);
  const start = profile.programmes.active?.startDate;
  const on = p && start && p.plan.mode === "setDays" ? setDaysOn(p.plan, start, date) : null;
  const planned = on?.type === "conditioning";
  return (
    <section className="card" aria-labelledby="walks-heading">
      <h2 id="walks-heading">{planned ? "Log your walk" : "Walks"}</h2>
      <Walks profile={profile.id} date={date} day={day} planned={planned} minutes={planned ? on.minutes?.min : undefined} />
    </section>
  );
}

/** A workout started on an earlier day and never finished. */
export const LEFT_OPEN = "It was left open. Finish it and it's logged on the day it was started; today's workout comes after.";

function InProgress({ s, date }: { s: SessionRecord; date: string }) {
  const done = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
  return (
    <section className="card in-progress">
      <h2>{s.session.name} is under way</h2>
      <p>Started {s.date < date ? `on ${formatLongDate(s.date)} ` : ""}at {timeFormat.format(new Date(s.startedAt))}. {plural(done, "set")} done so far.</p>
      {s.date < date && <p className="add-bar" role="note">{LEFT_OPEN}</p>}
      <div className="actions actions-start">
        <a className="btn btn-you btn-big" href={href("session")}>Carry on</a>
      </div>
    </section>
  );
}

function Plan({ profile, p, sessions, skipped, now, stamp, checkedIn, deloadWeek, restartSkip, kit }: {
  profile: JFDIProfile; p: Programme; sessions: SessionRecord[]; skipped: Awaited<ReturnType<typeof getSkip>>; now: Date;
  /** The time of a tap, for when a workout starts */
  stamp: () => Date;
  /** Today's check-in, if already picked */
  checkedIn: Readiness | null;
  deloadWeek: DeloadWeek | undefined;
  restartSkip: RestartSkip | undefined;
  /** The kit where they're training today: targets snap to what it can load */
  kit: Kit | undefined;
}) {
  const check = p.readiness.preset !== "off" && !!p.readiness.levels;
  const [readiness, setReadinessState] = useState<Readiness | null>(checkedIn);
  // Saved straight away, so it's on the calendar (Red too) and still there after leaving Today
  const setReadiness = (l: Readiness) => {
    setReadinessState(l);
    void setDayReadiness(db, profile.id, localDate(now), l);
  };
  const [anyway, setAnyway] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const date = localDate(now);
  const logged = sessions.map(toLogged);
  const lastDone = sessions.filter((s) => s.status === "done" && s.programme?.id === p.id).map((s) => s.date).sort().at(-1) ?? null;
  const assignment = profile.programmes.active!;
  const plan = (skip: number) => planToday({
    programme: p, assignment, sessions: logged, date, readiness: check ? readiness ?? "green" : null,
    skippedTo: skipInForce(skipped, p.id, lastDone), ignoreRest: anyway, chosen,
    deloadWeek: deloadInForce(deloadWeek, p.id, date), restartSkip: skip, ...(kit ? { kit } : {}),
  });
  // "Use next week's numbers" only applies to the block it was chosen in
  const first = plan(0);
  const blockNo = first.kind === "workout" ? first.block?.number ?? 0 : 0;
  const skip = restartSkipFor(restartSkip, p.id, blockNo);
  const t = skip ? plan(skip) : first;
  const onDemand = !!p.phases[0]?.blocks[0]?.deload?.onDemand;
  const inDeload = deloadInForce(deloadWeek, p.id, date);
  // What happens afterwards is the programme's one rule, the same as after a planned deload
  const restartWeek = inDeload
    ? afterDeload(logged, p.id, assignment.startDate, date, deloadWeek!.until, restartWeekOf(p.phases[0]?.blocks[0]?.deload))
    : null;
  // Set days: any workout in the programme can be done on any day
  const other = p.plan.mode === "setDays" ? <OtherWorkout p={p} chosen={chosen} choose={setChosen} /> : null;

  const start = async () => {
    if (t.kind !== "workout" || busy) return;
    setBusy(true);
    try {
      await startSession(db, profile, p, t, check ? readiness : null, stamp());
      go("session");
    } finally {
      setBusy(false);
    }
  };

  const place = t.kind === "workout" && t.block
    ? `Block ${t.block.number} · ${t.deload ? "Deload week" : `Week ${t.block.week}${t.block.length ? ` of ${t.block.length}` : ""}`}`
    : null;
  const heading = (
    <p className="programme-line">
      <a href={href("programme", p.id)}>{p.name}</a>{place && <span className="block-place"> · {place}</span>}
    </p>
  );

  if (t.kind === "notStarted") {
    const days = daysUntil(t.startDate, date);
    return (
      <section className="card">
        {heading}
        <h2>Starts {formatLongDate(t.startDate)}</h2>
        <p className="hint">In {plural(days, "day")}.</p>
      </section>
    );
  }
  if (t.kind === "day") {
    const what = t.day.type === "conditioning" ? t.day.activity : t.day.type === "rest" ? "Rest day" : "Nothing planned today";
    return (
      <section className="card">
        {heading}
        <h2>{what}</h2>
        {t.day.type === "conditioning" && t.day.minutes && <p>{t.day.minutes.min === t.day.minutes.max ? t.day.minutes.min : `${t.day.minutes.min} to ${t.day.minutes.max}`} minutes.</p>}
        {t.day.notes && <p className="hint">{t.day.notes}</p>}
        {other}
      </section>
    );
  }
  if (t.kind === "done") {
    const w = p.workouts.find((x) => x.id === t.workout);
    return (
      <section className="card">
        {heading}
        <h2>{w?.name ?? "Today's workout"} is done</h2>
        <p className="hint">{t.date === date ? "Done today." : `Done early, on ${formatLongDate(t.date)}.`}</p>
        <div className="actions actions-start">
          <button type="button" className="btn btn-quiet" onClick={() => setChosen(t.workout)}>Do it again</button>
        </div>
        {other}
      </section>
    );
  }
  if (t.kind === "resting") {
    const next = p.workouts.find((w) => w.id === t.next.workout);
    // Said as the day it's due, so the day you trained isn't counted as a rest day
    const due = addDays(localDate(now), t.daysLeft);
    const trainedToday = p.plan.mode === "adhoc" && t.daysLeft > (p.plan.minRestDays ?? 0);
    return (
      <section className="card">
        {heading}
        <h2>Rest day</h2>
        <p>{next?.name ?? "The next workout"} is next, {t.daysLeft === 1 ? "tomorrow" : `on ${WEEKDAY.format(new Date(`${due}T12:00:00`))}`}{trainedToday ? `, after ${plural(t.daysLeft - 1, "rest day")}` : ""}.</p>
        <div className="actions actions-start">
          <button type="button" className="btn btn-quiet" onClick={() => setAnyway(true)}>Train today anyway</button>
        </div>
      </section>
    );
  }

  return (
    <section className="card today-workout">
      {heading}
      {check && (
        <fieldset className="readiness">
          <legend>How are you today?</legend>
          <div className="readiness-options">
            {LEVELS.map((l) => {
              const level = p.readiness.levels![l];
              return (
                <label key={l} className={`readiness-option readiness-${l}`}>
                  <input type="radio" name="readiness" checked={readiness === l} onChange={() => setReadiness(l)} />
                  <span className="readiness-label">{level.label}</span>
                  <span className="readiness-desc">{level.description}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {t.kind === "noLifting" ? (
        <>
          <h2>No lifting today</h2>
          <p className="hint">The planned workout moves to next time.</p>
        </>
      ) : (
        <Preview p={p} t={t} />
      )}
      {t.kind === "workout" && (
        <div className="actions actions-start">
          <button type="button" className="btn btn-you btn-big" disabled={busy || (check && !readiness)} onClick={() => void start()}>
            Start workout
          </button>
          {p.plan.mode === "adhoc" && (
            <button type="button" className="btn btn-quiet" onClick={() => {
              const was = skipped;
              const name = t.workout.name;
              void skipWorkout(db, profile.id, p.id, t.position, stamp())
                .then(() => offerUndo(`Skipped ${name}.`, () => putBackSkip(db, profile.id, was)));
            }}>
              Skip to next workout
            </button>
          )}
        </div>
      )}
      {check && !readiness && t.kind === "workout" && <p className="hint">Choose how you are today first.</p>}
      {t.kind === "workout" && t.block?.restartFrom && (
        <div className="deload-note">
          <p>New block: starting from week {t.block.restartFrom}'s numbers of the last block. It carries on from there.</p>
          {t.block.canSkip && (
            <button type="button" className="btn btn-quiet btn-small"
              onClick={() => void setRestartSkip(db, profile.id, { programme: p.id, block: t.block!.number, skip: skip + 1 })}>
              Use week {t.block.restartFrom + 1}'s numbers
            </button>
          )}
          {skip > 0 && (
            <button type="button" className="btn btn-quiet btn-small"
              onClick={() => void setRestartSkip(db, profile.id, { programme: p.id, block: t.block!.number, skip: skip - 1 })}>
              Back to week {t.block.restartFrom - 1}'s numbers
            </button>
          )}
        </div>
      )}
      {inDeload ? (
        <div className="deload-note">
          <p>
            Deload week until {formatDayMonthShort(deloadWeek!.until)}.{" "}
            {restartWeek ? `Afterwards, each lift restarts from what you did in week ${restartWeek} of this block.` : "Afterwards, weights pick up from before it."}
          </p>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => void endDeloadWeek(db, profile.id)}>End deload</button>
        </div>
      ) : onDemand && t.kind === "workout" && !t.deload && (
        <div className="deload-note">
          <p className="hint">Plateaued or worn down? A deload week makes the next 7 days lighter.</p>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => void startDeloadWeek(db, profile.id, p.id, stamp())}>Make this a deload week</button>
        </div>
      )}
      {other}
    </section>
  );
}


function targetText(p: Programme, item: Item, j: number, next: Next | undefined): string {
  const slot = item.slots[j]!;
  const field = fieldOf(p, slot.exercise);
  const unit = { reps: "", seconds: "s", metres: "m", calories: " cal" }[field];
  const r = next?.reps ?? { min: 0, max: 0 };
  const reps = r.min === r.max ? `${r.max}${unit}` : `${r.min}-${r.max}${unit}`;
  const ex = p.exercises.find((e) => e.id === slot.exercise);
  const per = ex?.loadPer === "each" ? " each" : ex?.loadPer === "plates" ? " of plates" : "";
  const kg = next?.kg != null ? `${formatKg(next.kg)}${per} · ` : "";
  const sets = slot.sets ?? 1;
  // A heavy top set, then lighter sets: say both weights
  if (item.type === "single" && next?.kg != null && next.backoffKg !== undefined && sets > 1) {
    return `${kg}1 × ${reps}, then ${formatKg(next.backoffKg)}${per} · ${sets - 1} × ${reps}`;
  }
  return item.type === "single" ? `${kg}${slot.sets} × ${reps}` : `${kg}${reps}`;
}

function Preview({ p, t }: { p: Programme; t: Extract<TodayPlan, { kind: "workout" }> }) {
  const where = p.plan.mode === "adhoc"
    ? `${p.plan.weeks.length > 1 ? `Week ${t.position.week + 1}, ` : ""}Day ${t.position.day + 1}`
    : p.plan.weeks.length > 1 ? `Week ${t.position.week + 1}` : "";
  return (
    <>
      <h2>{t.workout.name}</h2>
      <p className="hint">
        {where}
        {t.deload && <span className="tag tag-warn">Deload week</span>}
        {t.addRir > 0 && ` Leave ${t.addRir} more reps in reserve today.`}
      </p>
      <ol className="preview">
        {t.workout.items.map((item, i) => (
          <li key={i} className={item.type === "single" ? "preview-single" : "preview-group"}>
            {item.type !== "single" && <span className="preview-group-name">{item.type === "superset" ? "Superset" : item.type === "giant" ? "Giant set" : "Finisher"} × {item.rounds}</span>}
            {item.slots.map((slot, j) => {
              const next = t.targets[`${i}.${j}`];
              const ex = p.exercises.find((e) => e.id === slot.exercise);
              return (
                <span key={j} className="preview-row">
                  <span className="preview-name">{ex?.name ?? slot.exercise}</span>
                  <span className="preview-target">{targetText(p, item, j, next)}</span>
                  {next && !t.deload && WHY[next.why] && <span className={`tag why-${next.why.split(":")[0]}`}>{WHY[next.why]}</span>}
                </span>
              );
            })}
          </li>
        ))}
      </ol>
    </>
  );
}

/** Set days: run another day's workout today, such as Tuesday's on Monday. */
function OtherWorkout({ p, chosen, choose }: { p: Programme; chosen: string | null; choose: (id: string | null) => void }) {
  return (
    <label className="field other-workout">
      <span>Do a different workout today</span>
      <select value={chosen ?? ""} onChange={(e) => choose(e.target.value || null)}>
        <option value="">{chosen ? "Back to today's plan" : "Choose a workout"}</option>
        {p.workouts.map((w) => {
          const places = placesOf(p, w.id);
          return <option key={w.id} value={w.id}>{w.name}{places.length && places.join(", ") !== w.name ? ` (${places.join(", ")})` : ""}</option>;
        })}
      </select>
    </label>
  );
}
