import type { KlaviMap } from '../types';
import { parseKlaviMap } from '../validate';
import data from './chopin-nocturne-op9-no2.klavi.json';

/**
 * Frédéric Chopin, Nocturne in E♭ major, Op. 9 No. 2, from the Mutopia
 * Project's edition (piece 1590, CC BY-SA 3.0, so the map keeps that license;
 * `meta.source` credits it). Made from Mutopia's MIDI file with importMidi,
 * then adapted:
 * - the hands are named (the file calls its staves "upper" and "lower");
 * - the one-eighth pickup has a bar of its own (1/8, then 12/8), so the bar
 *   lines fall where the score has them;
 * - the dynamics, which the file keeps as channel volume on the upper staff,
 *   became note velocities, the left hand's a little softer;
 * - a pedal was added (the file has none, and the left hand's eighths need
 *   one to ring): down on every beat the left hand strikes, changed at the
 *   next, and none under the cadenza's run.
 */
export function chopinNocturneOp9No2(): KlaviMap {
  return parseKlaviMap(data);
}
