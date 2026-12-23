import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ApiError, request, useAction } from "@/lib/platform.ts";
import { Link, navigate } from "@/lib/router.tsx";

const KEY = "relais.invite";

/** The token comes after the # of the link, which browsers never send to a server. It is kept for the trip through GitHub. */
function readToken(): string | null {
  const token = window.location.hash.slice(1);
  if (!token) return sessionStorage.getItem(KEY);
  sessionStorage.setItem(KEY, token);
  return token;
}

type Preview = { owner: string; own: boolean };

export function Join() {
  const [token] = useState(readToken);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const join = useAction();
  useEffect(() => {
    history.replaceState(null, "", "/join");
    if (!token) return setError(new ApiError(404, "This link is incomplete. Copy it again from the message you received."));
    request<Preview>("POST", "/invites/preview", { token }).then(setPreview, setError);
  }, [token]);
  const accept = () => join.run(async () => { await request("POST", "/invites/accept", { token }); sessionStorage.removeItem(KEY); navigate("/app"); });

  const signedOut = error?.status === 401;
  return (
    <div className="shell max-w-2xl py-24 sm:py-32">
      {signedOut ? <>
        <h1 className="text-5xl">You're invited to a team.</h1>
        <p className="mt-5 text-lg text-soft">Sign in to see who invited you and accept.</p>
        <Button className="mt-8" size="lg" asChild><Link href="/login?next=/join">Sign in to continue</Link></Button>
      </> : error ? <>
        <h1 className="text-5xl">This invite doesn't work.</h1>
        <p className="mt-5 text-lg text-soft">{error.message}</p>
        <Button className="mt-8" variant="outline" asChild><Link href="/app">Go to my projects</Link></Button>
      </> : !preview ? <div role="status" aria-label="Loading" className="skeleton h-40" /> : preview.own ? <>
        <h1 className="text-5xl">This is your own team.</h1>
        <p className="mt-5 text-lg text-soft">Send the link to the person you want to invite. It still works.</p>
        <Button className="mt-8" variant="outline" asChild><Link href="/app/team">Back to my team</Link></Button>
      </> : <>
        <h1 className="text-5xl">Join {preview.owner}'s team.</h1>
        <p className="mt-5 text-lg text-soft">You'll see their projects next to yours. They'll see your name and picture, never your own projects.</p>
        {join.error && <p role="alert" className="mt-5 text-bad">{join.error}</p>}
        <div className="mt-8 flex flex-wrap gap-3"><Button size="lg" disabled={join.busy} onClick={accept}>Join the team</Button>
          <Button size="lg" variant="ghost" asChild><Link href="/app">Not now</Link></Button></div>
      </>}
    </div>
  );
}
