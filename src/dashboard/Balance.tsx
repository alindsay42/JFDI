// The dashboard's Balance view: is training spread evenly? Sets or weight lifted each week by kind of movement,
// the period's totals, push against pull, and how long sessions take.
import { useMemo, useState } from "react";
import { balanceTotals, balanceWeeks, GROUP_NAME, GROUPS, pullPerPush, type BalanceWeek, type Group } from "../engine/balance.ts";
import type { Range } from "../engine/dashboard.ts";
import { formatLongDate, plural } from "../shared/format.ts";
import { library } from "../store/household.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";
import { remember } from "./chart.ts";
import { WeekChart } from "./WeekChart.tsx";

type Metric = "sets" | "kg";
const number = new Intl.NumberFormat("en-GB");
/** Each kind of movement keeps its colour, in the fixed order */
const COLOUR = Object.fromEntries(GROUPS.map((g, i) => [g, `var(--series-${i + 1})`])) as Record<Group, string>;
const patternOf = (id: string) => library.exercises.find((e) => e.id === id)?.pattern;

export function Balance({ data, range }: { data: ProgressData; range: Range }) {
  const [metric, setMetric] = useState<Metric>(() => (remember.get("jfdi-dash-balance") === "kg" ? "kg" : "sets"));
  const pick = (m: Metric) => { setMetric(m); remember.set("jfdi-dash-balance", m); };
  const weeks = useMemo(() => balanceWeeks(data.sessions, range, patternOf), [data.sessions, range]);
  const totals = balanceTotals(weeks);
  const all = totals[metric];
  const grand = GROUPS.reduce((t, g) => t + all[g], 0);
  const used = GROUPS.filter((g) => all[g] > 0);
  const rows = weeks.map((w) => ({ week: w.week, minutes: w.minutes ?? 0, ...w[metric] }));
  const ratio = pullPerPush(totals.sets);
  const [hover, setHover] = useState({ mix: "", time: "" });
  const unit = (v: number) => (metric === "sets" ? plural(v, "set") : `${number.format(v)} kg`);
  const describe = (w: BalanceWeek) => {
    const parts = used.filter((g) => w[metric][g]).map((g) => `${GROUP_NAME[g]} ${unit(w[metric][g])}`);
    return `Week beginning ${formatLongDate(w.week)}: ${parts.length ? parts.join(", ") : "nothing logged"}`;
  };
  const timed = weeks.filter((w) => w.minutes !== null);
  const avgMinutes = timed.length ? Math.round(timed.reduce((t, w) => t + w.minutes! * w.sessions, 0) / timed.reduce((t, w) => t + w.sessions, 0)) : null;

  return (
    <div className="dash-overview">
      <section className="dash-card" aria-labelledby="mix-heading">
        <div className="dash-card-head">
          <h2 id="mix-heading">Kinds of movement, week by week</h2>
          <div className="dash-switch" role="radiogroup" aria-label="Count">
            <button type="button" role="radio" aria-checked={metric === "sets"} onClick={() => pick("sets")}>Sets</button>
            <button type="button" role="radio" aria-checked={metric === "kg"} onClick={() => pick("kg")}>Weight lifted</button>
          </div>
        </div>
        {grand === 0 ? <p className="hint">Nothing logged in this period.</p> : (
          <>
            <ul className="dash-legend" aria-label="Key">
              {used.map((g) => <li key={g}><span className="dash-cell" style={{ background: COLOUR[g] }} /> {GROUP_NAME[g]}</li>)}
            </ul>
            <p className="dash-readout" role="status">{hover.mix || "Hover a week for its mix. Squat is knee-led legs, hinge hip-led (deadlifts), the rest arm and shoulder work, conditioning and mobility."}</p>
            <WeekChart
              rows={rows}
              series={used.map((g) => ({ key: g, name: GROUP_NAME[g], colour: COLOUR[g] }))}
              label={`${metric === "sets" ? "Sets" : "Weight lifted"} each week by kind of movement`}
              describe={(r) => describe(weeks.find((w) => w.week === r.week)!)}
              hover={(s) => setHover((h) => ({ ...h, mix: s }))}
              height={200}
            />
          </>
        )}
      </section>

      <div className="dash-pair">
        <section className="dash-card" aria-labelledby="share-heading">
          <div className="dash-card-head"><h2 id="share-heading">Over the period</h2></div>
          {grand === 0 ? <p className="hint">Nothing logged in this period.</p> : (
            <>
              <ul className="dash-shares">
                {GROUPS.map((g) => {
                  const share = grand ? Math.round((all[g] / grand) * 100) : 0;
                  return (
                    <li key={g} className={all[g] ? "" : "is-none"}>
                      <span>{GROUP_NAME[g]}</span>
                      <span className="dash-share-bar"><span style={{ width: `${(all[g] / Math.max(...GROUPS.map((x) => all[x]))) * 100}%`, background: COLOUR[g] }} /></span>
                      <span className="num">{unit(all[g])}</span>
                      <span className="num muted">{share}%</span>
                    </li>
                  );
                })}
              </ul>
              <p className="dash-ratio">
                {ratio === null
                  ? "Push against pull needs both pushing and pulling in the period."
                  : <>Pull against push: <strong>{ratio} pull {ratio === 1 ? "set" : "sets"} for every push set</strong> ({plural(totals.sets.pull, "pull set")}, {plural(totals.sets.push, "push set")}). Many coaches aim for at least 1, to look after the shoulders.</>}
              </p>
            </>
          )}
        </section>
        <section className="dash-card" aria-labelledby="time-heading">
          <div className="dash-card-head">
            <h2 id="time-heading">How long sessions take</h2>
            {avgMinutes !== null && <span className="muted">{avgMinutes} minutes on average</span>}
          </div>
          <p className="dash-readout" role="status">{hover.time || "Average minutes per session each week, start to finish. Hover a week."}</p>
          <WeekChart
            rows={rows}
            series={[{ key: "minutes", name: "Minutes", colour: "var(--you)" }]}
            label={`Average session length by week${avgMinutes !== null ? `: ${avgMinutes} minutes over the period` : ""}`}
            describe={(r) => {
              const w = weeks.find((x) => x.week === r.week)!;
              return `Week beginning ${formatLongDate(w.week)}: ${w.minutes !== null ? `${w.minutes} minutes on average over ${plural(w.sessions, "session")}` : "no timed sessions"}`;
            }}
            hover={(s) => setHover((h) => ({ ...h, time: s }))}
          />
        </section>
      </div>
    </div>
  );
}
