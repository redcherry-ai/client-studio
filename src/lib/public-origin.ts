/**
 * The portal's public origin for redirects. Behind a reverse proxy, a self-hosted
 * Next.js server builds request URLs from the address it listens on (e.g.
 * http://0.0.0.0:3000), so redirects must use the configured APP_URL instead.
 * Using a fixed setting (never the Host or X-Forwarded-Host headers) also means a
 * forged header cannot steer a redirect to another site.
 */
export function publicOrigin(fallback: string): string {
  const configured = process.env.APP_URL;
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to the request's own origin
    }
  }
  return fallback;
}

/** An absolute URL on the public origin for a same-site path (with optional query). Never leaves the site. */
export function publicUrl(path: string, fallbackOrigin: string): URL {
  const origin = publicOrigin(fallbackOrigin);
  const url = new URL(path, origin);
  return url.origin === origin ? url : new URL('/', origin);
}
