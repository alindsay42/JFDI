// The dashboard's Lifts view: one exercise in depth. A chart over the period (estimated max, heaviest set or
// weight lifted) with every personal best marked and the programme's blocks behind, up to 3 more lifts to
// compare, its best weight for each number of reps, and every set logged.
import { useMemo, useState } from "react";
import { blockBands, inRange, thinOut, withoutDeloads, type Range } from "../engine/dashboard.ts";
import { impliedMax, liftHistory, newBests, rankLifts, repBests, volumeSeries, type LiftSession } from "../engine/lifts.ts";
import { liftSeries, liftsLogged, setsText } from "../engine/progress.ts";
import type { Programme } from "../formats/programme.ts";
import { formatKg, formatShortDate, plural } from "../shared/format.ts";
import { library } from "../store/household.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { crownPath, monthTicks, niceTicks, remember, t, useLiftLook, useWidth } from "./chart.ts";

type Metric = "e1rm" | "heaviest" | "volume";
const METRIC_NAME: Record<Metric, string> = { e1rm: "Estimated max", heaviest: "Heaviest set", volume: "Weight lifted" };
const number = new Intl.NumberFormat("en-GB");
const dayMonthYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const MOST = 4;

const nameOf = (id: string, fallback?: string) => library.exercises.find((e) => e.id === id)?.name ?? fallback ?? id;
const familyOf = (id: string) => {
  const f = library.exercises.find((e) => e.id === id)?.family;
  return library.families.find((x) => x.id === f)?.name ?? "Your own and others";
};

interface Pt { date: string; value: number; words: string; best: boolean }
interface Line { exercise: string; name: string; colour: string; dash: string; points: Pt[] }

/** One lift's points over the period, from its whole history so a best means a best ever */
function linePoints(everything: ProgressData["sessions"], exercise: string, metric: Metric, range: Range): Pt[] {
  // Deload weeks are planned lighter, so they're left out of the line rather than dropping it for a week
  const sessions = withoutDeloads(everything);
  let all: Array<Omit<Pt, "best">>;
  if (metric === "volume") {
    const history = liftHistory(sessions, exercise);
    all = volumeSeries(history).map((p) => {
      const s = history.find((h) => h.id === p.session)!;
      return { date: p.date, value: p.value, words: `weight lifted ${number.format(p.value)} kg over ${plural(s.sets.length, "set")}` };
    });
  } else {
    all = liftSeries(sessions, exercise).flatMap((p) => {
      const value = metric === "e1rm" ? p.e1rm : p.heaviest;
      if (value === null) return [];
      const words = metric === "e1rm" ? `estimated max ${formatKg(p.e1rm!)}, from ${formatKg(p.best.kg)} × ${p.best.reps}` : `heaviest set ${formatKg(p.heaviest)} × ${p.heaviestReps}`;
      return [{ date: p.date, value, words }];
    });
  }
  const bests = newBests(all);
  return thinOut(all.map((p, i) => ({ ...p, best: bests[i]! })).filter((p) => inRange(p.date, range)), range);
}

export function Lifts({ data, range, open, selected, chosen, choose }: {
  data: ProgressData; range: Range; open: (date: string) => void; selected: string;
  chosen: string[]; choose: (lifts: string[]) => void;
}) {
  const [metric, setMetric] = useState<Metric>(() => (["e1rm", "heaviest", "volume"].find((m) => m === remember.get("jfdi-dash-lift-metric")) as Metric) ?? "e1rm");
  const pick = (m: Metric) => { setMetric(m); remember.set("jfdi-dash-lift-metric", m); };
  const look = useLiftLook(data.sessions);
  const inPeriod = useMemo(() => data.sessions.filter((s) => s.status === "done" && inRange(s.date, range)), [data.sessions, range]);
  // Every lift ever logged, those done most in the period first
  const lifts = useMemo(() => {
    const now = new Map(liftsLogged(inPeriod).map((l) => [l.exercise, l.sessions]));
    return rankLifts(data.sessions).sort((a, b) => (now.get(b.exercise) ?? 0) - (now.get(a.exercise) ?? 0));
  }, [data.sessions, inPeriod]);
  const families = useMemo(() => {
    const m = new Map<string, typeof lifts>();
    for (const l of lifts) m.set(familyOf(l.exercise), [...(m.get(familyOf(l.exercise)) ?? []), l]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [lifts]);

  const shown = chosen.filter((id) => lifts.some((l) => l.exercise === id)).slice(0, MOST);
  if (!shown.length && lifts[0]) shown.push(lifts[0].exercise);
  const main = shown[0];
  const [hover, setHover] = useState("");

  if (!main) return <section className="dash-card"><h2>Lifts</h2><p className="hint">No weighted lifts logged yet.</p></section>;

  const lines: Line[] = shown.map((id) => ({
    exercise: id, name: lifts.find((l) => l.exercise === id)!.name, ...look.get(id)!, points: linePoints(data.sessions, id, metric, range),
  }));
  const history = liftHistory(data.sessions, main);
  const periodHistory = history.filter((h) => inRange(h.date, range));
  const mainName = lines[0]!.name;
  const picker = (value: string, onChange: (id: string) => void, label: string, leaveOut: string[] = []) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {value === "" && <option value="">{label}</option>}
      {families.map(([family, ls]) => (
        <optgroup key={family} label={family}>
          {ls.filter((l) => !leaveOut.includes(l.exercise)).map((l) => <option key={l.exercise} value={l.exercise}>{l.name}</option>)}
        </optgroup>
      ))}
    </select>
  );

  return (
    <div className="dash-lifts-view">
      <section className="dash-card" aria-labelledby="lifts-heading">
        <div className="dash-card-head">
          <h2 id="lifts-heading">{shown.length > 1 ? "Lifts compared" : mainName}</h2>
          <div className="dash-switch" role="radiogroup" aria-label="The chart shows">
            {(["e1rm", "heaviest", "volume"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={metric === m} onClick={() => pick(m)}>{METRIC_NAME[m]}</button>
            ))}
          </div>
        </div>
        <div className="dash-lift-pick">
          <label className="dash-field"><span>Lift</span>{picker(main, (id) => choose([id, ...shown.slice(1).filter((x) => x !== id)]), "Lift")}</label>
          {shown.slice(1).map((id) => (
            <span key={id} className="dash-compare">
              <svg width="22" height="10" aria-hidden="true"><line x1="1" x2="21" y1="5" y2="5" stroke={look.get(id)!.colour} strokeWidth="2.5" strokeDasharray={look.get(id)!.dash} /></svg>
              {lifts.find((l) => l.exercise === id)!.name}
              <button type="button" aria-label={`Stop comparing ${lifts.find((l) => l.exercise === id)!.name}`} onClick={() => choose(shown.filter((x) => x !== id))}>×</button>
            </span>
          ))}
          {shown.length < MOST && lifts.length > shown.length && (
            <label className="dash-field"><span className="visually-hidden">Compare with</span>{picker("", (id) => choose([...shown, id]), "Compare with…", shown)}</label>
          )}
        </div>
        <p className="dash-readout" role="status">{hover || `Hover a point for its numbers, or click it to open that day. Gold rings are new bests, the crown the best of the period.${inPeriod.some((s) => s.deload) ? " Deload weeks are left out of the lines." : ""}`}</p>
        {lines.some((l) => l.points.length) ? (
          <BigChart lines={lines} metric={metric} bands={blockBands(inPeriod, range)} programme={data.programme} range={range} hover={setHover} open={open} />
        ) : <p className="hint">{periodHistory.length && inPeriod.filter((s) => s.exercises.some((e) => e.exercise === main)).every((s) => s.deload)
          ? "Only deload weeks in this period, which are left out of the lines. Its sets are listed below."
          : periodHistory.length
          ? `${plural(periodHistory.length, "session")} of ${mainName.toLowerCase()} in this period, but no ${METRIC_NAME[metric].toLowerCase()} to draw${metric === "e1rm" ? ", as it isn't done for reps" : ""}. Its sets are listed below.`
          : `No ${mainName.toLowerCase()} in this period.`}</p>}
      </section>

      <div className="dash-pair">
        <RepBests name={mainName} all={history} period={periodHistory} open={open} />
        <EverySet name={mainName} history={periodHistory} open={open} selected={selected} />
      </div>
    </div>
  );
}

// ----- The chart -----

function BigChart({ lines, metric, bands, programme, range, hover, open }: {
  lines: Line[]; metric: Metric; bands: ReturnType<typeof blockBands>; programme: Programme | null; range: Range;
  hover: (s: string) => void; open: (d: string) => void;
}) {
  const [ref, W] = useWidth(1000);
  const H = 340, L = 56, R = 190, T = 16, B = 30;
  const values = lines.flatMap((l) => l.points.map((p) => p.value));
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const lo = ticks[0]!, hi = ticks.at(-1)!;
  const t0 = t(range.from ?? lines.flatMap((l) => l.points.map((p) => p.date)).sort()[0]!), t1 = Math.max(t(range.to), t0 + 864e5);
  const x = (d: string) => L + ((t(d) - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - ((v - lo) / (hi - lo || 1)) * (H - T - B);
  const clamp = (v: number) => Math.min(W - R, Math.max(L, v));
  const unit = (v: number) => (metric === "volume" ? `${number.format(v)} kg` : formatKg(v));
  const blockName = (b: (typeof bands)[number]) =>
    (programme?.id === b.programme ? programme.phases.flatMap((p) => p.blocks).find((x) => x.id === b.block)?.name : undefined) ?? b.block;
  const ends = lines.filter((l) => l.points.length).map((l) => ({ l, y: y(l.points.at(-1)!.value) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + 16);
  return (
    <figure className="dash-big-chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${METRIC_NAME[metric]}: ${ends.map(({ l }) => `${l.name} ${unit(l.points.at(-1)!.value)}`).join(", ")}`}>
        {bands.map((b, i) => {
          const bx = clamp(x(b.from)), bw = clamp(x(b.to) + (W - L - R) / ((t1 - t0) / 864e5)) - bx;
          if (bw <= 0) return null;
          return (
            <g key={`${b.from}-${b.block}`}>
              <rect x={bx} y={T} width={bw} height={H - T - B} className={i % 2 ? "dash-band dash-band-alt" : "dash-band"} />
              {bw > 48 && <text x={bx + 5} y={T + 13} className="dash-axis">{blockName(b)}</text>}
            </g>
          );
        })}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="dash-grid" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" className="dash-axis">{number.format(v)}</text>
          </g>
        ))}
        {monthTicks(t0, t1).map((m) => (
          <text key={m.at} x={L + ((m.at - t0) / (t1 - t0)) * (W - L - R)} y={H - 9} textAnchor="middle" className="dash-axis">{m.label}</text>
        ))}
        {lines.map((l) => {
          if (!l.points.length) return null;
          const top = l.points.reduce((a, b) => (b.value > a.value ? b : a));
          return (
            <g key={l.exercise}>
              <polyline points={l.points.map((p) => `${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} fill="none" stroke={l.colour} strokeWidth="2" strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap="round" />
              {l.points.map((p) => (
                <g key={p.date} className="dash-point" onMouseEnter={() => hover(`${l.name}, ${formatShortDate(p.date)}: ${p.words}${p.best ? ", a new best" : ""}`)} onClick={() => open(p.date)}>
                  <circle cx={x(p.date)} cy={y(p.value)} r="10" className="dash-hit" />
                  {p.best && <circle cx={x(p.date)} cy={y(p.value)} r="6" className="dash-pb" />}
                  <circle cx={x(p.date)} cy={y(p.value)} r="3" fill={l.colour} className="dash-dot" />
                </g>
              ))}
              <path d={crownPath(x(top.date), y(top.value) - 3)} className="dash-crown"><title>{`Best of the period: ${unit(top.value)} on ${formatShortDate(top.date)}`}</title></path>
            </g>
          );
        })}
        {ends.map(({ l, y: ly }) => (
          <text key={l.exercise} x={W - R + 10} y={ly + 4} className="dash-end">{l.name} {unit(l.points.at(-1)!.value)}</text>
        ))}
      </svg>
    </figure>
  );
}

// ----- Best for each number of reps -----

function RepBests({ name, all, period, open }: { name: string; all: LiftSession[]; period: LiftSession[]; open: (d: string) => void }) {
  // Up to the most reps ever done at a weight
  const most = Math.max(0, ...repBests(all).filter((b) => b.kg !== null).map((b) => b.reps));
  const ever = repBests(all, most);
  const now = repBests(period, most);
  if (!most) return null;
  return (
    <section className="dash-card" aria-labelledby="reps-heading">
      <div className="dash-card-head"><h2 id="reps-heading">{name}: best for each number of reps</h2></div>
      <p className="hint">The heaviest weight lifted for at least that many reps: a set of 5 counts for 1 to 5.</p>
      <table className="dash-table dash-reps">
        <thead>
          <tr>
            <th scope="col" className="num"><span>Reps</span></th>
            <th scope="col"><span>In the period</span></th>
            <th scope="col"><span>Ever</span></th>
            <th scope="col" className="num"><span>Points to a max of</span></th>
          </tr>
        </thead>
        <tbody>
          {ever.map((b, i) => {
            const p = now[i]!;
            const fresh = p.kg !== null && p.kg === b.kg && p.date === b.date;
            const max = impliedMax(b);
            return (
              <tr key={b.reps}>
                <td className="num">{b.reps}</td>
                <td>
                  {p.kg !== null ? <button type="button" className="dash-link" onClick={() => open(p.date!)}>{formatKg(p.kg)}</button> : <span className="muted">–</span>}
                  {fresh && (
                    <svg className="dash-new" width="16" height="12" viewBox="0 0 16 12" role="img" aria-label="new best this period">
                      <title>A new best this period</title>
                      <path d={crownPath(8, 13)} className="dash-crown" />
                    </svg>
                  )}
                </td>
                <td>
                  {b.kg !== null ? <><button type="button" className="dash-link" onClick={() => open(b.date!)}>{formatKg(b.kg)}</button> <span className="muted">{dayMonthYear.format(new Date(`${b.date!}T12:00:00Z`))}</span></> : <span className="muted">–</span>}
                </td>
                <td className="num">{max !== null ? formatKg(Math.round(max * 10) / 10) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ----- Every set -----

function EverySet({ name, history, open, selected }: { name: string; history: LiftSession[]; open: (d: string) => void; selected: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? history : history.slice(0, 25);
  return (
    <section className="dash-card" aria-labelledby="sets-heading">
      <div className="dash-card-head"><h2 id="sets-heading">{name}: every set</h2><span className="muted">{plural(history.length, "session")}</span></div>
      {history.length === 0 ? <p className="hint">None in this period.</p> : (
        <ul className="dash-sets">
          {rows.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => open(h.date)} aria-pressed={selected === h.date}>
                <span className="dash-latest-date">{formatShortDate(h.date)}</span>
                <span>
                  <span className="dash-sets-text">
                    {h.sets.length ? setsText(h.sets).replace(/kg ×/g, h.loadPer === "each" ? "kg each ×" : "kg ×") : "No sets done"}
                  </span>
                  <span className="muted dash-sets-meta">
                    {h.workout}
                    {h.skipped > 0 && ` · ${plural(h.skipped, "set")} not done`}
                    {h.swappedFrom && ` · in place of ${nameOf(h.swappedFrom)}`}
                    {h.notes && ` · ${h.notes}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!all && history.length > rows.length && <button type="button" className="btn btn-quiet btn-small" onClick={() => setAll(true)}>Show all {history.length}</button>}
    </section>
  );
}
