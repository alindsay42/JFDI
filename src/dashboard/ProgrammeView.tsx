// The dashboard's Programme view: sticking to the plan, short term and long. The programme's phases (the
// macrocycle's stages) and blocks (mesocycles) on one timeline with deload weeks marked, workouts done against
// planned week by week (microcycles), and a row per block with how the main lifts moved in it.
import { useMemo, useState } from "react";
import { blockBands, type Range } from "../engine/dashboard.ts";
import { liftsLogged } from "../engine/progress.ts";
import { blockRows, weekRows, type WeekRow } from "../engine/weeks.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import type { Programme } from "../formats/programme.ts";
import { formatKg, formatLongDate, formatShortDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { t, useLiftLook, useWidth } from "./chart.ts";
import { WeekChart } from "./WeekChart.tsx";

const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const short = (d: string) => dayMonth.format(new Date(`${d}T12:00:00Z`));

const phaseName = (p: Programme | null, id: string | null) => (id && p?.phases.find((x) => x.id === id)?.name) ?? id ?? "";
const blockName = (p: Programme | null, id: string) => p?.phases.flatMap((x) => x.blocks).find((b) => b.id === id)?.name ?? id;

export function ProgrammeView({ profile, data, range, today, open }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string; open: (date: string) => void;
}) {
  const active = profile.programmes.active;
  const programme = data.programme;
  const look = useLiftLook(data.sessions);
  const inPeriod = useMemo(() => data.sessions.filter((s) => s.status === "done" && s.date >= (range.from ?? "") && s.date <= range.to), [data.sessions, range]);
  const rows = useMemo(
    () => weekRows(data.sessions, data.days, range, programme && active ? { plan: programme.plan, startDate: active.startDate } : null),
    [data, range, programme, active],
  );
  const mainLifts = useMemo(() => liftsLogged(inPeriod).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)).slice(0, 4), [inPeriod]);
  const blocks = useMemo(() => blockRows(data.sessions, range, mainLifts.map((l) => l.exercise)), [data.sessions, range, mainLifts]);
  const [hover, setHover] = useState("");
  const done = rows.reduce((t, r) => t + r.done, 0);
  const planned = rows.reduce((t, r) => t + (r.planned ?? 0), 0);

  return (
    <div className="dash-overview">
      <section className="dash-card" aria-labelledby="prog-heading">
        <div className="dash-card-head">
          <h2 id="prog-heading">{programme && active ? programme.name : "No programme on the go"}</h2>
          {programme && active && <span className="muted">Started {formatShortDate(active.startDate)}</span>}
        </div>
        <Timeline sessions={inPeriod} rows={rows} range={range} today={today} programme={programme} hover={setHover} />
        <p className="dash-readout" role="status">{hover || "Phases are the programme's stages, blocks its mesocycles. Hover a week for what was done."}</p>
        <h3 className="dash-sub-head">Workouts, week by week</h3>
        <p className="muted dash-sub">
          {plural(done, "workout")} done{planned ? ` of ${planned} planned (${Math.round((done / planned) * 100)}%)` : `, ${Math.round((done / Math.max(1, rows.length)) * 10) / 10} a week`}.
          {planned ? " The outline is what was planned; a bar over it is a week with extra." : " This programme's workouts are done in order rather than on set days, so there's no number planned each week."}
        </p>
        <ul className="dash-legend" aria-label="Key">
          <li><span className="dash-cell dash-done" /> Done</li>
          {planned > 0 && <li><span className="dash-cell dash-planned" /> Planned</li>}
        </ul>
        <WeekChart
          rows={rows}
          series={[{ key: "done", name: "Done", colour: "var(--you)" }]}
          target={planned ? "planned" : undefined}
          label={`Workouts by week: ${done} done${planned ? ` of ${planned} planned` : ""}`}
          describe={(r) => describeWeek(r)}
          hover={setHover}
          height={170}
        />
      </section>

      <section className="dash-card" aria-labelledby="blocks-heading">
        <div className="dash-card-head"><h2 id="blocks-heading">Block by block</h2></div>
        {blocks.length === 0 ? <p className="hint">No sessions in a programme block in this period.</p> : (
          <div className="dash-table-wrap">
            <table className="dash-table dash-blocks">
              <thead>
                <tr>
                  <th scope="col"><span>Phase</span></th>
                  <th scope="col"><span>Block</span></th>
                  <th scope="col"><span>Dates</span></th>
                  <th scope="col" className="num"><span>Workouts</span></th>
                  {mainLifts.map((l) => (
                    <th key={l.exercise} scope="col" className="num">
                      <span>
                        <svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" stroke={look.get(l.exercise)?.colour} strokeWidth="2.5" strokeDasharray={look.get(l.exercise)?.dash} /></svg>{" "}
                        {l.name}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {blocks.map((b) => (
                  <tr key={`${b.from}-${b.block}`} onClick={() => open(b.from)}>
                    <td>{phaseName(programme?.id === b.programme ? programme : null, b.phase)}</td>
                    <td><strong>{blockName(programme?.id === b.programme ? programme : null, b.block)}</strong></td>
                    <td>{short(b.from)} to {short(b.to)}</td>
                    <td className="num">
                      {b.sessions}
                      {(b.deloadSessions > 0 || b.endedEarly > 0) && (
                        <span className="muted dash-block-note">{[b.deloadSessions && `${b.deloadSessions} deload`, b.endedEarly && `${b.endedEarly} ended early`].filter(Boolean).join(", ")}</span>
                      )}
                    </td>
                    {b.lifts.map((l) => (
                      <td key={l.exercise} className="num">
                        {l.start !== null && l.end !== null ? (
                          <>
                            {formatKg(l.end)}
                            <span className={`dash-block-note ${l.end > l.start ? "is-up" : l.end < l.start ? "is-down" : "muted"}`} title={`From ${formatKg(l.start)} at the start of the block`}>
                              {l.end === l.start ? "no change" : `${l.end > l.start ? "+" : "−"}${formatKg(Math.round(Math.abs(l.end - l.start) * 10) / 10)}`}
                            </span>
                          </>
                        ) : <span className="muted">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">Each lift's estimated max at the block's last session that wasn't a deload, and how far it moved from the first (hover it for where it started).</p>
      </section>
    </div>
  );
}

const describeWeek = (r: WeekRow) => [
  `Week beginning ${formatLongDate(r.week)}: ${plural(r.done, "workout")}${r.planned !== null ? ` of ${r.planned} planned` : ""}`,
  r.deload ? "deload" : "",
  r.endedEarly ? `${r.endedEarly} ended early` : "",
  r.swaps ? `${plural(r.swaps, "workout")} with swaps` : "",
].filter(Boolean).join(" · ");

// ----- The timeline: phases over blocks over weeks -----

function Timeline({ sessions, rows, range, today, programme, hover }: {
  sessions: ProgressData["sessions"]; rows: WeekRow[]; range: Range; today: string; programme: Programme | null; hover: (s: string) => void;
}) {
  const [ref, W] = useWidth(1000);
  const bands = blockBands(sessions, range);
  if (!bands.length) return null;
  // Phases: runs of blocks in the same phase
  const phases: Array<{ id: string | null; from: string; to: string; programme: string }> = [];
  for (const b of bands) {
    const last = phases.at(-1);
    if (last && last.id === b.phase && last.programme === b.programme) last.to = b.to;
    else phases.push({ id: b.phase, from: b.from, to: b.to, programme: b.programme });
  }
  const L = 70, R = 12, rowH = 30, gap = 6;
  const H = 3 * rowH + 2 * gap + 26;
  const t0 = t(rows[0]!.week), t1 = t(rows.at(-1)!.week) + 7 * 864e5;
  const x = (d: string) => L + ((t(d) - t0) / (t1 - t0)) * (W - L - R);
  const end = (d: string) => x(d) + (W - L - R) / ((t1 - t0) / 864e5);
  const p = (id: string) => (programme?.id === id ? programme : null);
  const band = (from: string, to: string, yy: number, words: string, cls: string, key: string, onHover: string) => {
    const bx = x(from), bw = Math.max(2, end(to) - bx);
    return (
      <g key={key} onMouseEnter={() => hover(onHover)}>
        <rect x={bx + 1} y={yy} width={bw - 2} height={rowH} rx="4" className={cls} />
        {bw > words.length * 7 + 12 && <text x={bx + 8} y={yy + rowH / 2 + 4} className="dash-band-label">{words}</text>}
      </g>
    );
  };
  const weekW = (W - L - R) / rows.length;
  return (
    <figure className="dash-big-chart dash-timeline" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Timeline: ${phases.length} phases, ${bands.length} blocks`}>
        <text x="0" y={rowH / 2 + 4} className="dash-axis">Phases</text>
        <text x="0" y={rowH + gap + rowH / 2 + 4} className="dash-axis">Blocks</text>
        <text x="0" y={2 * (rowH + gap) + rowH / 2 + 4} className="dash-axis">Weeks</text>
        {phases.map((ph, i) => band(ph.from, ph.to, 0, phaseName(p(ph.programme), ph.id) || "No phase", i % 2 ? "dash-tl-phase dash-tl-alt" : "dash-tl-phase", `p${ph.from}`,
          `Phase: ${phaseName(p(ph.programme), ph.id) || "no phase"}, ${formatShortDate(ph.from)} to ${formatShortDate(ph.to)}`))}
        {bands.map((b, i) => band(b.from, b.to, rowH + gap, blockName(p(b.programme), b.block), i % 2 ? "dash-tl-block dash-tl-alt" : "dash-tl-block", `b${b.from}`,
          `${blockName(p(b.programme), b.block)}, ${formatShortDate(b.from)} to ${formatShortDate(b.to)}`))}
        {rows.map((r, i) => (
          <g key={r.week} onMouseEnter={() => hover(describeWeek(r))}>
            <rect x={L + i * weekW + 0.5} y={2 * (rowH + gap)} width={Math.max(1, weekW - 1)} height={rowH} rx="2"
              className={r.deload ? "dash-tl-week is-deload" : r.done ? "dash-tl-week is-done" : "dash-tl-week"} />
            {(i === 0 || r.week.slice(0, 7) !== rows[i - 1]!.week.slice(0, 7)) && (
              <text x={L + i * weekW} y={H - 6} className="dash-axis">{month.format(new Date(`${r.week}T12:00:00Z`))}</text>
            )}
          </g>
        ))}
        {t(today) >= t0 && t(today) <= t1 && <line x1={x(today)} x2={x(today)} y1={0} y2={3 * rowH + 2 * gap} className="dash-today" />}
      </svg>
      <ul className="dash-legend" aria-label="Key">
        <li><span className="dash-cell dash-tl-week is-done" /> Week with a workout</li>
        <li><span className="dash-cell dash-tl-week is-deload" /> Deload week</li>
        <li><span className="dash-cell dash-tl-week" /> No workouts</li>
      </ul>
    </figure>
  );
}
