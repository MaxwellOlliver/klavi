/**
 * The app's places, kept in the URL's hash (`#/studio/<id>`), so the browser's
 * Back and Forward move between them and a reload comes back to the same one.
 * Hash URLs need nothing from the host: GitHub Pages serves the app from
 * `/klavi/` and has no fallback for other paths.
 *
 * Only places have a URL. A run, the pause menu, the results and dialogs are
 * states of a place: a URL couldn't bring a run back (audio has to start from
 * a click, and the run lives in the engine).
 */
export type Route = { name: 'play' } | { name: 'studio' } | { name: 'editor'; mapId: string };

/** The route a location hash names. An unknown hash is Play. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  const parts = path.split('/').filter(Boolean);
  if (parts[0] !== 'studio' || parts.length > 2) return { name: 'play' };
  if (parts.length === 1) return { name: 'studio' };
  const mapId = decodePart(parts[1]!);
  return mapId ? { name: 'editor', mapId } : { name: 'studio' };
}

/** The hash a route is written as. */
export function routeHash(route: Route): string {
  switch (route.name) {
    case 'play':
      return '#/';
    case 'studio':
      return '#/studio';
    case 'editor':
      return `#/studio/${encodeURIComponent(route.mapId)}`;
  }
}

/**
 * Go to a route: a new history entry, or with `replace` in place of the
 * current one (for corrections, like a map that no longer exists). Going
 * where you already are adds nothing.
 */
export function navigate(route: Route, { replace = false }: { replace?: boolean } = {}): void {
  const hash = routeHash(route);
  const current = globalThis.location.hash;
  if (current === hash) return;
  if (replace) globalThis.location.replace(hash);
  else if (routeHash(parseRoute(current)) !== hash) globalThis.location.hash = hash;
}

function decodePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null; // malformed escape
  }
}
