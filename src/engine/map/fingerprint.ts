import type { KlaviMap } from './types';

/**
 * A short id for what a map asks the player to play: its notes (start and
 * pitch), which hand and role each part has, and the tempo map. Personal bests
 * are kept per fingerprint, so re-importing a song keeps its bests and editing
 * its notes starts fresh. The title, credits, note lengths, velocities, meter
 * and audio track don't change it: none of them affect scoring. Run events do
 * (they change what's judged and what it scores), so a map with events folds
 * them in; one without any keeps the fingerprint it always had.
 */
export function mapFingerprint(map: KlaviMap): string {
  const tempo = map.tempo.map((t) => `${t.tick}@${t.bpm}`).join(',');
  const parts = map.parts
    .map((p) => `${p.defaultRole}/${p.hand ?? '-'}:${p.notes.map((n) => `${n.tick}.${n.note}`).join(',')}`)
    .sort(); // part order doesn't matter
  const events = map.events?.length ? `|events:${map.events.map((e) => `${e.kind}@${e.tick}+${e.durationTicks}`).join(',')}` : '';
  return cyrb53(`${map.ppq}|${tempo}|${parts.join('|')}${events}`).toString(36);
}

/** cyrb53: a fast, well-spread 53-bit string hash (not cryptographic, which it doesn't need to be). */
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
