// A bar a week, for the dashboard: stacked when there's more than one series (Green, Amber and Red days, say),
// with an outline behind each bar where there's a target (workouts planned). Hovering a week says what's in it.
import { monthTicks, niceTicks, t, useWidth } from "./chart.ts";

/** A week, with numbers under any names */
export type Week = { week: string };
export interface Series<R extends Week = Week> { key: keyof R & string; name: string; colour: string }

export function WeekChart<R extends Week>({ rows, series, target, label, describe, hover, height = 150, pick, picked, max }: {
  rows: R[]; series: Array<Series<R>>; target?: keyof R & string; label: string;
  describe: (row: R) => string; hover: (words: string) => void; height?: number;
  /** Clicking a part of a bar (a week's Amber days, say) picks it */
  pick?: (row: R, key: keyof R & string) => void;
  picked?: { week: string; key: string } | null;
  /** The top of the scale, to share it with another chart */
  max?: number;
}) {
  const [ref, W] = useWidth(900);
  const H = height, L = 40, R = 12, T = 8, B = 24;
  const value = (r: R, k: keyof R) => (typeof r[k] === "number" ? (r[k] as number) : 0);
  const totals = rows.map((r) => Math.max(series.reduce((t, s) => t + value(r, s.key), 0), target ? value(r, target) : 0));
  const ticks = niceTicks(0, Math.max(1, max ?? 0, ...totals));
  const hi = ticks.at(-1)!;
  const band = (W - L - R) / Math.max(rows.length, 1);
  const bar = Math.max(2, Math.min(22, band * 0.72));
  const y = (v: number) => H - B - (v / hi) * (H - T - B);
  return (
    <figure className="dash-weeks-chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "dash-zero" : "dash-grid"} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="dash-axis">{v}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx = L + band * (i + 0.5);
          let top = 0;
          return (
            <g key={r.week} onMouseEnter={() => hover(describe(r))}>
              <rect x={L + band * i} y={T} width={band} height={H - T - B} className="dash-hit" />
              {target && value(r, target) > 0 && (
                <rect x={cx - bar / 2 - 1} y={y(value(r, target))} width={bar + 2} height={y(0) - y(value(r, target))} className="dash-target" rx="3" />
              )}
              {series.map((s) => {
                const v = value(r, s.key);
                if (!v) return null;
                const y0 = y(top), y1 = y(top + v);
                top += v;
                const on = picked?.week === r.week && picked.key === s.key;
                return (
                  <rect
                    key={s.key} x={cx - bar / 2} y={y1} width={bar} height={Math.max(1, y0 - y1 - (series.length > 1 ? 1.5 : 0))} fill={s.colour} rx="2"
                    pointerEvents={pick ? "auto" : "none"} className={pick ? `dash-seg${on ? " is-picked" : ""}` : undefined}
                    onClick={pick ? () => pick(r, s.key) : undefined}
                  >
                    {pick && <title>{`${s.name}: ${v}. Click for the days and their notes.`}</title>}
                  </rect>
                );
              })}
            </g>
          );
        })}
        {/* Month labels, spaced out and with years over long periods, as on the line charts */}
        {rows.length > 0 && monthTicks(t(rows[0]!.week), t(rows.at(-1)!.week) + 7 * 864e5).map((m) => (
          <text key={m.at} x={L + band * ((m.at - t(rows[0]!.week)) / (7 * 864e5))} y={H - 7} className="dash-axis">{m.label}</text>
        ))}
      </svg>
    </figure>
  );
}
