import { describe, expect, it } from 'vitest';
import { parseRoute, routeHash, type Route } from './routes';

describe('parseRoute', () => {
  it('reads the three places', () => {
    expect(parseRoute('#/')).toEqual({ name: 'play' });
    expect(parseRoute('#/studio')).toEqual({ name: 'studio' });
    expect(parseRoute('#/studio/abc-123')).toEqual({ name: 'editor', mapId: 'abc-123' });
  });

  it('treats no hash and unknown hashes as Play', () => {
    expect(parseRoute('')).toEqual({ name: 'play' });
    expect(parseRoute('#')).toEqual({ name: 'play' });
    expect(parseRoute('#/play/some-song')).toEqual({ name: 'play' });
    expect(parseRoute('#/studio/a/b')).toEqual({ name: 'play' });
  });

  it('forgives stray slashes and a query', () => {
    expect(parseRoute('#studio/')).toEqual({ name: 'studio' });
    expect(parseRoute('#//studio//abc/')).toEqual({ name: 'editor', mapId: 'abc' });
    expect(parseRoute('#/studio/abc?x=1')).toEqual({ name: 'editor', mapId: 'abc' });
  });

  it('decodes the map id, and falls back to the library on a malformed one', () => {
    expect(parseRoute('#/studio/a%20b')).toEqual({ name: 'editor', mapId: 'a b' });
    expect(parseRoute('#/studio/%E0%A4%A')).toEqual({ name: 'studio' });
  });
});

describe('routeHash', () => {
  it('round-trips every route', () => {
    const routes: Route[] = [{ name: 'play' }, { name: 'studio' }, { name: 'editor', mapId: '0f8c2d1e-7a3b-4c5d-9e6f-1a2b3c4d5e6f' }, { name: 'editor', mapId: 'odd/id #1' }];
    for (const route of routes) expect(parseRoute(routeHash(route))).toEqual(route);
  });

  it('writes canonical hashes', () => {
    expect(routeHash({ name: 'play' })).toBe('#/');
    expect(routeHash({ name: 'studio' })).toBe('#/studio');
    expect(routeHash({ name: 'editor', mapId: 'a b' })).toBe('#/studio/a%20b');
  });
});
