import { Midi } from '@tonejs/midi';
import { normalizePedal, PEDAL_DOWN_VALUE, pedalFromEvents } from './pedal';
import { computeRange, type KlaviMap, type MapNote, type MapPart, type PedalSpan } from './types';

type Track = Midi['tracks'][number];

/** Notes below this go to the left hand when a single piano track must be split. */
export const DEFAULT_SPLIT_NOTE = 60; // C4
const DRUM_CHANNEL = 9;
/** General MIDI programs 0–7 are pianos. */
const isPianoProgram = (program: number) => program >= 0 && program <= 7;

function toMapNotes(track: Track, filter: (note: number) => boolean = () => true): MapNote[] {
  return track.notes
    .filter((n) => filter(n.midi))
    .map((n) => ({
      tick: n.ticks,
      note: n.midi,
      durationTicks: Math.max(1, n.durationTicks),
      velocity: Math.min(127, Math.max(1, Math.round(n.velocity * 127))),
    }))
    .sort((a, b) => a.tick - b.tick || a.note - b.note);
}

const SUSTAIN_CC = 64;

/**
 * The sustain pedal (CC64) the given tracks play, or undefined if none of them
 * touches it. A press still down at the end lasts until `endTick`.
 */
function readPedal(tracks: readonly Track[], endTick: number): PedalSpan[] | undefined {
  const withPedal = tracks.filter((t) => (t.controlChanges[SUSTAIN_CC]?.length ?? 0) > 0);
  if (withPedal.length === 0) return undefined;
  return normalizePedal(
    withPedal.flatMap((t) =>
      // @tonejs/midi gives controller values as 0…1.
      pedalFromEvents(
        t.controlChanges[SUSTAIN_CC]!.map((cc) => ({ tick: cc.ticks, down: Math.round(cc.value * 127) >= PEDAL_DOWN_VALUE })),
        endTick,
      ),
    ),
  );
}

const averagePitch = (track: Track) => track.notes.reduce((sum, n) => sum + n.midi, 0) / track.notes.length;

const PIANO = { kind: 'sampled-piano', id: 'splendid-grand' } as const;

/**
 * Convert a Standard MIDI File into a Klavi map.
 *
 * Hand assignment heuristic:
 * - one piano track → split at C4 into right / left hand parts;
 * - two or more piano tracks → highest average pitch is the right hand,
 *   lowest is the left hand, any others become accompaniment;
 * - non-piano tracks are accompaniment (drums are dropped for now).
 * If the file has no piano programs at all, every melodic track is a candidate.
 *
 * The sustain pedal comes from the tracks the hands are taken from, and from
 * tracks without notes (some files keep the pedal on a track of its own).
 */
export function importMidi(data: ArrayBuffer | Uint8Array, fileName: string): KlaviMap {
  const midi = new Midi(data);
  const tracks = midi.tracks.filter((t) => t.notes.length > 0 && t.channel !== DRUM_CHANNEL);
  if (tracks.length === 0) throw new Error('This MIDI file has no playable notes.');

  const pianoTracks = tracks.filter((t) => isPianoProgram(t.instrument.number));
  const candidates = (pianoTracks.length > 0 ? pianoTracks : tracks).slice().sort((a, b) => averagePitch(b) - averagePitch(a));

  const parts: MapPart[] = [];
  const used = new Set<Track>();

  if (candidates.length === 1) {
    const track = candidates[0]!;
    used.add(track);
    const right = toMapNotes(track, (n) => n >= DEFAULT_SPLIT_NOTE);
    const left = toMapNotes(track, (n) => n < DEFAULT_SPLIT_NOTE);
    if (right.length) parts.push({ id: 'rh', name: 'Right hand', defaultRole: 'player', hand: 'R', instrument: PIANO, notes: right });
    if (left.length) parts.push({ id: 'lh', name: 'Left hand', defaultRole: 'player', hand: 'L', instrument: PIANO, notes: left });
  } else {
    const rightTrack = candidates[0]!;
    const leftTrack = candidates[candidates.length - 1]!;
    used.add(rightTrack).add(leftTrack);
    parts.push({ id: 'rh', name: rightTrack.name || 'Right hand', defaultRole: 'player', hand: 'R', instrument: PIANO, notes: toMapNotes(rightTrack) });
    parts.push({ id: 'lh', name: leftTrack.name || 'Left hand', defaultRole: 'player', hand: 'L', instrument: PIANO, notes: toMapNotes(leftTrack) });
  }

  tracks
    .filter((t) => !used.has(t))
    .forEach((t, i) => {
      parts.push({
        id: `acc-${i}`,
        name: t.name || t.instrument.name || `Track ${i + 1}`,
        defaultRole: 'accompaniment',
        // The spike plays everything on the sampled piano; soundfont instruments come later.
        instrument: { kind: 'soundfont', id: t.instrument.name || 'acoustic_grand_piano' },
        notes: toMapNotes(t),
      });
    });

  const title = midi.name.trim() || fileName.replace(/\.(mid|midi)$/i, '');
  const pedalTracks = [...used, ...midi.tracks.filter((t) => t.notes.length === 0)];
  const pedal = readPedal(pedalTracks, midi.durationTicks);

  const map: KlaviMap = {
    formatVersion: 1,
    meta: { title, license: 'unknown', source: `Imported: ${fileName}` },
    ppq: midi.header.ppq,
    tempo: midi.header.tempos.map((t) => ({ tick: t.ticks, bpm: t.bpm })),
    meters: midi.header.timeSignatures.map((ts) => ({
      tick: ts.ticks,
      meter: [ts.timeSignature[0] ?? 4, ts.timeSignature[1] ?? 4] as const,
    })),
    range: computeRange(parts),
    parts,
  };
  if (pedal) map.pedal = pedal;
  return map;
}
