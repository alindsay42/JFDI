// The dashboard's Compare view: two people side by side (Andrew and Diane, say), or this period against another
// (the one before, the same dates a year before, or any block trained in), on the same charts and the same scales.
import { personLabel } from "../store/profiles.ts";
import { cssVar } from "../shared/style.ts";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { otherPeriod, summary, type Summary } from "../engine/balance.ts";
import { blockBands, type Range } from "../engine/dashboard.ts";
import { rankLifts } from "../engine/lifts.ts";
import { liftSeries } from "../engine/progress.ts";
import { weekRows } from "../engine/weeks.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { formatKg, formatShortDate, plural } from "../shared/format.ts";
import { db } from "../store/db.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { monthTicks, niceTicks, t, useWidth } from "./chart.ts";
import { WeekChart } from "./WeekChart.tsx";

const number = new Intl.NumberFormat("en-GB");
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const short = (d: string) => dayMonth.format(new Date(`${d}T12:00:00Z`));
const span = (r: Range) => (r.from ? `${short(r.from)} to ${short(r.to)}` : `everything to ${short(r.to)}`);

interface Side { name: string; range: Range; sessions: ProgressData["sessions"]; days: ProgressData["days"] }

export function Compare({ profiles, profile, data, range, open, vs, setVs }: {
  profiles: JFDIProfile[]; profile: JFDIProfile; data: ProgressData; range: Range;
  open: (date: string) => void; vs: string; setVs: (vs: string) => void;
}) {
  const others = profiles.filter((p) => p.id !== profile.id);
  // The blocks trained in, to compare with one; not the one the period ends in, which it would be compared with itself
  const blocks = useMemo(() => {
    const all = blockBands(data.sessions, { from: null, to: range.to });
    const last = all.at(-1);
    const lastDone = data.sessions.filter((x) => x.status === "done" && x.date <= range.to).map((x) => x.date).sort().at(-1);
    // A block can be in more than one band (its deload week, say), so every band of that block goes
    const current = last && lastDone && last.from <= lastDone && last.to >= lastDone ? `${last.programme}/${last.block}` : null;
    return all.filter((x) => `${x.programme}/${x.block}` !== current).reverse();
  }, [data.sessions, range.to]);
  const blockName = (programme: string, block: string) =>
    (data.programme?.id === programme ? data.programme.phases.flatMap((p) => p.blocks).find((b) => b.id === block)?.name : undefined) ?? block;
  const fallback = others[0] ? `person:${others[0].id}` : range.from ? "before" : "lastYear";
  const choice = vs || fallback;
  const person = choice.startsWith("person:") ? others.find((p) => p.id === choice.slice(7)) : undefined;
  const block = choice.startsWith("block:") ? blocks.find((b) => `block:${b.block}@${b.from}` === choice) : undefined;
  const otherRange: Range | null = person ? range : block ? { from: block.from, to: block.to } : otherPeriod(range, choice === "lastYear" ? "lastYear" : "before");

  const otherData = useLiveQuery(async () => (person ? {
    sessions: await db.sessions.where("profile").equals(person.id).toArray(),
    days: await db.days.where("profile").equals(person.id).toArray(),
  } : null), [person?.id]);

  const a: Side = { name: person ? personLabel(profile, profiles) : "This period", range, sessions: data.sessions, days: data.days };
  const b: Side | null = !otherRange ? null : person
    ? (otherData ? { name: personLabel(person, profiles), range, sessions: otherData.sessions, days: otherData.days } : null)
    : { name: block ? blockName(block.programme, block.block) : choice === "lastYear" ? "A year before" : "The period before", range: otherRange, sessions: data.sessions, days: data.days };

  return (
    <div className="dash-overview" style={person ? cssVar("--other", person.colour) : undefined}>
      <section className="dash-card" aria-labelledby="compare-heading">
        <div className="dash-card-head">
          <h2 id="compare-heading">Compare</h2>
          <label className="dash-field">
            <span>{profile.name}{person ? "" : `, ${span(range)},`} with</span>
            <select value={choice} onChange={(e) => setVs(e.target.value)}>
              {others.length > 0 && <optgroup label="Another person, same dates">
                {others.map((p) => <option key={p.id} value={`person:${p.id}`}>{personLabel(p, profiles)}</option>)}
              </optgroup>}
              <optgroup label={`${profile.name}, another time`}>
                {range.from && <option value="before">The period before</option>}
                <option value="lastYear">The same dates a year before</option>
                {blocks.map((x) => <option key={`${x.block}@${x.from}`} value={`block:${x.block}@${x.from}`}>{blockName(x.programme, x.block)}, {short(x.from)} to {short(x.to)}</option>)}
              </optgroup>
            </select>
          </label>
        </div>
        {!b ? <p className="hint">{otherRange ? "Loading…" : "All time has no period before it: pick another to compare with."}</p> : <Sides a={a} b={b} people={!!person} open={open} />}
      </section>
    </div>
  );
}

function Sides({ a, b, people, open }: { a: Side; b: Side; people: boolean; open: (d: string) => void }) {
  // The lifts each did most, together
  const top = (s: Side) => rankLifts(s.sessions.filter((x) => x.status === "done" && x.date >= (s.range.from ?? "") && x.date <= s.range.to))
    .filter((l) => l.estimated).slice(0, 4);
  const lifts = [...new Map([...top(a), ...top(b)].map((l) => [l.exercise, l.name])).entries()].slice(0, 6);
  const sa = summary(a.sessions, a.days, a.range, lifts.map(([ex]) => ex));
  const sb = summary(b.sessions, b.days, b.range, lifts.map(([ex]) => ex));
  const wa = weekRows(a.sessions, a.days, a.range, null), wb = weekRows(b.sessions, b.days, b.range, null);
  const max = Math.max(1, ...wa.map((w) => w.done), ...wb.map((w) => w.done));
  const [hover, setHover] = useState({ a: "", b: "", lift: "" });
  const [lift, setLift] = useState<string>("");
  const shownLift = lifts.some(([ex]) => ex === lift) ? lift : lifts[0]?.[0] ?? "";

  const rows: Array<[string, (s: Summary) => number | null, (v: number) => string]> = [
    ["Workouts", (s) => s.done, (v) => String(v)],
    ["A week", (s) => s.perWeek, (v) => String(v)],
    ["Weight lifted", (s) => s.volumeKg, (v) => `${number.format(v)} kg`],
    ["Green days", (s) => s.levels.green, (v) => String(v)],
    ["Amber days", (s) => s.levels.amber, (v) => String(v)],
    ["Red days", (s) => s.levels.red, (v) => String(v)],
    ...lifts.map(([ex, name]) => [`${name}, best estimated max`, (s: Summary) => s.lifts[ex] ?? null, (v: number) => formatKg(v)] as [string, (s: Summary) => number | null, (v: number) => string]),
  ];
  const diff = (x: number | null, y: number | null, f: (v: number) => string) => {
    if (x === null || y === null || x === y) return x === y && x !== null ? "same" : "";
    const d = Math.round((x - y) * 10) / 10;
    // A percentage against almost nothing (+1000%) says little, so it's left out above four times as much
    return `${d > 0 ? "+" : "−"}${f(Math.abs(d))}${y && x <= y * 4 ? ` (${d > 0 ? "+" : "−"}${Math.abs(Math.round((d / y) * 100))}%)` : ""}`;
  };

  return (
    <>
      <table className="dash-table dash-compare-table">
        <thead>
          <tr>
            <th scope="col"><span /></th>
            <th scope="col" className="num"><span className="dash-side-a">{a.name}<small>{span(a.range)}</small></span></th>
            <th scope="col" className="num"><span className="dash-side-b">{b.name}<small>{span(b.range)}</small></span></th>
            <th scope="col" className="num"><span>{people ? `${a.name} against ${b.name}` : "Change since"}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, get, f]) => {
            const x = get(sa), y = get(sb);
            return (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="num">{x === null ? "–" : f(x)}</td>
                <td className="num">{y === null ? "–" : f(y)}</td>
                <td className="num muted">{diff(x, y, f)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3 className="dash-sub-head">Workouts each week</h3>
      <div className="dash-pair">
        {([[a, wa, "a"], [b, wb, "b"]] as const).map(([side, weeks, k]) => (
          <div key={k}>
            <p className="dash-readout" role="status">{hover[k] || `${side.name}: ${plural(weeks.reduce((t2, w) => t2 + w.done, 0), "workout")}. Hover a week.`}</p>
            <WeekChart
              rows={weeks}
              series={[{ key: "done", name: "Workouts", colour: k === "a" ? "var(--you)" : "var(--other, var(--muted))" }]}
              label={`${side.name}: workouts each week`}
              describe={(w) => `${side.name}, week beginning ${formatShortDate(w.week)}: ${plural(w.done, "workout")}`}
              hover={(s) => setHover((h) => ({ ...h, [k]: s }))}
              max={max}
              height={130}
            />
          </div>
        ))}
      </div>

      {lifts.length > 0 && (
        <>
          <div className="dash-card-head dash-compare-lift">
            <h3 className="dash-sub-head">One lift, estimated max</h3>
            <select aria-label="Lift to compare" value={shownLift} onChange={(e) => setLift(e.target.value)}>
              {lifts.map(([ex, name]) => <option key={ex} value={ex}>{name}</option>)}
            </select>
          </div>
          <p className="dash-readout" role="status">{hover.lift || ((people ? "Both over the same dates. Hover a point; click it to open the day." : "Lined up from the first day of each. Hover a point; click it to open the day.") + (a.sessions.some((s) => s.deload) || b.sessions.some((s) => s.deload) ? " Deload weeks are left out." : ""))}</p>
          <Overlay a={a} b={b} exercise={shownLift} people={people} hover={(s) => setHover((h) => ({ ...h, lift: s }))} open={open} />
        </>
      )}
    </>
  );
}

/** Both sides' estimated max for one lift on one chart: over the same dates for two people, or from each start for two periods */
function Overlay({ a, b, exercise, people, hover, open }: {
  a: Side; b: Side; exercise: string; people: boolean; hover: (s: string) => void; open: (d: string) => void;
}) {
  const [ref, W] = useWidth(1000);
  const H = 260, L = 52, R = 140, T = 12, B = 28;
  const pts = (s: Side) => liftSeries(s.sessions.filter((x) => x.status === "done" && !x.deload && x.date >= (s.range.from ?? "") && x.date <= s.range.to), exercise)
    .flatMap((p) => (p.e1rm === null ? [] : [{ date: p.date, value: p.e1rm, best: p.best }]));
  const lines = [{ side: a, cls: "dash-overlay-a", points: pts(a) }, { side: b, cls: "dash-overlay-b", points: pts(b) }];
  const all = lines.flatMap((l) => l.points);
  if (!all.length) {
    // Done only in deload weeks, which the line leaves out: say so rather than that it wasn't done
    const deloadOnly = [a, b].some((s) => s.sessions.some((x) => x.status === "done" && x.deload && x.date >= (s.range.from ?? "") && x.date <= s.range.to && x.exercises.some((e) => e.exercise === exercise)));
    return <p className="hint">{deloadOnly ? "Only deload weeks in this period for this lift, which are left out of the lines." : "Neither has this lift in the period."}</p>;
  }
  const start = (s: Side) => t(s.range.from ?? lines.find((l) => l.side === s)!.points[0]?.date ?? s.range.to);
  // Two people share the dates; two periods line up from each one's first day
  const pos = (s: Side, d: string) => (people ? t(d) : t(d) - start(s));
  const lo0 = people ? Math.min(start(a), start(b)) : 0;
  const hi0 = Math.max(people ? t(a.range.to) : t(a.range.to) - start(a), people ? 0 : t(b.range.to) - start(b), lo0 + 864e5);
  const ticks = niceTicks(Math.min(...all.map((p) => p.value)), Math.max(...all.map((p) => p.value)));
  const x = (v: number) => L + ((v - lo0) / (hi0 - lo0)) * (W - L - R);
  const y = (v: number) => H - B - ((v - ticks[0]!) / (ticks.at(-1)! - ticks[0]! || 1)) * (H - T - B);
  const weekTicks = people ? [] : Array.from({ length: Math.floor(hi0 / (7 * 864e5 * 4)) + 1 }, (_, i) => i * 4);
  return (
    <figure className="dash-big-chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Estimated max: ${lines.map((l) => `${l.side.name} ${l.points.length ? formatKg(l.points.at(-1)!.value) : "none"}`).join(", ")}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="dash-grid" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" className="dash-axis">{v}</text>
          </g>
        ))}
        {people
          ? monthTicks(lo0, hi0).map((m) => <text key={m.at} x={x(m.at)} y={H - 9} textAnchor="middle" className="dash-axis">{m.label}</text>)
          : weekTicks.map((w) => <text key={w} x={x(w * 7 * 864e5)} y={H - 9} textAnchor="middle" className="dash-axis">Week {w + 1}</text>)}
        {lines.map((l) => l.points.length > 0 && (
          <g key={l.cls}>
            <polyline points={l.points.map((p) => `${x(pos(l.side, p.date)).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} className={l.cls} />
            {l.points.map((p) => (
              <g key={p.date} className="dash-point" onMouseEnter={() => hover(`${l.side.name}, ${formatShortDate(p.date)}: estimated max ${formatKg(p.value)}, from ${formatKg(p.best.kg)} × ${p.best.reps}`)} onClick={() => open(p.date)}>
                <circle cx={x(pos(l.side, p.date))} cy={y(p.value)} r="9" className="dash-hit" />
                <circle cx={x(pos(l.side, p.date))} cy={y(p.value)} r="3" className={`dash-dot ${l.cls}-dot`} />
              </g>
            ))}
            <text x={W - R + 10} y={y(l.points.at(-1)!.value) + 4} className="dash-end">{l.side.name} {formatKg(l.points.at(-1)!.value)}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
