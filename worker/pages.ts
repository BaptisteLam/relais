/** Serves the site's pages from the built files. Not used under `vite dev`, where Vite serves them. */
export async function handlePage(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.hostname.startsWith("www.")) {
    url.hostname = url.hostname.slice(4);
    return Response.redirect(url.href, 301);
  }
  // The dashboard has one file for all its addresses.
  const inApp = url.pathname === "/app" || url.pathname.startsWith("/app/");
  return env.ASSETS.fetch(inApp ? new Request(new URL("/app", url), request) : request);
}
