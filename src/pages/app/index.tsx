import { useEffect } from "react";
import type { Me } from "@/lib/platform-types.ts";
import { useApi } from "@/lib/platform.ts";
import { navigate } from "@/lib/router.tsx";
import { Account } from "./account.tsx";
import { Billing } from "./billing.tsx";
import { EventPage } from "./event.tsx";
import { ProjectPage } from "./project.tsx";
import { Projects } from "./projects.tsx";
import { Settings } from "./settings.tsx";
import { Loading, Problem } from "./shared.tsx";
import { TeamPage } from "./team.tsx";

/** Everything behind the sign-in. The server checks each request too: this only decides what to show. */
export function PlatformApp({ path, NotFound }: { path: string; NotFound: () => React.ReactNode }) {
  const { data: me, error, reload } = useApi<Me>("/me", 15_000);
  const signedOut = error?.status === 401;
  useEffect(() => { if (signedOut) navigate(`/login?next=${path}`); }, [signedOut, path]);
  if (signedOut) return null;
  if (!me) return error ? <Problem error={error} retry={reload} /> : <Loading />;

  const [, , section, id, sub, event, extra] = path.replace(/\/$/, "").split("/");
  if (!section) return <Projects me={me} />;
  if (section === "account" && !id) return <Account me={me} onSignedOut={() => navigate("/")} />;
  if (section === "billing" && !id) return <Billing me={me} reload={reload} />;
  if (section === "team" && !id) return <TeamPage me={me} />;
  if (section === "projects" && id && !extra) {
    if (!sub) return <ProjectPage key={id} id={id} />;
    if (sub === "settings" && !event) return <Settings key={id} id={id} />;
    if (sub === "events" && event) return <EventPage projectId={id} id={event} />;
  }
  return <NotFound />;
}
