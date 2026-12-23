import { createSession, SESSION_MS, upsertUser, userForSession, type User } from "./db.ts";

const SESSION = "__Host-relais_session";
const STATE = "__Host-relais_oauth";
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

/** The only pages a sign-in can lead to. A fixed list, so a link can't send someone to another site. */
const DESTINATIONS = ["/app", "/app/billing", "/app/team", "/app/account", "/join"];
const destination = (next: string | null | undefined) => (next && DESTINATIONS.includes(next) ? next : "/app");

const setCookie = (name: string, value: string, seconds: number) => `${name}=${value}; ${ATTRIBUTES}; Max-Age=${seconds}`;
export const clearSession = setCookie(SESSION, "", 0);

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split("; ")) {
    if (part.startsWith(`${name}=`)) return part.slice(name.length + 1) || null;
  }
  return null;
}

export const sessionToken = (request: Request) => cookie(request, SESSION);

export async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = sessionToken(request);
  return token ? userForSession(env.DB, token, Date.now()) : null;
}

/** True only under `vite dev`, and only when the page itself is served from localhost. */
export const isLocal = (env: Env, url: URL) => env.LOCAL_MODE === "1" && url.hostname === "localhost";

function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ location });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(null, { status: 302, headers });
}

async function signIn(env: Env, next: string, profile: Parameters<typeof upsertUser>[1], ...cookies: string[]): Promise<Response> {
  const user = await upsertUser(env.DB, profile, Date.now());
  return redirect(next, setCookie(SESSION, await createSession(env.DB, user.id, Date.now()), SESSION_MS / 1000), ...cookies);
}

function startGitHub(env: Env, url: URL): Response {
  if (env.LOCAL_MODE !== "1" && url.origin !== env.SIGN_IN_ORIGIN) return redirect(`${env.SIGN_IN_ORIGIN}/api/auth/github${url.search}`);
  if (!env.GITHUB_CLIENT_ID) return redirect("/login?error=unavailable");
  const state = crypto.randomUUID();
  const target = new URL("https://github.com/login/oauth/authorize");
  target.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID, state, scope: "read:user user:email", redirect_uri: `${url.origin}/api/auth/callback`,
  }).toString();
  return redirect(target.href, setCookie(STATE, `${state}:${destination(url.searchParams.get("next"))}`, 600));
}

async function finishGitHub(request: Request, env: Env, url: URL): Promise<Response> {
  const forget = setCookie(STATE, "", 0);
  const code = url.searchParams.get("code");
  const [state, next] = (cookie(request, STATE) ?? "").split(":");
  // The state proves this browser started the sign-in, so nobody can be signed in to someone else's account.
  if (!code || !state || state !== url.searchParams.get("state")) return redirect("/login?error=cancelled", forget);
  try {
    const exchange = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code }),
    });
    const { access_token: token } = (await exchange.json()) as { access_token?: string };
    if (!token) throw new Error("GitHub refused the code");
    const ask = async <T>(path: string): Promise<T> => {
      const response = await fetch(`https://api.github.com${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "Relais" },
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
      return response.json() as Promise<T>;
    };
    const [user, emails] = await Promise.all([
      ask<{ id: number; login: string; name: string | null; avatar_url: string }>("/user"),
      ask<{ email: string; primary: boolean; verified: boolean }[]>("/user/emails"),
    ]);
    const email = emails.find((e) => e.primary && e.verified)?.email ?? null;
    return await signIn(env, destination(next), { githubId: user.id, login: user.login, name: user.name, email, avatar: user.avatar_url }, forget);
  } catch (error) {
    console.error("sign-in failed", error instanceof Error ? error.message : error);
    return redirect("/login?error=failed", forget);
  }
}

/** Test accounts for local work, with negative ids that GitHub never uses. */
function signInLocally(env: Env, url: URL): Promise<Response> {
  const login = (url.searchParams.get("login") ?? "ada").replace(/[^a-z0-9-]/g, "").slice(0, 20) || "ada";
  const githubId = -[...login].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1_000_000_007, 7);
  return signIn(env, destination(url.searchParams.get("next")), { githubId, login, name: null, email: `${login}@example.com`, avatar: null });
}

export async function handleAuth(request: Request, env: Env, url: URL, action: string | undefined): Promise<Response> {
  if (action === "github") return startGitHub(env, url);
  if (action === "callback") return finishGitHub(request, env, url);
  if (action === "local" && isLocal(env, url)) return signInLocally(env, url);
  return Response.json({ error: "Not found." }, { status: 404 });
}
