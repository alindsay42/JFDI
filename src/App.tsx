import { useLiveQuery } from "dexie-react-hooks";
import { BuildHome } from "./build/BuildHome.tsx";
import { BuildProgramme } from "./build/BuildProgramme.tsx";
import { Dashboard } from "./dashboard/Dashboard.tsx";
import { Settings } from "./shared/Settings.tsx";
import { Help } from "./help/Help.tsx";
import { WhatsNew } from "./help/WhatsNew.tsx";
import { Equipment } from "./shared/Equipment.tsx";
import { OwnExercises } from "./shared/OwnExercises.tsx";
import { useRoute, useRouteParams } from "./shared/route.ts";
import { UpdateBanner } from "./shared/UpdateBanner.tsx";
import { WhoIsTraining } from "./shared/WhoIsTraining.tsx";
import { db, testVersion, isTestCopy } from "./store/db.ts";
import { loadOwnExercises } from "./store/exercises.ts";
import { getCurrentProfileId } from "./store/profiles.ts";
import { Progress } from "./train/Progress.tsx";
import { Session } from "./train/Session.tsx";
import { Today } from "./train/Today.tsx";

export function App() {
  const route = useRoute();
  const params = useRouteParams();
  const profiles = useLiveQuery(() => db.profiles.orderBy("name").toArray());
  const currentId = useLiveQuery(() => getCurrentProfileId(db));
  // The household's own exercises join the library before anything is shown, and whenever they change
  const own = useLiveQuery(() => loadOwnExercises(db));

  if (profiles === undefined || currentId === undefined || own === undefined) return <div className="loading" aria-busy="true" />;

  const current = profiles.find((p) => p.id === currentId);
  const pr = testVersion(location.pathname);

  let screen;
  if (route === "settings") screen = <Settings profile={current} profiles={profiles} />;
  else if (route === "help") screen = <Help profile={current} section={params[0]} />;
  else if (route === "whats-new") screen = <WhatsNew profile={current} />;
  else if (route === "equipment") screen = <Equipment profile={current} />;
  else if (route === "exercises") screen = <OwnExercises profile={current} />;
  else if (route === "programme") {
    screen = params[0]
      ? <BuildProgramme key={params[0]} profile={current} profiles={profiles} id={params[0]} workout={params[1]} />
      : <BuildHome profile={current} profiles={profiles} />;
  }
  else if (route === "who" || !current) screen = <WhoIsTraining profiles={profiles} currentId={current?.id ?? null} />;
  else if (route === "dashboard") screen = <Dashboard profiles={profiles} current={current} />;
  else if (route === "progress") screen = <Progress profile={current} />;
  else if (route === "session") screen = <Session profile={current} />;
  else screen = <Today profile={current} />;

  return (
    <>
      {pr !== null && (
        <div className="test-version" role="note">
          Test version of change #{pr}. Anything entered here is kept apart from the real app.
        </div>
      )}
      {isTestCopy(location.pathname) && (
        <div className="test-version" role="note">
          Test copy. Anything entered here is kept apart from the real app.
        </div>
      )}
      <UpdateBanner />
      {screen}
    </>
  );
}
