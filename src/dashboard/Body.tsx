// The dashboard's Body and wellbeing view: how the body's coping. Bodyweight with its 7-day average and the goal
// cone, then week by week: Green, Amber and Red days, the 48-hour answers, and walking.
import { useMemo, useState } from "react";
import { inRange, type Range } from "../engine/dashboard.ts";
import { bodyweightView } from "../engine/progress.ts";
import { rollingAverage, weekRows, type WeekRow } from "../engine/weeks.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { formatDayMonth, formatKg, formatLongDate, formatShortDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { monthTicks, niceTicks, t, useWidth } from "./chart.ts";
import { WeekChart } from "./WeekChart.tsx";

const GREEN = "#16a34a", AMBER = "#f59e0b", RED = "#dc2626";
const wc = (r: WeekRow) => `Week beginning ${formatLongDate(r.week)}`;

export function Body({ profile, data, range, today, open }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string; open: (date: string) => void;
}) {
  const active = profile.programmes.active;
  const rows = useMemo(
    () => weekRows(data.sessions, data.days, range, data.programme && active ? { plan: data.programme.plan, startDate: active.startDate } : null),
    [data, range, active],
  );
  const [hover, setHover] = useState({ checks: "", after: "", walks: "" });
  const say = (k: keyof typeof hover) => (words: string) => setHover((h) => ({ ...h, [k]: words }));
  const sum = (k: keyof WeekRow) => rows.reduce((t, r) => t + (r[k] as number), 0);

  return (
    <div className="dash-overview">
      <Bodyweight profile={profile} data={data} range={range} today={today} open={open} />

      <section className="dash-card" aria-labelledby="checks-heading">
        <div className="dash-card-head">
          <h2 id="checks-heading">How you've been, week by week</h2>
          <ul className="dash-legend" aria-label="Key">
            <li><span className="dash-cell lv-green" /> Green {sum("green")}</li>
            <li><span className="dash-cell lv-amber" /> Amber {sum("amber")}</li>
            <li><span className="dash-cell lv-red" /> Red {sum("red")}</li>
          </ul>
        </div>
        <p className="dash-readout" role="status">{hover.checks || "Each day's check-in, once a day. Hover a week for its days."}</p>
        <WeekChart
          rows={rows}
          series={[{ key: "green", name: "Green", colour: GREEN }, { key: "amber", name: "Amber", colour: AMBER }, { key: "red", name: "Red", colour: RED }]}
          label={`Check-ins by week: ${sum("green")} Green, ${sum("amber")} Amber and ${sum("red")} Red days`}
          describe={(r) => `${wc(r)}: ${r.green + r.amber + r.red ? [r.green && `${r.green} Green`, r.amber && `${r.amber} Amber`, r.red && `${r.red} Red`].filter(Boolean).join(", ") : "no check-ins"}`}
          hover={say("checks")}
        />
      </section>

      <div className="dash-pair">
        <section className="dash-card" aria-labelledby="after-heading">
          <div className="dash-card-head">
            <h2 id="after-heading">48 hours after</h2>
            <ul className="dash-legend" aria-label="Key">
              <li><span className="dash-cell dash-same" /> Same {sum("same")}</li>
              <li><span className="dash-cell lv-amber" /> Settling {sum("settling")}</li>
              <li><span className="dash-cell lv-red" /> Worse {sum("worse")}</li>
            </ul>
          </div>
          <p className="dash-readout" role="status">{hover.after || "How each workout felt two days later. Hover a week."}</p>
          <WeekChart
            rows={rows}
            series={[{ key: "same", name: "Same", colour: "var(--muted)" }, { key: "settling", name: "Settling", colour: AMBER }, { key: "worse", name: "Worse", colour: RED }]}
            label={`48-hour answers by week: ${sum("same")} same, ${sum("settling")} settling, ${sum("worse")} worse`}
            describe={(r) => `${wc(r)}: ${r.same + r.settling + r.worse ? [r.same && `${r.same} same`, r.settling && `${r.settling} settling`, r.worse && `${r.worse} worse`].filter(Boolean).join(", ") : "no answers"}`}
            hover={say("after")}
          />
        </section>
        <section className="dash-card" aria-labelledby="walks-heading">
          <div className="dash-card-head">
            <h2 id="walks-heading">Walking</h2>
            <span className="muted">{plural(sum("walks"), "walk")}, {sum("walkMinutes")} minutes</span>
          </div>
          <p className="dash-readout" role="status">{hover.walks || "Minutes walked each week. Hover a week."}</p>
          <WeekChart
            rows={rows}
            series={[{ key: "walkMinutes", name: "Minutes", colour: "var(--series-3)" }]}
            label={`Walking by week: ${sum("walkMinutes")} minutes in all`}
            describe={(r) => `${wc(r)}: ${r.walks ? `${plural(r.walks, "walk")}, ${r.walkMinutes} minutes` : "no walks"}`}
            hover={say("walks")}
          />
        </section>
      </div>
    </div>
  );
}

// ----- Bodyweight -----

function Bodyweight({ profile, data, range, today, open }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string; open: (date: string) => void;
}) {
  const [ref, W] = useWidth(1000);
  const [hover, setHover] = useState("");
  const all = rollingAverage(data.weighIns);
  const pts = all.filter((w) => inRange(w.date, range));
  const view = bodyweightView(data.weighIns, profile.bodyweight, today);
  const next = view.next;
  if (!pts.length) {
    return <section className="dash-card"><h2>Bodyweight</h2><p className="hint">No weigh-ins in this period.</p></section>;
  }
  // Out to the next goal when it's within reach of the chart
  const goals = (profile.bodyweight?.goals ?? []).filter((g) => inRange(g.by, { from: range.from, to: next ? next.goal.by : range.to }));
  const endDate = [range.to, ...goals.map((g) => g.by)].sort().at(-1)!;
  const H = 300, L = 48, R = 120, T = 14, B = 28;
  const t0 = t(range.from ?? pts[0]!.date), t1 = Math.max(t(endDate), t0 + 864e5);
  const band = view.band;
  // The cone, cut off where the chart ends
  const cone = band.length === 2 ? (() => {
    const [a, b] = band as [typeof band[0], typeof band[0]];
    if (t(b.date) <= t1) return [a, b] as const;
    const f = (t1 - t(a.date)) / (t(b.date) - t(a.date));
    const date = new Date(t1).toISOString().slice(0, 10);
    return [a, { date, lo: a.lo + (b.lo - a.lo) * f, hi: a.hi + (b.hi - a.hi) * f }] as const;
  })() : null;
  const values = [...pts.flatMap((p) => [p.kg, p.average]), ...goals.map((g) => g.kg)];
  const ticks = niceTicks(Math.min(...values) - 0.5, Math.max(...values) + 0.5);
  const lo = ticks[0]!, hi = ticks.at(-1)!;
  const x = (d: string) => L + ((Math.min(t(d), t1) - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  const first = pts[0]!, last = pts.at(-1)!;
  const change = Math.round((last.kg - first.kg) * 10) / 10;
  return (
    <section className="dash-card" aria-labelledby="bw-heading">
      <div className="dash-card-head">
        <h2 id="bw-heading">Bodyweight</h2>
        <span className="muted">
          {formatKg(last.kg)} on {formatShortDate(last.date)}{pts.length > 1 && ` · ${change > 0 ? "+" : change < 0 ? "−" : ""}${formatKg(Math.abs(change))} over the period`}
          {next && !next.reached && ` · next goal ${formatKg(next.goal.kg)} by ${formatDayMonth(next.goal.by)}${next.perWeek !== null ? `, ${next.perWeek > 0 ? "+" : ""}${next.perWeek} kg a week` : ""}`}
        </span>
      </div>
      <ul className="dash-legend" aria-label="Key">
        <li><span className="dash-key-dot" /> Weigh-in</li>
        <li><span className="dash-key-line" /> 7-day average</li>
        {band.length > 0 && <li><span className="dash-key-cone" /> On pace for your goals</li>}
        {goals.length > 0 && <li><span className="dash-key-goal" /> Goal</li>}
      </ul>
      <p className="dash-readout" role="status">{hover || "Hover a weigh-in for its numbers, or click it to open that day."}</p>
      <figure className="dash-big-chart" ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bodyweight from ${formatKg(first.kg)} to ${formatKg(last.kg)}`}>
          <defs><clipPath id="bw-plot"><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath></defs>
          {cone && (
            <polygon className="dash-cone" clipPath="url(#bw-plot)" points={[
              `${x(cone[0].date)},${y(cone[0].hi)}`, `${x(cone[1].date)},${y(cone[1].hi)}`,
              `${x(cone[1].date)},${y(cone[1].lo)}`, `${x(cone[0].date)},${y(cone[0].lo)}`,
            ].join(" ")} />
          )}
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="dash-grid" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="dash-axis">{v}</text>
            </g>
          ))}
          {monthTicks(t0, t1).map((m) => (
            <text key={m.at} x={L + ((m.at - t0) / (t1 - t0)) * (W - L - R)} y={H - 9} textAnchor="middle" className="dash-axis">{m.label}</text>
          ))}
          {t(today) < t1 && <line x1={x(today)} x2={x(today)} y1={T} y2={H - B} className="dash-today" />}
          <polyline points={pts.map((p) => `${x(p.date).toFixed(1)},${y(p.average).toFixed(1)}`).join(" ")} fill="none" stroke="var(--you-text)" strokeWidth="2" strokeLinejoin="round" />
          {pts.map((p) => (
            <g key={p.date} className="dash-point" onMouseEnter={() => setHover(`${formatShortDate(p.date)}: ${formatKg(p.kg)}, 7-day average ${formatKg(p.average)}`)} onClick={() => open(p.date)}>
              <circle cx={x(p.date)} cy={y(p.kg)} r="9" className="dash-hit" />
              <circle cx={x(p.date)} cy={y(p.kg)} r="3" className="dash-weigh" />
            </g>
          ))}
          {goals.map((g) => (
            <g key={g.by} onMouseEnter={() => setHover(`Goal${g.label ? `, ${g.label}` : ""}: ${formatKg(g.kg)} by ${formatShortDate(g.by)}`)}>
              <path d={`M${x(g.by)} ${y(g.kg) - 7}l7 7-7 7-7-7z`} className="dash-goal" />
              <text x={x(g.by) + 10} y={y(g.kg) + 4} className="dash-end">{formatKg(g.kg)}</text>
            </g>
          ))}
          <text x={Math.min(x(last.date), W - R) + 10} y={y(last.average) + 4} className="dash-end">{formatKg(last.average)}</text>
        </svg>
      </figure>
    </section>
  );
}
