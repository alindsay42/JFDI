// The dashboard's first view: how training's going over the chosen period, at a glance.
import { useMemo } from "react";
import { headline, inRange, sessionRows, type Range } from "../engine/dashboard.ts";
import { bodyweightView, calendarWeeks, liftSeries, liftsLogged, type LiftPoint } from "../engine/progress.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { formatDayMonth, formatKg, formatLongDate, formatShortDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";

const LEVEL: Record<string, string> = { green: "Green", amber: "Amber", red: "Red" };
const number = new Intl.NumberFormat("en-GB");
const month = new Intl.DateTimeFormat("en-GB", { month: "short" });

export function Overview({ profile, data, range, today, open, selected, showSessions }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string;
  open: (date: string) => void; selected: string; showSessions: () => void;
}) {
  const active = profile.programmes.active;
  const h = headline(data.sessions, data.days, range, data.programme && active ? { plan: data.programme.plan, startDate: active.startDate } : null);
  const rows = sessionRows(data.sessions, range);
  const inPeriod = useMemo(() => data.sessions.filter((s) => s.status === "done" && inRange(s.date, range)), [data.sessions, range]);

  // Where they are in the programme: their latest session on it
  const latest = active && data.programme
    ? data.sessions.filter((s) => s.status === "done" && s.programme?.id === active.programme).sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined;
  const phase = data.programme?.phases.find((p) => p.id === latest?.programme?.phase);
  const block = phase?.blocks.find((b) => b.id === latest?.programme?.block);

  // Bodyweight over the period, and the next goal
  const weighIns = data.weighIns.filter((w) => inRange(w.date, range));
  const lastWeigh = weighIns.at(-1);
  const change = lastWeigh && weighIns.length > 1 ? Math.round((lastWeigh.kg - weighIns[0]!.kg) * 10) / 10 : null;
  const next = bodyweightView(data.weighIns, profile.bodyweight, today).next;

  return (
    <div className="dash-overview">
      <p className="dash-where">
        {data.programme && active
          ? <>{data.programme.name}{phase && <> · {phase.name}</>}{block && <> · {block.name}</>}{latest?.programme?.week && <> · Week {latest.programme.week}</>}</>
          : "No programme on the go"}
      </p>

      <section className="dash-tiles" aria-label="Headline numbers">
        <div className="dash-tile">
          <h2>Workouts</h2>
          <p className="dash-big">{h.done}</p>
          <p className="muted">{h.planned !== null ? `of ${h.planned} planned` : `${h.perWeek} a week`}</p>
        </div>
        <div className="dash-tile">
          <h2>Weight lifted</h2>
          <p className="dash-big">{number.format(h.volumeKg)}<span className="dash-unit"> kg</span></p>
          <p className="muted">
            {h.volumeChange === null ? "Kilos times reps, every set done"
              : h.volumeChange === 0 ? "The same as the period before"
              : `${h.volumeChange > 0 ? "Up" : "Down"} ${Math.abs(h.volumeChange)}% on the period before`}
          </p>
        </div>
        <div className="dash-tile">
          <h2>Bodyweight</h2>
          <p className="dash-big">{lastWeigh ? <>{formatKg(lastWeigh.kg).replace(/kg$/, "")}<span className="dash-unit"> kg</span></> : "–"}</p>
          <p className="muted">
            {change !== null ? `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)} kg over the period` : lastWeigh ? `On ${formatShortDate(lastWeigh.date)}` : "No weigh-ins in this period"}
            {next && !next.reached && <><br />Next goal {formatKg(next.goal.kg)} by {formatDayMonth(next.goal.by)}</>}
          </p>
        </div>
        <div className="dash-tile">
          <h2>Check-ins</h2>
          <ul className="dash-levels">
            {(["green", "amber", "red"] as const).map((l) => (
              <li key={l}><span className={`dot dot-${l}`} aria-hidden="true" /> <strong>{h.levels[l]}</strong> {LEVEL[l]}</li>
            ))}
          </ul>
        </div>
      </section>

      <YearCalendar data={data} range={range} today={today} open={open} selected={selected} />

      <Strength sessions={inPeriod} range={range} open={open} />

      <section className="dash-card" aria-labelledby="latest-heading">
        <div className="dash-card-head">
          <h2 id="latest-heading">Latest sessions</h2>
          {rows.length > 10 && <button type="button" className="btn btn-quiet btn-small" onClick={showSessions}>All {rows.length}</button>}
        </div>
        {rows.length === 0 ? <p className="hint">No sessions in this period.</p> : (
          <ul className="dash-latest">
            {rows.slice(0, 10).map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => open(r.date)} aria-pressed={selected === r.date}>
                  <span className="dash-latest-date">{formatShortDate(r.date)}</span>
                  <span>{r.workout}{r.subtitle && <span className="muted"> · {r.subtitle}</span>}</span>
                  <span className="muted">{plural(r.setsDone, "set")} · {number.format(r.volumeKg)} kg</span>
                  {r.readiness ? <span className={`dot dot-${r.readiness}`} title={`${LEVEL[r.readiness]} day`} /> : <span />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ----- A year of days, coloured by check-in -----

function YearCalendar({ data, range, today, open, selected }: {
  data: ProgressData; range: Range; today: string; open: (date: string) => void; selected: string;
}) {
  const weeks = calendarWeeks(today, 53);
  const info = useMemo(() => {
    const m = new Map<string, { level?: string; workouts: string[]; walk: boolean }>();
    const get = (d: string) => m.get(d) ?? (m.set(d, { workouts: [], walk: false }), m.get(d)!);
    for (const s of data.sessions) {
      if (s.status !== "done") continue;
      const x = get(s.date);
      x.workouts.push(s.session.name);
      if (s.readiness) x.level ??= s.readiness;
    }
    for (const d of data.days) {
      const x = get(d.date);
      if (d.readiness) x.level = d.readiness;
      if (d.activities?.length) x.walk = true;
    }
    return m;
  }, [data.sessions, data.days]);

  return (
    <section className="dash-card" aria-labelledby="year-heading">
      <div className="dash-card-head">
        <h2 id="year-heading">The last year</h2>
        <ul className="dash-legend" aria-label="Key">
          <li><span className="dash-cell lv-green" /> Green</li>
          <li><span className="dash-cell lv-amber" /> Amber</li>
          <li><span className="dash-cell lv-red" /> Red</li>
          <li><span className="dash-cell" /> No check-in</li>
          <li><span className="dash-cell has-workout" /> Workout</li>
          <li><span className="dash-cell has-walk" /> Walk</li>
        </ul>
      </div>
      <div className="dash-year">
        <div className="dash-months" aria-hidden="true">
          {weeks.map((w, i) => {
            const m = w[0]!.slice(0, 7);
            return <span key={w[0]}>{i === 0 || m !== weeks[i - 1]![0]!.slice(0, 7) ? month.format(new Date(`${w[0]}T12:00:00`)) : ""}</span>;
          })}
        </div>
        <div className="dash-days" aria-hidden="true"><span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span>Sun</span></div>
        <div className="dash-grid">
          {weeks.flat().map((d) => {
            const x = info.get(d);
            const future = d > today;
            const words = [formatLongDate(d), x?.level ? `${LEVEL[x.level]} day` : "", ...(x?.workouts ?? []), x?.walk ? "Walk" : ""].filter(Boolean).join(", ");
            return (
              <button
                key={d}
                type="button"
                className={[
                  "dash-cell", x?.level ? `lv-${x.level}` : "", x?.workouts.length ? "has-workout" : x?.walk ? "has-walk" : "",
                  inRange(d, range) ? "" : "is-out", future ? "is-future" : "", d === today ? "is-today" : "",
                ].join(" ")}
                disabled={future}
                title={words}
                aria-label={words}
                aria-pressed={selected === d}
                onClick={() => open(d)}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ----- Strength: the main lifts over the period -----

function Strength({ sessions, range, open }: { sessions: ProgressData["sessions"]; range: Range; open: (date: string) => void }) {
  const lifts = liftsLogged(sessions).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)).slice(0, 4);
  return (
    <section className="dash-card" aria-labelledby="strength-heading">
      <div className="dash-card-head">
        <h2 id="strength-heading">Strength</h2>
        <ul className="dash-legend" aria-label="Key">
          <li><span className="dash-key-line" /> Estimated max</li>
          <li><span className="dash-key-line is-dashed" /> Heaviest set</li>
        </ul>
      </div>
      {lifts.length === 0 ? <p className="hint">No weighted lifts in this period.</p> : (
        <div className="dash-lifts">
          {lifts.map((l) => <LiftCard key={l.exercise} name={l.name} points={liftSeries(sessions, l.exercise)} range={range} open={open} />)}
        </div>
      )}
    </section>
  );
}

const W = 320, H = 96, PAD = 8;

function LiftCard({ name, points, range, open }: { name: string; points: LiftPoint[]; range: Range; open: (date: string) => void }) {
  const est = points.filter((p) => p.e1rm !== null);
  const first = est[0], last = est.at(-1);
  const gain = first && last && first !== last ? Math.round((last.e1rm! - first.e1rm!) * 10) / 10 : null;
  // Every lift's chart runs over the same dates, so they line up
  const t0 = Date.parse(range.from ?? points[0]!.date), t1 = Math.max(Date.parse(range.to), t0 + 864e5);
  const values = points.flatMap((p) => [p.heaviest, ...(p.e1rm !== null ? [p.e1rm] : [])]);
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const x = (d: string) => PAD + ((Date.parse(d) - t0) / (t1 - t0)) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - 2 * PAD);
  const line = (ps: Array<{ date: string; v: number }>) => ps.map((p) => `${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  return (
    <figure className="dash-lift">
      <figcaption>
        <strong>{name}</strong>
        <span className="muted">
          {last ? `Estimated max ${formatKg(last.e1rm!)}` : `Heaviest ${formatKg(points.at(-1)!.heaviest)}`}
          {gain !== null && ` · ${gain > 0 ? "+" : gain < 0 ? "−" : ""}${formatKg(Math.abs(gain))} over the period`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${points.length} sessions`}>
        <polyline points={line(points.map((p) => ({ date: p.date, v: p.heaviest })))} className="dash-heaviest" />
        <polyline points={line(est.map((p) => ({ date: p.date, v: p.e1rm! })))} className="dash-est" />
        {points.map((p) => (
          <g key={p.session} className="dash-point" onClick={() => open(p.date)}>
            <title>{`${formatShortDate(p.date)}: best ${formatKg(p.best.kg)} × ${p.best.reps}${p.e1rm !== null ? `, estimated max ${formatKg(p.e1rm)}` : ""}, heaviest ${formatKg(p.heaviest)}`}</title>
            <circle cx={x(p.date)} cy={y(p.e1rm ?? p.heaviest)} r="10" className="dash-hit" />
            <circle cx={x(p.date)} cy={y(p.e1rm ?? p.heaviest)} r="3.5" className="dash-dot" />
          </g>
        ))}
      </svg>
    </figure>
  );
}
