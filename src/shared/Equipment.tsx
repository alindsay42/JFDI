// Gyms and their equipment. Changes save as you go; anything that doesn't make sense is explained and not saved.
import { FieldError } from "./FieldError.tsx";
import { sameName } from "../store/profiles.ts";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { JFDIHouseholdEquipment } from "../formats/generated/equipment.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { db } from "../store/db.ts";
import { addGym, deleteGym, getGymChoice, getGyms, gymFor, saveGym, type Gym } from "../store/gyms.ts";
import { usePC } from "./device.ts";
import { missingBars } from "../engine/bars.ts";
import { missingKit, NONE, STANDARD_KIT, standardName, standardOf, unmatched, withGuesses, type MissingKit } from "../engine/kit.ts";
import { library } from "../store/household.ts";
import { aBar, AddBar, BAR_TYPES } from "./AddBar.tsx";
import { Confirm } from "./Confirm.tsx";
import { go, useRouteParams } from "./route.ts";
import { PlainScreen, Screen } from "./Screen.tsx";

type Item = JFDIHouseholdEquipment["items"][number];

export { BAR_TYPES };
const OTHER_KINDS: Array<[string, string]> = [
  ["rack", "Rack"], ["bench", "Bench"], ["station", "Station"], ["cable", "Cable"], ["handle", "Handle"],
  ["conditioning", "Conditioning"], ["odd-object", "Odd object"], ["collars", "Collars"], ["chains", "Chains"], ["accessory", "Accessory"],
];
const SHOWN = new Set(["bar", "plates", "dumbbells", "weights"]);

const idFor = (name: string, items: Item[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
  let id = base;
  for (let n = 2; items.some((i) => i.id === id); n++) id = `${base}-${n}`;
  return id;
};
const num = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(",", ".")));

/** A number box that only passes on numbers that make sense. */
function Kg({ label, value, onCommit, blank }: { label: string; value: number | undefined; onCommit: (n: number | undefined) => void; blank?: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => setText(value === undefined ? "" : String(value)), [value]);
  const n = num(text);
  const ok = (text.trim() === "" && blank !== undefined) || (n >= 0 && n <= 1000);
  return (
    <>
      <input className="kg-input" aria-label={label} inputMode="decimal" value={text} placeholder={blank} aria-invalid={!ok || undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (ok && (text.trim() === "" ? value !== undefined : n !== value)) onCommit(text.trim() === "" ? undefined : n); }} />
      {!ok && <FieldError>A weight from 0 to 1000kg{blank !== undefined ? ", or blank" : ""}</FieldError>}
    </>
  );
}

/** How many of a plate size or weight there are: a whole number from 1; the × takes a size away. */
function CountBox({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text);
  const ok = text.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 999;
  return (
    <>
      <input className="kg-input" aria-label={label} inputMode="numeric" value={text} aria-invalid={!ok || undefined}
        onChange={(e) => setText(e.target.value)} onBlur={() => { if (ok && n !== value) onCommit(n); }} />
      {!ok && <FieldError>A whole number from 1. To take this size away, use the ×.</FieldError>}
    </>
  );
}

/** Why a new size can't be added yet, or nothing when it can (or the box is empty). */
const newKgProblem = (text: string, kg: number, taken: number[], what: string) =>
  text.trim() === "" ? "" : !(kg > 0 && kg <= 1000) ? "A weight above 0, up to 1000kg" : taken.includes(kg) ? `There's already ${what === "pair" ? "a" : "the"} ${kg}kg ${what}` : "";

const listNames = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;

export function Equipment({ profile }: { profile: JFDIProfile | undefined }) {
  const gyms = useLiveQuery(() => getGyms(db));
  const [chosenId] = useRouteParams();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Weighted kit your own exercises are done with, waiting for a yes before it goes
  const [removingKit, setRemovingKit] = useState<{ id: string; name: string; exercises: string[] } | null>(null);
  const gym = gyms?.find((g) => g.id === chosenId) ?? gyms?.[0];
  const pc = usePC();
  // Everyone training here; the others are whose targets a change to the kit also changes
  const trainingHere = useLiveQuery(async () => {
    if (!gyms || !gym) return [];
    const here: Array<{ id: string; name: string }> = [];
    for (const p of await db.profiles.toArray()) if (gymFor(gyms, await getGymChoice(db, p.id))?.id === gym.id) here.push(p);
    return here;
  }, [gyms, gym?.id]) ?? [];
  const alsoHere = trainingHere.filter((p) => p.id !== profile?.id).map((p) => p.name);
  // The programmes of people training here: bars and other kit they use that this gym doesn't have
  const programmes = useLiveQuery(async () => {
    if (!gyms || !gym) return [];
    const ids = new Set<string>();
    for (const p of await db.profiles.toArray()) {
      const active = p.programmes.active?.programme;
      if (active && gymFor(gyms, await getGymChoice(db, p.id))?.id === gym.id) ids.add(active);
    }
    return (await db.programmes.bulkGet([...ids])).filter((p) => !!p);
  }, [gyms, gym?.id]) ?? [];
  const missing = gym ? missingBars(programmes, gym.kit) : [];
  // Guesses not saved yet count, so these notes are only about kit that's really not here
  const lacking = gym && gyms ? missingKit(programmes, library.exercises, { items: withGuesses(gym.kit.items) }, gyms.map((g) => g.kit)) : [];
  const toMatch = gym ? unmatched(gym.kit.items) : [];

  const save = (items: Item[], name?: string) => {
    if (!gym) return;
    setError("");
    saveGym(db, gym.id, { ...gym.kit, items, ...(name !== undefined ? { name } : {}) }).catch((e: Error) => setError(e.message));
  };
  // A value set to nothing is taken off the item altogether
  const change = (id: string, patch: Partial<Item>) => save(gym!.kit.items.map((i) => {
    if (i.id !== id) return i;
    const next: Record<string, unknown> = { ...i, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    return next as Item;
  }));
  // Removing something also removes anything attached to it, such as a rack's safeties
  const removeNow = (id: string) => save(gym!.kit.items.filter((i) => i.id !== id && i.attachesTo !== id));
  // Weighted kit that your own exercises are done with, and no other gym has, asks first, naming them
  const remove = (id: string) => {
    const item = gym!.kit.items.find((i) => i.id === id);
    const elsewhere = gyms!.some((g) => g.id !== gym!.id && g.kit.items.some((i) => i.id === id));
    const using = item?.kind === "weights" && !elsewhere ? library.exercises.filter((e) => e.weights === id).map((e) => e.name) : [];
    if (using.length) setRemovingKit({ id, name: item!.name, exercises: using });
    else removeNow(id);
  };
  // A second plate set, say, is called "Plates 2", so the two can be told apart
  const add = (item: Omit<Item, "id">) => {
    let name = item.name;
    for (let n = 2; gym!.kit.items.some((i) => sameName(i.name, name)); n++) name = `${item.name} ${n}`;
    const named = { ...item, name };
    save([...gym!.kit.items, { ...named, id: idFor(`${named.kind}-${named.name}`, gym!.kit.items) } as Item]);
  };

  const body = gyms === undefined ? null : !gym ? <p>No gyms yet.</p> : (
    <>
      <section className="card" aria-labelledby="gyms-heading">
        <h2 id="gyms-heading">Gyms</h2>
        <p className="hint">Where you train, each with its own kit. On Today, pick where you're training and targets round to what that gym can load.</p>
        <div className="gym-tabs">
          {gyms.map((g, i) => (
            <a key={g.id} href={`#/equipment/${g.id}`} className="btn btn-quiet btn-small" aria-current={g.id === gym.id ? "page" : undefined}>
              {g.kit.name}{i === 0 ? " (home)" : ""}
            </a>
          ))}
          {!adding && <button type="button" className="btn btn-quiet btn-small" onClick={() => setAdding(true)}>+ Add a gym</button>}
        </div>
        {adding && <AddGym gyms={gyms} done={(id) => { setAdding(false); if (id) go("equipment", id); }} />}
        <div className="goal-form">
          <GymName gym={gym} gyms={gyms} save={(v) => save(gym.kit.items, v)} />
          {gym.id !== gyms[0]!.id && pc && <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => setRemoving(true)}>Remove this gym</button>}
        </div>
        {gym.id !== gyms[0]!.id && !pc && <p className="hint">Removing a gym is done on the home PC.</p>}
        {alsoHere.length > 0 && (
          <p className="shared-gym" role="note">
            <strong>{listNames(alsoHere)} also {alsoHere.length === 1 ? "trains" : "train"} at {gym.kit.name}.</strong>{" "}
            Changing its kit changes {alsoHere.length === 1 ? "their" : "everyone's"} targets too, as they round to what can be loaded.
          </p>
        )}
      </section>
      {error && <p className="problems" role="alert">{error}</p>}
      {toMatch.length > 0 && <MatchKit key={gym.id} toMatch={toMatch} save={(picks) => save(gym.kit.items.map((i) => (picks[i.id] ? { ...i, standard: picks[i.id] } : i)))} />}
      {lacking.length > 0 && <KitNotes gymName={gym.kit.name} lacking={lacking} unmatched={toMatch.length > 0} />}

      <Bars items={gym.kit.items} change={change} remove={remove} add={add}>
        {missing.map((m) => (
          <AddBar key={m.barType} gym={gym} barType={m.barType} kg={m.kg}
            lead={<><strong>{listNames(m.programmes)} {m.programmes.length === 1 ? "uses" : "use"} {aBar(m.barType)}, which {gym.kit.name} doesn't have.</strong> Until it's added, targets assume it weighs {m.kg}kg.</>} />
        ))}
      </Bars>
      <Plates items={gym.kit.items} change={change} remove={remove} add={add} />
      <Dumbbells items={gym.kit.items} change={change} remove={remove} add={add} />
      <WeightedKit items={gym.kit.items} change={change} remove={remove} add={add} />
      <Other items={gym.kit.items} change={change} remove={remove} add={add} />

      <Confirm danger open={removingKit !== null} title={`Remove ${removingKit?.name ?? ""}?`} confirmLabel="Remove anyway"
        onCancel={() => setRemovingKit(null)} onConfirm={() => { const id = removingKit!.id; setRemovingKit(null); removeNow(id); }}>
        <p>
          {removingKit && listNames(removingKit.exercises)} {removingKit?.exercises.length === 1 ? "is" : "are"} done with {removingKit?.name}.
          {" "}Without {removingKit?.name}, targets for {removingKit?.exercises.length === 1 ? "it" : "them"} can't round to a weight you have,
          and what an exercise is done with can't be changed once it's been used.
        </p>
        <p>Adding {removingKit?.name} back here, with the same name, puts {removingKit?.exercises.length === 1 ? "it" : "them"} right again.</p>
      </Confirm>

      <Confirm danger open={removing} title={`Remove ${gym.kit.name}?`} confirmLabel="Remove" onCancel={() => setRemoving(false)}
        onConfirm={() => { setRemoving(false); void deleteGym(db, gym.id).then(() => go("equipment")); }}>
        {trainingHere.length
          ? `${listNames(trainingHere.map((p) => p.name))} ${trainingHere.length === 1 ? "trains" : "train"} there, and will go back to ${gyms[0]!.kit.name}.`
          : `Nobody trains there at the moment.`} Workouts already done aren't affected.
      </Confirm>
    </>
  );
  if (!profile) return <PlainScreen title="Gyms and equipment">{body}</PlainScreen>;
  return <Screen profile={profile} route="equipment"><h1 className="page-title">Gyms and equipment</h1>{body}</Screen>;
}

/** The gym's name: a blank goes back to what it was, and a name another gym has is turned down, both saying so. */
function GymName({ gym, gyms, save }: { gym: Gym; gyms: Gym[]; save: (name: string) => void }) {
  const [why, setWhy] = useState("");
  useEffect(() => setWhy(""), [gym.id]);
  return (
    <label className="field field-inline field-wrap"><span>Name</span>
      <input aria-label="Gym name" defaultValue={gym.kit.name} key={`${gym.id}-${gym.kit.name}`} aria-invalid={!!why || undefined}
        onBlur={(e) => {
          const v = e.target.value.trim();
          const twin = gyms.find((g) => g.id !== gym.id && sameName(g.kit.name, v));
          if (!v) { e.target.value = gym.kit.name; setWhy(`A gym needs a name, so it's still ${gym.kit.name}.`); }
          else if (twin) setWhy(`There's already a gym called ${twin.kit.name}. Choose a different name; this isn't saved.`);
          else { setWhy(""); if (v !== gym.kit.name) save(v); }
        }} />
      {why && <FieldError>{why}</FieldError>}
    </label>
  );
}

function AddGym({ gyms, done }: { gyms: Gym[]; done: (id?: string) => void }) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState(gyms[0]!.id);
  const [error, setError] = useState("");
  const twin = gyms.find((g) => sameName(g.kit.name, name));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (twin) return;
    addGym(db, name, from).then(done).catch((err: Error) => setError(err.message));
  };
  return (
    <form className="goal-form" onSubmit={submit}>
      <label className="field field-inline"><span>New gym</span><input aria-label="New gym name" placeholder="Hotel" value={name} aria-invalid={!!twin || undefined} onChange={(e) => setName(e.target.value)} />
        {twin && <FieldError>There's already a gym called {twin.kit.name}</FieldError>}</label>
      <label className="field field-inline"><span>Start from</span>
        <select aria-label="Start the new gym from" value={from} onChange={(e) => setFrom(e.target.value)}>
          {gyms.map((g) => <option key={g.id} value={g.id}>A copy of {g.kit.name}</option>)}
          <option value="typical">A typical home gym</option>
          <option value="empty">Nothing</option>
        </select>
      </label>
      <button type="button" className="btn btn-quiet" onClick={() => done()}>Cancel</button>
      <button type="submit" className="btn btn-you" disabled={!name.trim() || !!twin}>Add gym</button>
      {error && <p className="problems" role="alert">{error}</p>}
    </form>
  );
}

/** Which item on the app's equipment list a piece of kit is, so the library's exercises can use it. */
function CountsAs({ item, change }: { item: Item; change: Editing["change"] }) {
  const is = standardOf(item);
  return (
    <span className="counts-as">
      <span className="muted">counts as</span>
      <select aria-label={`${item.name}: counts as`} value={is ?? ""} onChange={(e) => change(item.id, { standard: e.target.value || undefined })}>
        {is === undefined && <option value="">Choose…</option>}
        {kitOptions}
      </select>
    </span>
  );
}

const kitOptions = (
  <>
    {STANDARD_KIT.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    <option value={NONE}>Nothing on the list</option>
  </>
);

/** Kit added in the app that looks like something on the app's list: confirm each, all in one go. */
function MatchKit({ toMatch, save }: { toMatch: ReturnType<typeof unmatched>; save: (picks: Record<string, string>) => void }) {
  // Only what's been changed by hand: kit added while this is open gets its own guess, and is saved too
  const [chosen, setPicks] = useState<Record<string, string>>({});
  const picks: Record<string, string> = Object.fromEntries(toMatch.map((m) => [m.item.id, chosen[m.item.id] ?? m.guess]));
  return (
    <section className="card match-kit" aria-labelledby="match-heading">
      <h2 id="match-heading">Match your kit</h2>
      <p className="hint">Exercises in the app say what they need in their own words: a rack, a GHD. Say what each of these is, so swaps only offer what this gym can do, and anything missing is pointed out. These are best guesses from the names.</p>
      <ul className="kit-list">
        {toMatch.map(({ item }) => (
          <li key={item.id} className="kit-row">
            <span className="match-name">{item.name}</span>
            <select aria-label={`${item.name} is`} value={picks[item.id]} onChange={(e) => setPicks({ ...chosen, [item.id]: e.target.value })}>{kitOptions}</select>
          </li>
        ))}
      </ul>
      <div className="actions actions-start">
        <button type="button" className="btn btn-you" onClick={() => save(picks)}>Save {toMatch.length === 1 ? "this match" : `these ${toMatch.length} matches`}</button>
      </div>
    </section>
  );
}

/** Kit the programmes of people training here need, that this gym hasn't got. */
export function KitNotes({ gymName, lacking, unmatched: some, title = "Kit the programmes need" }: {
  gymName: string; lacking: MissingKit[]; unmatched: boolean; title?: string;
}) {
  return (
    <section className="card" aria-labelledby="lacking-heading">
      <h2 id="lacking-heading">{title}</h2>
      {lacking.map((m) => (
        <p key={m.id} className="add-bar" role="note">
          <strong>{listNames(m.programmes)} {m.programmes.length === 1 ? "has" : "have"} {listNames(m.exercises)}, which {m.exercises.length === 1 ? "needs" : "need"} {kitPhrase(m)}, and {gymName} hasn't got {!standardName(m.id) && m.id !== "dumbbells" && m.id !== "plates" ? "it" : plural(m) ? "any" : "one"}.</strong>{" "}
          {m.exercises.length === 1 ? "It stays" : "They stay"} in the plan: swap on the day, or change the programme.
        </p>
      ))}
      {some && <p className="hint">This counts the guesses under <strong>Match your kit</strong>. If something here is in the gym under another name, match it there.</p>}
    </section>
  );
}

/** "a GHD", "an adjustable bench", "battle ropes", or the household's own name for its kit */
function kitPhrase(m: MissingKit) {
  if (!standardName(m.id) && m.id !== "dumbbells" && m.id !== "plates") return m.name === "Kit that's been removed" ? "kit that's been removed" : m.name;
  const name = /^[A-Z]{2,}/.test(m.name) ? m.name : m.name.toLowerCase();
  if (plural(m)) return name;
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}
const plural = (m: MissingKit) => /s$/.test(m.name);

interface Editing {
  items: Item[];
  change: (id: string, patch: Partial<Item>) => void;
  remove: (id: string) => void;
  add: (item: Omit<Item, "id">) => void;
}

/** A piece of kit's name: a blank goes back, and a name something else here has is turned down, both saying so. */
function Name({ item, items, change, label }: { item: Item; items: Item[]; change: Editing["change"]; label: string }) {
  const [why, setWhy] = useState("");
  return (
    <span className="name-field">
      <input className="name-input" aria-label={label} defaultValue={item.name} key={`${item.id}-${item.name}`} aria-invalid={!!why || undefined}
        onBlur={(e) => {
          const v = e.target.value.trim();
          const twin = items.find((i) => i.id !== item.id && sameName(i.name, v));
          if (!v) { e.target.value = item.name; setWhy(`A name is needed, so it's still ${item.name}.`); }
          else if (twin) setWhy(`There's already ${twin.name} here. Choose a different name; this isn't saved.`);
          else { setWhy(""); if (v !== item.name) change(item.id, { name: v }); }
        }} />
      {why && <FieldError>{why}</FieldError>}
    </span>
  );
}

function Bars({ items, change, remove, add, children }: Editing & { children?: ReactNode }) {
  const bars = items.filter((i) => i.kind === "bar");
  return (
    <section className="card" aria-labelledby="bars-heading">
      <h2 id="bars-heading">Bars</h2>
      {bars.length === 0 && <p className="muted">No bars.</p>}
      <ul className="kit-list">
        {bars.map((b) => (
          <li key={b.id} className="kit-row">
            <Name items={items} item={b} change={change} label={`${b.name}: name`} />
            <select aria-label={`${b.name}: type`} value={b.barType} onChange={(e) => change(b.id, { barType: e.target.value as Item["barType"] })}>
              {BAR_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="kg-field"><Kg label={`${b.name}: weight`} value={b.kg} onCommit={(kg) => change(b.id, { kg: kg ?? 0 })} /><span aria-hidden="true">kg</span></span>
            <button type="button" className="icon-btn set-remove" aria-label={`Remove ${b.name}`} onClick={() => remove(b.id)}>×</button>
          </li>
        ))}
      </ul>
      {children}
      <button type="button" className="btn btn-quiet btn-small" onClick={() => add({ name: "Barbell", kind: "bar", barType: "standard", kg: 20 })}>+ Add a bar</button>
    </section>
  );
}

function Plates({ items, change, remove, add }: Editing) {
  const sets = items.filter((i) => i.kind === "plates");
  const [size, setSize] = useState<Record<string, string>>({});
  return (
    <section className="card" aria-labelledby="plates-heading">
      <h2 id="plates-heading">Plates</h2>
      <p className="hint">Count every plate, so a pair is 2. Plates from every set are used together.</p>
      {sets.map((s) => {
        const plates = [...s.plates!].sort((a, b) => b.kg - a.kg);
        const setPlates = (next: typeof plates) => change(s.id, { plates: next });
        const newKg = num(size[s.id] ?? "");
        const why = newKgProblem(size[s.id] ?? "", newKg, plates.map((p) => p.kg), "plates");
        const canAdd = newKg > 0 && newKg <= 1000 && !why;
        return (
          <div key={s.id} className="kit-group">
            <div className="kit-row">
              <Name items={items} item={s} change={change} label={`${s.name}: name`} />
              <CountsAs item={s} change={change} />
              <button type="button" className="icon-btn set-remove" aria-label={`Remove ${s.name}`} onClick={() => remove(s.id)}>×</button>
            </div>
            <ul className="kit-list">
              {plates.map((p) => (
                <li key={p.kg} className="kit-row plate-row">
                  <span className="plate-kg">{p.kg}kg</span>
                  <span className="kg-field">
                    <CountBox label={`${s.name}: how many ${p.kg}kg`} value={p.count} onCommit={(n) => setPlates(plates.map((x) => (x.kg === p.kg ? { ...x, count: n } : x)))} />
                    <span>plates</span>
                  </span>
                  <button type="button" className="icon-btn set-remove" aria-label={`Remove ${p.kg}kg plates from ${s.name}`} disabled={plates.length === 1}
                    onClick={() => setPlates(plates.filter((x) => x.kg !== p.kg))}>×</button>
                </li>
              ))}
            </ul>
            <form className="kit-row" onSubmit={(e) => {
              e.preventDefault();
              if (!canAdd) return;
              setPlates([...plates, { kg: newKg, count: 2 }]);
              setSize({ ...size, [s.id]: "" });
            }}>
              <span className="kg-field"><input className="kg-input" aria-label={`${s.name}: new plate size`} inputMode="decimal" placeholder="size" aria-invalid={!!why || undefined}
                value={size[s.id] ?? ""} onChange={(e) => setSize({ ...size, [s.id]: e.target.value })} /><span aria-hidden="true">kg</span>
                {why && <FieldError>{why}</FieldError>}</span>
              <button type="submit" className="btn btn-quiet btn-small" disabled={!canAdd}>Add a pair</button>
            </form>
          </div>
        );
      })}
      <button type="button" className="btn btn-quiet btn-small" onClick={() => add({ name: "Plates", kind: "plates", plates: [{ kg: 20, count: 2 }] })}>+ Add a plate set</button>
    </section>
  );
}

function WeightedKit({ items, change, remove, add }: Editing) {
  const sets = items.filter((i) => i.kind === "weights");
  const [size, setSize] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const twin = items.find((i) => sameName(i.name, name));
  return (
    <section className="card" aria-labelledby="weights-heading">
      <h2 id="weights-heading">Weighted kit</h2>
      <p className="hint">Anything that comes in fixed weights, such as kettlebells, sandbags or medicine balls. An exercise done with it rounds to the weights here.</p>
      {sets.map((s) => {
        const weights = [...s.weights!].sort((a, b) => a.kg - b.kg);
        const setWeights = (next: typeof weights) => change(s.id, { weights: next });
        const newKg = num(size[s.id] ?? "");
        const why = newKgProblem(size[s.id] ?? "", newKg, weights.map((w) => w.kg), "weight");
        const canAdd = newKg > 0 && newKg <= 1000 && !why;
        return (
          <div key={s.id} className="kit-group">
            <div className="kit-row">
              <Name items={items} item={s} change={change} label={`${s.name}: name`} />
              <CountsAs item={s} change={change} />
              <button type="button" className="icon-btn set-remove" aria-label={`Remove ${s.name}`} onClick={() => remove(s.id)}>×</button>
            </div>
            {weights.length === 0 && <p className="muted">No weights yet.</p>}
            <ul className="kit-list">
              {weights.map((w) => (
                <li key={w.kg} className="kit-row plate-row">
                  <span className="plate-kg">{w.kg}kg</span>
                  <span className="kg-field">
                    <CountBox label={`${s.name}: how many ${w.kg}kg`} value={w.count} onCommit={(n) => setWeights(weights.map((x) => (x.kg === w.kg ? { ...x, count: n } : x)))} />
                    <span>of them</span>
                  </span>
                  <button type="button" className="icon-btn set-remove" aria-label={`Remove ${w.kg}kg from ${s.name}`}
                    onClick={() => setWeights(weights.filter((x) => x.kg !== w.kg))}>×</button>
                </li>
              ))}
            </ul>
            <form className="kit-row" onSubmit={(e) => {
              e.preventDefault();
              if (!canAdd) return;
              setWeights([...weights, { kg: newKg, count: 1 }]);
              setSize({ ...size, [s.id]: "" });
            }}>
              <span className="kg-field"><input className="kg-input" aria-label={`${s.name}: new weight`} inputMode="decimal" placeholder="weight" aria-invalid={!!why || undefined}
                value={size[s.id] ?? ""} onChange={(e) => setSize({ ...size, [s.id]: e.target.value })} /><span aria-hidden="true">kg</span>
                {why && <FieldError>{why}</FieldError>}</span>
              <button type="submit" className="btn btn-quiet btn-small" disabled={!canAdd}>Add a weight</button>
            </form>
          </div>
        );
      })}
      <form className="kit-row" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !twin) { add({ name: name.trim(), kind: "weights", weights: [] }); setName(""); } }}>
        <span className="name-field">
          <input className="name-input" aria-label="New weighted kit name" placeholder="Kettlebells" value={name} maxLength={60} aria-invalid={!!twin || undefined} onChange={(e) => setName(e.target.value)} />
          {twin && <FieldError>There's already {twin.name} here</FieldError>}
        </span>
        <button type="submit" className="btn btn-quiet btn-small" disabled={!name.trim() || !!twin}>+ Add weighted kit</button>
      </form>
    </section>
  );
}

function Dumbbells({ items, change, remove, add }: Editing) {
  const sets = items.filter((i) => i.kind === "dumbbells");
  const [pair, setPair] = useState<Record<string, string>>({});
  const fourOfASize = items.some((i) => i.kind === "plates" && (i.plates ?? []).some((pl) => pl.count >= 4));
  return (
    <section className="card" aria-labelledby="dumbbells-heading">
      <h2 id="dumbbells-heading">Dumbbells</h2>
      <p className="hint">Fixed pairs, or loadable handles that take the plates above. Untick a pair that's lent out or broken.</p>
      {sets.map((s) => {
        const newKg = num(pair[s.id] ?? "");
        if (!s.pairsKg) {
          return (
            <div key={s.id} className="kit-group">
              <div className="kit-row">
                <Name items={items} item={s} change={change} label={`${s.name}: name`} />
                <CountsAs item={s} change={change} />
                <span className="kg-field"><span>Each handle</span>
                  <Kg label={`${s.name}: handle weight`} value={s.kg} blank="to weigh" onCommit={(kg) => change(s.id, { kg })} /><span aria-hidden="true">kg</span></span>
                <button type="button" className="icon-btn set-remove" aria-label={`Remove ${s.name}`} onClick={() => remove(s.id)}>×</button>
              </div>
              {s.kg === undefined && <p className="hint">Weigh a handle and enter it here, and they'll be used for dumbbell targets.</p>}
              {s.kg !== undefined && !fourOfASize && (
                <p className="hint" role="note">Plates go on both ends of both handles, so a size needs 4 plates to be used here. Set the plate count above to 4 of the sizes you have for the handles.</p>
              )}
            </div>
          );
        }
        const gone = new Set(s.unavailableKg ?? []);
        const pairs = [...s.pairsKg].sort((a, b) => a - b);
        const why = newKgProblem(pair[s.id] ?? "", newKg, pairs, "pair");
        const canAdd = newKg > 0 && newKg <= 1000 && !why;
        return (
          <div key={s.id} className="kit-group">
            <div className="kit-row">
              <Name items={items} item={s} change={change} label={`${s.name}: name`} />
              <CountsAs item={s} change={change} />
              <button type="button" className="icon-btn set-remove" aria-label={`Remove ${s.name}`} onClick={() => remove(s.id)}>×</button>
            </div>
            <ul className="pair-list">
              {pairs.map((kg) => (
                <li key={kg} className="pair">
                  <label className="check">
                    <input type="checkbox" checked={!gone.has(kg)} onChange={(e) => {
                      const next = e.target.checked ? [...gone].filter((x) => x !== kg) : [...gone, kg];
                      change(s.id, { unavailableKg: next.length ? next.sort((a, b) => a - b) : undefined });
                    }} />
                    <span>{kg}kg</span>
                  </label>
                  <button type="button" className="icon-btn set-remove" aria-label={`Remove the ${kg}kg pair`} disabled={pairs.length === 1}
                    onClick={() => change(s.id, { pairsKg: pairs.filter((x) => x !== kg), unavailableKg: [...gone].filter((x) => x !== kg).length ? [...gone].filter((x) => x !== kg) : undefined })}>×</button>
                </li>
              ))}
            </ul>
            <form className="kit-row" onSubmit={(e) => {
              e.preventDefault();
              if (!canAdd) return;
              change(s.id, { pairsKg: [...pairs, newKg].sort((a, b) => a - b) });
              setPair({ ...pair, [s.id]: "" });
            }}>
              <span className="kg-field"><input className="kg-input" aria-label={`${s.name}: new pair`} inputMode="decimal" placeholder="weight" aria-invalid={!!why || undefined}
                value={pair[s.id] ?? ""} onChange={(e) => setPair({ ...pair, [s.id]: e.target.value })} /><span aria-hidden="true">kg</span>
                {why && <FieldError>{why}</FieldError>}</span>
              <button type="submit" className="btn btn-quiet btn-small" disabled={!canAdd}>Add a pair</button>
            </form>
          </div>
        );
      })}
      <div className="actions actions-start">
        <button type="button" className="btn btn-quiet btn-small" onClick={() => add({ name: "Dumbbells", kind: "dumbbells", pairsKg: [5, 10] })}>+ Add fixed dumbbells</button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => add({ name: "Loadable handles", kind: "dumbbells", count: 2 })}>+ Add loadable handles</button>
      </div>
    </section>
  );
}

function Other({ items, change, remove, add }: Editing) {
  const others = items.filter((i) => !SHOWN.has(i.kind));
  const [name, setName] = useState("");
  const [kind, setKind] = useState("station");
  const twin = items.find((i) => sameName(i.name, name));
  const label = (k: string) => OTHER_KINDS.find(([v]) => v === k)?.[1] ?? (k === "attachment" ? "Attachment" : k);
  return (
    <section className="card" aria-labelledby="other-heading">
      <h2 id="other-heading">Other kit</h2>
      <p className="hint">To train with something here, such as an ab wheel, give an exercise the kit it needs under <a href="#/exercises">Your exercises</a>.</p>
      {others.length === 0 && <p className="muted">Nothing else yet.</p>}
      <ul className="kit-list">
        {others.map((o) => (
          <li key={o.id} className="kit-row">
            <Name items={items} item={o} change={change} label={`${o.name}: name`} />
            {o.kind === "attachment" ? <span className="muted">{label(o.kind)}</span> : (
              <select aria-label={`${o.name}: type`} value={o.kind} onChange={(e) => change(o.id, { kind: e.target.value as Item["kind"] })}>
                {OTHER_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            )}
            <CountsAs item={o} change={change} />
            <button type="button" className="icon-btn set-remove" aria-label={`Remove ${o.name}`} onClick={() => remove(o.id)}>×</button>
          </li>
        ))}
      </ul>
      <form className="kit-row" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !twin) { add({ name: name.trim(), kind: kind as Item["kind"] }); setName(""); } }}>
        <span className="name-field">
          <input className="name-input" aria-label="New kit name" placeholder="Cable machine" value={name} aria-invalid={!!twin || undefined} onChange={(e) => setName(e.target.value)} />
          {twin && <FieldError>There's already {twin.name} here</FieldError>}
        </span>
        <select aria-label="New kit type" value={kind} onChange={(e) => setKind(e.target.value)}>
          {OTHER_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button type="submit" className="btn btn-quiet btn-small" disabled={!name.trim() || !!twin}>Add</button>
      </form>
    </section>
  );
}
