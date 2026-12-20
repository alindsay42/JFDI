// Every session in the period in one table: sort any column, filter, search (in the filter bar), and save it
// for a spreadsheet. j and k move through the rows, Enter opens one in the side panel.
import { useEffect, useMemo, useRef, useState } from "react";
import { matches, searchRange, sessionRows, sortRows, toCsv, type Range, type SessionRow, type SortKey } from "../engine/dashboard.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { formatShortDate, plural } from "../shared/format.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";

const LEVEL: Record<string, string> = { green: "Green", amber: "Amber", red: "Red" };
const AFTER: Record<string, string> = { same: "Same", settling: "Settling", worse: "Worse" };
const number = new Intl.NumberFormat("en-GB");

const COLUMNS: Array<{ key: SortKey; name: string; numeric?: boolean }> = [
  { key: "date", name: "Date" },
  { key: "workout", name: "Workout" },
  { key: "week", name: "Week", numeric: true },
  { key: "readiness", name: "Check-in" },
  { key: "setsDone", name: "Sets", numeric: true },
  { key: "volumeKg", name: "Weight lifted", numeric: true },
  { key: "minutes", name: "Time", numeric: true },
  { key: "swaps", name: "Swaps", numeric: true },
  { key: "after", name: "48 hours" },
];

type Only = "" | "green" | "amber" | "red" | "ended" | "swaps" | "worse";
const ONLY: Array<[Only, string]> = [["", "All"], ["green", "Green days"], ["amber", "Amber days"], ["red", "Red days"], ["ended", "Ended early"], ["swaps", "With swaps"], ["worse", "Worse after"]];
const keep = (only: Only) => (r: SessionRow) =>
  only === "" ? true : only === "ended" ? r.endedEarly !== null : only === "swaps" ? r.swaps > 0 : only === "worse" ? r.after === "worse" : r.readiness === only;

const typing = (t: EventTarget | null) => t instanceof HTMLElement && ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName);

export function Sessions({ profile, data, range: period, today, query, open, selected, only: asked, setOnly, periodOnly, setPeriodOnly }: {
  profile: JFDIProfile; data: ProgressData; range: Range; today: string; query: string; open: (date: string) => void; selected: string;
  only: string; setOnly: (only: Only) => void; periodOnly: boolean; setPeriodOnly: (periodOnly: boolean) => void;
}) {
  // A search reaches back through the whole history, unless asked to keep to the period
  const searching = query.trim() !== "";
  const range = useMemo(() => searchRange(period, query, periodOnly, today), [period, query, periodOnly, today]);
  const everything = searching && !periodOnly;
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });
  const only: Only = ONLY.some(([k]) => k === asked) ? (asked as Only) : "";
  const [cursor, setCursor] = useState(-1);
  const rows = useMemo(
    () => sortRows(sessionRows(data.sessions, range).filter((r) => matches(r, query)).filter(keep(only)), sort.key, sort.dir),
    [data.sessions, range, query, only, sort],
  );
  const body = useRef<HTMLTableSectionElement>(null);

  // j and k move through the rows, Enter opens the one picked
  const live = useRef({ rows, cursor, open });
  live.current = { rows, cursor, open };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const { rows, cursor, open } = live.current;
      if (!rows.length) return;
      let next = cursor;
      if (e.key === "j") next = Math.min(rows.length - 1, cursor + 1);
      else if (e.key === "k") next = Math.max(0, cursor - 1);
      else if (e.key === "Enter" && cursor >= 0) { open(rows[cursor]!.date); return; }
      else return;
      e.preventDefault();
      setCursor(next);
      body.current?.rows[next]?.scrollIntoView({ block: "nearest" });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const by = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === "asc" ? "desc" : "asc") : key === "date" || key === "volumeKg" || key === "setsDone" ? "desc" : "asc" }));

  const save = () => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", toCsv(rows)], { type: "text/csv;charset=utf-8" }) /* the UTF-8 marker, so Excel reads · and accents right */);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jfdi-sessions-${profile.id}-${range.from ?? "start"}-to-${range.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // A Red day filter can find no workouts when the Red days were rest days; say so rather than "no sessions"
  const emptyText = () => {
    const where = `${query ? ` matching “${query}”` : ""} ${everything ? "in all of the history" : "in this period"}`;
    if (only !== "green" && only !== "amber" && only !== "red") return `No sessions${where}.`;
    const trained = new Set(data.sessions.filter((x) => x.status === "done").map((x) => x.date));
    const days = data.days.filter((d) => d.readiness === only && !trained.has(d.date) && d.date <= range.to && (!range.from || d.date >= range.from)).length;
    return `No workouts on ${LEVEL[only]} days${where}.${days && !query ? ` There ${days === 1 ? "was" : "were"} ${plural(days, `${LEVEL[only]} day`)} with no workout; the calendar shows ${days === 1 ? "it" : "them"}.` : ""}`;
  };
  const sets = rows.reduce((t, r) => t + r.setsDone, 0);
  const kg = rows.reduce((t, r) => t + r.volumeKg, 0);

  return (
    <section className="dash-card" aria-labelledby="sessions-heading">
      <div className="dash-card-head">
        <h2 id="sessions-heading">Sessions</h2>
        <button type="button" className="btn btn-quiet btn-small" onClick={save} disabled={!rows.length}>Save for Excel (CSV)</button>
      </div>
      <div className="dash-chips" role="radiogroup" aria-label="Show">
        {ONLY.map(([k, name]) => (
          <button key={k} type="button" role="radio" aria-checked={only === k} onClick={() => { setOnly(k); setCursor(-1); }}>{name}</button>
        ))}
      </div>
      <p className="muted dash-count" role="status">
        {plural(rows.length, "session")}, {plural(sets, "set")}, {number.format(kg)} kg lifted
        {searching && <> matching “{query}” {everything ? "in all of the history" : "in this period"}</>}
      </p>
      {searching && (
        <label className="dash-scope">
          <input type="checkbox" checked={periodOnly} onChange={(e) => { setPeriodOnly(e.target.checked); setCursor(-1); }} />
          Only search this period
        </label>
      )}
      <div className="dash-table-wrap">
        <table className="dash-table">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" className={`col-${c.key}${c.numeric ? " num" : ""}`} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <button type="button" onClick={() => by(c.key)}>
                    {c.name}<span aria-hidden="true" className="dash-sort">{sort.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((r, i) => (
              <tr
                key={r.id}
                tabIndex={0}
                className={[i === cursor ? "is-cursor" : "", r.date === selected ? "is-open" : ""].join(" ")}
                onClick={() => { setCursor(i); open(r.date); }}
                onKeyDown={(e) => { if (e.key === "Enter") open(r.date); }}
              >
                <td>{formatShortDate(r.date)}</td>
                <td>
                  {r.workout}{r.subtitle && <span className="muted"> · {r.subtitle}</span>}
                  {r.endedEarly && <span className="tag">Ended early</span>}
                  {r.notes && <span className="dash-note" title={r.notes}>{r.notes}</span>}
                </td>
                <td className="num col-week">{r.week ?? ""}</td>
                <td>{r.readiness && <><span className={`dot dot-${r.readiness}`} aria-hidden="true" /> {LEVEL[r.readiness]}</>}</td>
                <td className="num col-setsDone">{r.setsDone}</td>
                <td className="num">{number.format(r.volumeKg)} kg</td>
                <td className="num col-minutes">{r.minutes !== null ? `${r.minutes} min` : ""}</td>
                <td className="num col-swaps">{r.swaps || ""}</td>
                <td className="col-after">{r.after ? AFTER[r.after] : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="hint">{emptyText()}</p>}
      </div>
    </section>
  );
}
