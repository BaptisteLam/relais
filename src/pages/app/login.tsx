import { Board } from "@/components/board.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/lib/router.tsx";

const ERRORS: Record<string, string> = {
  cancelled: "The sign-in was cancelled or took too long. Try again.",
  failed: "GitHub didn't confirm the sign-in. Try again in a moment.",
  unavailable: "Sign-in isn't set up on this server yet.",
};

export function Login() {
  const query = new URLSearchParams(window.location.search);
  const error = ERRORS[query.get("error") ?? ""];
  // The server only follows addresses from its own short list.
  const next = `?${new URLSearchParams({ next: query.get("next") ?? "/app" })}`;
  return (
    <div className="shell grid items-center gap-16 py-20 lg:grid-cols-2 lg:py-32">
      <div className="max-w-md">
        <h1 className="text-5xl">Sign in. <span className="text-faint">Connect your first endpoint.</span></h1>
        <p className="mt-6 text-lg text-soft">The free plan includes 10,000 events a month and three days of history. No card needed.</p>
        {error && <p role="alert" className="mt-6 text-bad">{error}</p>}
        <div className="mt-8 flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <a href={`/api/auth/github${next}`}>
              <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" /></svg>
              Continue with GitHub
            </a>
          </Button>
          {import.meta.env.DEV && <Button size="lg" variant="outline" asChild><a href={`/api/auth/local${next}`}>Use a test account</a></Button>}
        </div>
        <p className="mt-6 text-sm text-faint">We read your GitHub name, picture and email address. Nothing else, and never your code. By signing in you accept the <Link href="/terms" className="link">terms</Link>, and the <Link href="/privacy" className="link">privacy page</Link> says what is kept.</p>
      </div>
      <div aria-hidden="true" className="max-lg:hidden"><Board state={null} /></div>
    </div>
  );
}
