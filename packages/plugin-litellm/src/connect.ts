/**
 * Local-client connect flow (e.g. abby-desktop's installer): the client listens on a loopback
 * port and opens /litellm/connect?redirect_uri=http://localhost:<port>/callback&state=<nonce>.
 */

/** Same rule as the backend: only http://localhost|127.0.0.1:<port>/callback, never an open redirect. */
export function isLoopbackCallback(uri: string | null): uri is string {
  if (!uri) return false;
  try {
    const url = new URL(uri);
    return (
      url.protocol === 'http:' &&
      url.username === '' &&
      url.password === '' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      url.pathname === '/callback' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

/**
 * Rebuilds the callback from constants and a numeric port, so only a clean loopback address reaches
 * the form action. Undefined when the redirect_uri is not an accepted loopback callback.
 */
export function loopbackCallbackUrl(uri: string | null): string | undefined {
  if (!isLoopbackCallback(uri)) return undefined;
  const url = new URL(uri);
  const host = url.hostname === 'localhost' ? 'localhost' : '127.0.0.1';
  const port = url.port ? `:${Number(url.port)}` : '';
  return `http://${host}${port}/callback`;
}

/** Teams ticked when the page opens: only the ones the client has no key for, when it says (`have`). */
export function initialTeams(all: string[], have: Set<string>): Set<string> {
  const missing = all.filter(id => !have.has(id));
  return new Set(have.size ? missing : all);
}
