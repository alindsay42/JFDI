// The calendar on the dashboard: a month, 3 months, 6 months or a year of days, each coloured by its check-in,
// with workouts and walks marked. A month or 3 months show as a normal calendar, a row a week labelled with the
// Monday it begins; 6 months or a year as a compact grid, where hovering a day sums up its whole week.
import { useMemo, useState } from "react";
import { inRange, type Range } from "../engine/dashboard.ts";
import { calendarWeeks } from "../engine/progress.ts";
import { formatLongDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";

const SPANS = [["1m", "Month", 5], ["3m", "3 months", 13], ["6m", "6 months", 26], ["12m", "Year", 53]] as const;
type Span = (typeof SPANS)[number][0];
const LEVEL: Record<string, string> = { green: "Green", amber: "Amber", red: "Red" };
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const utc = (d: string) => new Date(`${d}T12:00:00Z`);
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } },
};

interface DayInfo { level?: string; workouts: string[]; walk: number }

export function Calendar({ data, range, today, open, selected }: {
  data: ProgressData; range: Range; today: string; open: (date: string) => void; selected: string;
}) {
  const [span, setSpan] = useState<Span>(() => (SPANS.find((s) => s[0] === store.get("jfdi-dash-calendar"))?.[0] ?? "3m"));
  const pick = (s: Span) => { setSpan(s); store.set("jfdi-dash-calendar", s); };
  // The calendar ends where the period chosen under When ends: today, or an earlier month or year
  const weeks = calendarWeeks(range.to < today ? range.to : today, SPANS.find((s) => s[0] === span)![2]);
  const info = useMemo(() => {
    const m = new Map<string, DayInfo>();
    const get = (d: string) => m.get(d) ?? (m.set(d, { workouts: [], walk: 0 }), m.get(d)!);
    for (const s of data.sessions) {
      if (s.status !== "done") continue;
      const x = get(s.date);
      x.workouts.push(s.session.name);
      if (s.readiness) x.level ??= s.readiness;
    }
    for (const d of data.days) {
      const x = get(d.date);
      if (d.readiness) x.level = d.readiness;
      x.walk += d.activities?.reduce((t, a) => t + (a.minutes ?? 0), 0) ?? 0;
      if (d.activities?.length && !x.walk) x.walk = 1;
    }
    return m;
  }, [data.sessions, data.days]);

  const summary = (week: string[]) => {
    const days = week.filter((d) => d <= today).map((d) => info.get(d));
    const workouts = days.reduce((t, x) => t + (x?.workouts.length ?? 0), 0);
    const walks = days.filter((x) => x?.walk).length;
    const levels = (["green", "amber", "red"] as const).map((l) => [l, days.filter((x) => x?.level === l).length] as const).filter(([, n]) => n);
    return [plural(workouts, "workout"), levels.map(([l, n]) => `${n} ${LEVEL[l]}`).join(", "), walks ? plural(walks, "walk") : ""].filter(Boolean).join(" · ");
  };
  const words = (d: string) => {
    const x = info.get(d);
    return [formatLongDate(d), x?.level ? `${LEVEL[x.level]} day` : "", ...(x?.workouts ?? []), x?.walk ? "Walk" : ""].filter(Boolean).join(", ");
  };
  const cellClass = (d: string) => {
    const x = info.get(d);
    return [
      x?.level ? `lv-${x.level}` : "", x?.workouts.length ? "has-workout" : x?.walk ? "has-walk" : "",
      inRange(d, range) ? "" : "is-out", d === today ? "is-today" : "",
    ].join(" ");
  };
  const [week, setWeek] = useState<string | null>(null);
  // The week hovered, while it's still shown: changing When moves the weeks
  const hovered = weeks.find((w) => w[0] === week);
  const rows = span === "1m" || span === "3m";

  return (
    <section className="dash-card dash-half" aria-labelledby="calendar-heading">
      <div className="dash-card-head">
        <h2 id="calendar-heading">Calendar</h2>
        <div className="dash-switch" role="radiogroup" aria-label="Calendar shows">
          {SPANS.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={span === id} onClick={() => pick(id)}>{name}</button>)}
        </div>
      </div>
      <ul className="dash-legend" aria-label="Key">
        <li><span className="dash-cell lv-green" /> Green</li>
        <li><span className="dash-cell lv-amber" /> Amber</li>
        <li><span className="dash-cell lv-red" /> Red</li>
        <li><span className="dash-cell" /> No check-in</li>
        <li><span className="dash-cell has-workout" /> Workout</li>
        <li><span className="dash-cell has-walk" /> Walk</li>
      </ul>

      {rows ? (
        <div className={`dash-weeks ${span === "1m" ? "is-tall" : ""}`} role="grid" aria-label="Weeks">
          <div className="dash-weeks-head" role="row">
            <span role="columnheader">Week beginning</span>
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} role="columnheader">{d}</span>)}
            <span role="columnheader">The week</span>
          </div>
          {weeks.map((w) => (
            <div key={w[0]} className="dash-week" role="row">
              <span className="dash-wc" role="rowheader" title={summary(w)}>w/c {dayMonth.format(utc(w[0]!))}</span>
              {w.map((d) => {
                const x = info.get(d);
                if (d > today) return <span key={d} role="gridcell" />;
                return (
                  <button key={d} type="button" role="gridcell" className={`dash-day ${cellClass(d)}`} title={words(d)} aria-label={words(d)} aria-pressed={selected === d} onClick={() => open(d)}>
                    <span className="dash-day-n">{Number(d.slice(8))}</span>
                    {x?.workouts.map((n, i) => <span key={i} className="dash-day-w">{n}</span>)}
                    {!x?.workouts.length && x?.walk ? <span className="dash-day-w is-walk">Walk</span> : null}
                  </button>
                );
              })}
              <span className="dash-week-sum">{summary(w)}</span>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className={`dash-year ${span === "6m" ? "is-half" : ""}`} onMouseLeave={() => setWeek(null)}>
            <div className="dash-months" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${weeks.length}, var(--cell))` }}>
              {weeks.map((w, i) => {
                const m = w[0]!.slice(0, 7);
                return <span key={w[0]}>{i === 0 || m !== weeks[i - 1]![0]!.slice(0, 7) ? month.format(utc(w[0]!)) : ""}</span>;
              })}
            </div>
            <div className="dash-days" aria-hidden="true"><span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span>Sun</span></div>
            <div className="dash-grid">
              {weeks.map((w) => (
                <div key={w[0]} className={`dash-col ${week === w[0] ? "is-week" : ""}`} onMouseEnter={() => setWeek(w[0]!)}>
                  {w.map((d) => (
                    <button
                      key={d} type="button" className={`dash-cell ${cellClass(d)} ${d > today ? "is-future" : ""}`}
                      disabled={d > today} title={words(d)} aria-label={words(d)} aria-pressed={selected === d}
                      onFocus={() => setWeek(w[0]!)} onClick={() => open(d)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <p className="dash-readout" role="status">
            {hovered ? `Week beginning ${formatLongDate(week!)}: ${summary(hovered)}` : "Hover a day to see its week. Each column is a week, Monday at the top."}
          </p>
        </>
      )}
    </section>
  );
}
