// The dashboard's first view: how training's going over the chosen period, at a glance.
import { useMemo } from "react";
import { headline, inRange, sessionRows, type Range } from "../engine/dashboard.ts";
import { bodyweightView } from "../engine/progress.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { formatDayMonth, formatKg, formatShortDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { Calendar } from "./Calendar.tsx";
import { Strength } from "./Strength.tsx";

const LEVEL: Record<string, string> = { green: "Green", amber: "Amber", red: "Red" };
const number = new Intl.NumberFormat("en-GB");

export function Overview({ profile, data, range, today, open, selected, showSessions, showLift }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string;
  open: (date: string) => void; selected: string; showSessions: () => void; showLift: (exercise: string) => void;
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
    <div className="dash-overview dash-two">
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
            {h.fewBefore ? "Too little in the period before to compare"
              : h.volumeChange === null ? "Kilos times reps, every set done"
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

      <Calendar data={data} range={range} today={today} open={open} selected={selected} />

      <Strength profileId={profile.id} data={data} sessions={inPeriod} range={range} open={open} showLift={showLift} />

      <section className="dash-card dash-half" aria-labelledby="latest-heading">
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
