import { useMemo, useSyncExternalStore } from 'react';
import { parseRoute, type Route } from '@/app/lib/routes';

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};
const currentHash = () => window.location.hash;

/** The route the URL names now. Re-renders when it changes (links, `navigate`, Back and Forward). */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, currentHash);
  return useMemo(() => parseRoute(hash), [hash]);
}
