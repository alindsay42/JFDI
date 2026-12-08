// Strength on the dashboard: one switch for every chart (estimated max or heaviest set), tick boxes for the
// lifts to show, every chosen lift on one chart as its change since the start of the period, and a chart per
// lift below with its scale, the programme's blocks shaded behind, and a crown on the best session.
import { useEffect, useMemo, useRef, useState } from "react";
import { blockBands, percentChange, thinOut, type Range } from "../engine/dashboard.ts";
import { liftSeries, liftsLogged, type LiftPoint } from "../engine/progress.ts";
import type { Programme } from "../formats/programme.ts";
import { formatKg, formatShortDate } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";

type Metric = "e1rm" | "heaviest";
const METRIC_NAME: Record<Metric, string> = { e1rm: "Estimated max", heaviest: "Heaviest set" };
/** Line patterns, so lifts are told apart without relying on colour */
const DASHES = ["", "7 4", "2 3", "10 3 2 3", "1 4", "6 2", "4 2 1 2", "12 4"];

// What this PC remembers between visits: the measure, and each person's lifts
const store = {
  get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private window: not kept */ } },
};

interface Point { date: string; value: number; p: LiftPoint }
const pointsFor = (series: LiftPoint[], metric: Metric): Point[] =>
  series.flatMap((p) => { const value = metric === "e1rm" ? p.e1rm : p.heaviest; return value === null ? [] : [{ date: p.date, value, p }]; });

const describe = (metric: Metric, p: LiftPoint) => metric === "e1rm"
  ? `estimated max ${formatKg(p.e1rm!)}, from ${formatKg(p.best.kg)} × ${p.best.reps}`
  : `heaviest set ${formatKg(p.heaviest)} × ${p.heaviestReps}`;

const t = (d: string) => Date.parse(`${d}T12:00:00Z`);
const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/** A label at the 1st of each month in the period (every other month over a year) */
function monthTicks(t0: number, t1: number): Array<{ at: number; label: string }> {
  const ticks: Array<{ at: number; label: string }> = [];
  const d = new Date(t0);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const step = t1 - t0 > 400 * 864e5 ? 3 : t1 - t0 > 200 * 864e5 ? 2 : 1;
  for (; d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + step)) ticks.push({ at: d.getTime(), label: month.format(d) });
  return ticks;
}

export function Strength({ profileId, data, sessions, range, open }: {
  profileId: string; data: ProgressData; sessions: ProgressData["sessions"]; range: Range; open: (date: string) => void;
}) {
  const [metric, setMetric] = useState<Metric>(() => (store.get("jfdi-dash-metric") === "heaviest" ? "heaviest" : "e1rm"));
  const lifts = useMemo(() => liftsLogged(sessions).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)), [sessions]);
  // Each lift keeps its colour and line whatever the period: by its place among everything this person has
  // lifted, most done first, so the main lifts get the 8 distinct colours
  const look = useMemo(() => {
    const all = liftsLogged(data.sessions).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
    return new Map(all.map((l, i) => [l.exercise, { colour: `var(--series-${(i % 8) + 1})`, dash: DASHES[i % 8]! }]));
  }, [data.sessions]);

  const key = `jfdi-dash-lifts-${profileId}`;
  const [saved, setSaved] = useState<string[] | null>(() => { try { return JSON.parse(store.get(key) ?? "null"); } catch { return null; } });
  const chosen = (() => {
    const kept = (saved ?? []).filter((id) => lifts.some((l) => l.exercise === id));
    return kept.length ? kept : lifts.slice(0, 4).map((l) => l.exercise);
  })();
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    setSaved(next);
    store.set(key, JSON.stringify(next));
  };
  const pick = (m: Metric) => { setMetric(m); store.set("jfdi-dash-metric", m); };

  const [hover, setHover] = useState("");
  const shown = lifts.filter((l) => chosen.includes(l.exercise)).map((l) => {
    const points = thinOut(pointsFor(liftSeries(sessions, l.exercise), metric), range);
    return { ...l, points, ...look.get(l.exercise)! };
  }).filter((l) => l.points.length);
  const bands = useMemo(() => blockBands(sessions, range), [sessions, range]);
  const t0 = t(range.from ?? shown.flatMap((l) => l.points).map((p) => p.date).sort()[0] ?? range.to);
  const t1 = Math.max(t(range.to), t0 + 864e5);

  return (
    <section className="dash-card" aria-labelledby="strength-heading">
      <div className="dash-card-head">
        <h2 id="strength-heading">Strength</h2>
        <div className="dash-switch" role="radiogroup" aria-label="Strength shows">
          {(["e1rm", "heaviest"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={metric === m} onClick={() => pick(m)}>{METRIC_NAME[m]}</button>
          ))}
        </div>
      </div>
      {lifts.length === 0 ? <p className="hint">No weighted lifts in this period.</p> : (
        <>
          <fieldset className="dash-pick">
            <legend className="visually-hidden">Lifts to show</legend>
            {lifts.map((l) => {
              const lk = look.get(l.exercise)!;
              return (
                <label key={l.exercise}>
                  <input type="checkbox" checked={chosen.includes(l.exercise)} onChange={() => toggle(l.exercise)} />
                  <svg width="22" height="10" aria-hidden="true"><line x1="1" x2="21" y1="5" y2="5" stroke={lk.colour} strokeWidth="2.5" strokeDasharray={lk.dash} /></svg>
                  {l.name}
                </label>
              );
            })}
          </fieldset>
          <p className="dash-readout" role="status">{hover || "Hover a point for its numbers, or click it to open that day."}</p>
          {shown.length > 0 && (
            <>
              <AllLifts lifts={shown} metric={metric} t0={t0} t1={t1} hover={setHover} open={open} />
              <div className="dash-lifts">
                {shown.map((l) => (
                  <LiftChart key={l.exercise} lift={l} metric={metric} bands={bands} programme={data.programme} t0={t0} t1={t1} hover={setHover} open={open} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** The width an element is drawn at, kept up to date */
function useWidth(fallback: number) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

interface Shown { exercise: string; name: string; points: Point[]; colour: string; dash: string }

// ----- Every chosen lift on one chart, as its change since the start -----

function AllLifts({ lifts, metric, t0, t1, hover, open }: {
  lifts: Shown[]; metric: Metric; t0: number; t1: number; hover: (s: string) => void; open: (d: string) => void;
}) {
  const [ref, W] = useWidth(960);
  const H = 250, L = 52, R = 170, T = 12, B = 28;
  const lines = lifts.map((l) => ({ ...l, pts: percentChange(l.points) }));
  const changes = lines.flatMap((l) => l.pts.map((p) => p.change));
  const step = Math.max(...changes.map(Math.abs), 1) > 40 ? 20 : Math.max(...changes.map(Math.abs), 1) > 16 ? 10 : 5;
  const lo = Math.floor(Math.min(0, ...changes) / step) * step, hi = Math.ceil(Math.max(0, ...changes) / step) * step || step;
  const x = (d: string) => L + ((t(d) - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  // Names at the ends of the lines, nudged apart so they don't overlap
  const ends = lines.map((l) => ({ l, y: y(l.pts.at(-1)!.change) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + 15);
  return (
    <figure className="dash-all" ref={ref}>
      <figcaption className="dash-sub">Change since the start of the period, every lift ticked</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${METRIC_NAME[metric]}, change since the start of the period: ${lines.map((l) => `${l.name} ${l.pts.at(-1)!.change > 0 ? "+" : ""}${l.pts.at(-1)!.change}%`).join(", ")}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "dash-zero" : "dash-grid"} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" className="dash-axis">{v > 0 ? `+${v}%` : `${v}%`}</text>
          </g>
        ))}
        {monthTicks(t0, t1).map((m) => (
          <text key={m.at} x={L + ((m.at - t0) / (t1 - t0)) * (W - L - R)} y={H - 8} textAnchor="middle" className="dash-axis">{m.label}</text>
        ))}
        {lines.map((l) => (
          <g key={l.exercise}>
            <polyline points={l.pts.map((p) => `${x(p.date).toFixed(1)},${y(p.change).toFixed(1)}`).join(" ")} fill="none" stroke={l.colour} strokeWidth="2" strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap="round" />
            {l.pts.map((p) => (
              <circle
                key={p.date}
                cx={x(p.date)} cy={y(p.change)} r="8" className="dash-hit"
                onMouseEnter={() => hover(`${l.name}, ${formatShortDate(p.date)}: ${describe(metric, p.p)} (${p.change > 0 ? "+" : ""}${p.change}% since the start)`)}
                onClick={() => open(p.date)}
              />
            ))}
          </g>
        ))}
        {ends.map(({ l, y: ly }) => {
          const c = l.pts.at(-1)!.change;
          return <text key={l.exercise} x={W - R + 10} y={ly + 4} className="dash-end">{l.name} {c > 0 ? "+" : c < 0 ? "−" : ""}{Math.abs(c)}%</text>;
        })}
      </svg>
    </figure>
  );
}

// ----- One lift: its scale, its blocks, its best -----

function LiftChart({ lift, metric, bands, programme, t0, t1, hover, open }: {
  lift: Shown; metric: Metric; bands: ReturnType<typeof blockBands>; programme: Programme | null;
  t0: number; t1: number; hover: (s: string) => void; open: (d: string) => void;
}) {
  const [ref, W] = useWidth(460);
  const H = 176, L = 44, R = 60, T = 12, B = 24;
  const pts = lift.points;
  const values = pts.map((p) => p.value);
  const lo = Math.min(...values), hi = Math.max(...values), pad = (hi - lo || 10) * 0.12;
  const x = (d: string) => L + ((t(d) - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T - B);
  const best = pts.reduce((a, b) => (b.value > a.value ? b : a));
  const first = pts[0]!, last = pts.at(-1)!;
  const gain = Math.round((last.value - first.value) * 10) / 10;
  const blockName = (b: (typeof bands)[number]) =>
    (programme?.id === b.programme ? programme.phases.flatMap((p) => p.blocks).find((x) => x.id === b.block)?.name : undefined) ?? b.block;
  const clamp = (v: number) => Math.min(W - R, Math.max(L, v));
  return (
    <figure className="dash-lift" ref={ref}>
      <figcaption>
        <strong>{lift.name}</strong>
        <span className="muted">
          {METRIC_NAME[metric]} {formatKg(last.value)}
          {pts.length > 1 && ` · ${gain > 0 ? "+" : gain < 0 ? "−" : ""}${formatKg(Math.abs(gain))} over the period`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${lift.name}: ${METRIC_NAME[metric].toLowerCase()} from ${formatKg(first.value)} to ${formatKg(last.value)}, best ${formatKg(best.value)} on ${formatShortDate(best.date)}`}>
        {bands.map((b, i) => {
          const bx = clamp(x(b.from)), bw = clamp(x(b.to) + (W - L - R) / ((t1 - t0) / 864e5)) - bx;
          if (bw <= 0) return null;
          return (
            <g key={`${b.from}-${b.block}`}>
              <rect x={bx} y={T} width={bw} height={H - T - B} className={i % 2 ? "dash-band dash-band-alt" : "dash-band"} />
              {bw > 44 && <text x={bx + 4} y={H - 8} className="dash-axis">{blockName(b)}</text>}
            </g>
          );
        })}
        {[hi, lo].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="dash-grid" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="dash-axis">{Math.round(v * 10) / 10}</text>
          </g>
        ))}
        <polyline points={pts.map((p) => `${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} fill="none" stroke={lift.colour} strokeWidth="2" strokeDasharray={lift.dash} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p) => (
          <g key={p.date} className="dash-point" onMouseEnter={() => hover(`${lift.name}, ${formatShortDate(p.date)}: ${describe(metric, p.p)}${p === best ? ", the best in this period" : ""}`)} onClick={() => open(p.date)}>
            <circle cx={x(p.date)} cy={y(p.value)} r="9" className="dash-hit" />
            <circle cx={x(p.date)} cy={y(p.value)} r="3" fill={lift.colour} className="dash-dot" />
          </g>
        ))}
        <path d={`M${x(best.date)} ${y(best.value) - 9}m-7 4v-8l3.5 4 3.5-6 3.5 6 3.5-4v8z`} className="dash-crown">
          <title>Best in this period: {formatKg(best.value)} on {formatShortDate(best.date)}</title>
        </path>
        <text x={W - R + 8} y={y(last.value) + 4} className="dash-end">{formatKg(last.value)}</text>
      </svg>
    </figure>
  );
}
