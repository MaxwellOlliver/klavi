import type { KeyRange } from '../range/keyRange';
import { eventKindAt, eventsToMs, type EventMs } from './events';
import { pedalToMs, type PedalMs } from './pedal';
import { TempoMap } from './tempo';
import type { Hand, KlaviMap, MapEventKind, PartRole } from './types';

/** Which hands the player takes; every other part is played by the game. */
export type HandSelection = 'both' | 'R' | 'L';

/** A note resolved to milliseconds, ready for the engine. */
export interface PlayNote {
  /** Index in CompiledChart.notes. */
  id: number;
  timeMs: number;
  endMs: number;
  note: number;
  velocity: number;
  partId: string;
  hand?: Hand;
  role: PartRole;
  /** Index in CompiledChart.player, or -1 for accompaniment notes. */
  playerIndex: number;
  /** Chord group among player notes (notes starting within the chord tolerance), or -1. */
  chord: number;
  /** The run event the note starts in (see events.ts), or null. */
  event: MapEventKind | null;
}

export interface CompiledChart {
  title: string;
  composer?: string;
  range: { low: number; high: number };
  /** Lowest/highest note the player has to play, or null if the chosen hands have no notes. */
  playerRange: KeyRange | null;
  /** Every note, sorted by time then pitch. */
  notes: PlayNote[];
  /** Notes the player must hit, sorted by time then pitch. */
  player: PlayNote[];
  /** Notes the game plays, sorted by time then pitch. */
  accompaniment: PlayNote[];
  /** Start time of each player chord, indexed by PlayNote.chord. */
  chordStartMs: number[];
  /** End of the last note. */
  durationMs: number;
  /** Longest single note, used by the renderer to bound its visible-window search. */
  maxNoteMs: number;
  tempo: TempoMap;
  /** The map's recorded sustain pedal in song ms, or null if it has none. Only the sound uses it. */
  pedal: PedalMs[] | null;
  /** The map's run events in song ms, sorted and apart (empty without any). */
  events: EventMs[];
}

/** Notes starting this close together count as one chord (for wait mode). */
export const DEFAULT_CHORD_TOLERANCE_MS = 30;

export function resolveRole(defaultRole: PartRole, hand: Hand | undefined, hands: HandSelection): PartRole {
  if (defaultRole !== 'player') return 'accompaniment';
  if (hands === 'both' || hand === undefined) return 'player';
  return hand === hands ? 'player' : 'accompaniment';
}

export function compileMap(
  map: KlaviMap,
  hands: HandSelection,
  chordToleranceMs = DEFAULT_CHORD_TOLERANCE_MS,
): CompiledChart {
  const tempo = new TempoMap(map.tempo, map.ppq);
  const events = map.events ? eventsToMs(map.events, tempo) : [];
  const notes: PlayNote[] = [];

  for (const part of map.parts) {
    const role = resolveRole(part.defaultRole, part.hand, hands);
    for (const n of part.notes) {
      const timeMs = tempo.tickToMs(n.tick);
      const endMs = tempo.tickToMs(n.tick + Math.max(1, n.durationTicks));
      notes.push({
        id: -1,
        timeMs,
        endMs,
        note: n.note,
        velocity: n.velocity,
        partId: part.id,
        hand: part.hand,
        role,
        playerIndex: -1,
        chord: -1,
        event: events.length ? eventKindAt(events, timeMs) : null,
      });
    }
  }

  notes.sort((a, b) => a.timeMs - b.timeMs || a.note - b.note);

  const player: PlayNote[] = [];
  const accompaniment: PlayNote[] = [];
  const chordStartMs: number[] = [];
  let durationMs = 0;
  let maxNoteMs = 0;
  let playerRange: KeyRange | null = null;

  notes.forEach((n, i) => {
    n.id = i;
    durationMs = Math.max(durationMs, n.endMs);
    maxNoteMs = Math.max(maxNoteMs, n.endMs - n.timeMs);

    if (n.role === 'player') {
      const lastStart = chordStartMs[chordStartMs.length - 1];
      if (lastStart === undefined || n.timeMs - lastStart > chordToleranceMs) chordStartMs.push(n.timeMs);
      n.chord = chordStartMs.length - 1;
      n.playerIndex = player.length;
      player.push(n);
      if (!playerRange) playerRange = { low: n.note, high: n.note };
      else if (n.note < playerRange.low) playerRange.low = n.note;
      else if (n.note > playerRange.high) playerRange.high = n.note;
    } else {
      accompaniment.push(n);
    }
  });

  return {
    title: map.meta.title,
    composer: map.meta.composer,
    range: map.range,
    playerRange,
    notes,
    player,
    accompaniment,
    chordStartMs,
    durationMs,
    maxNoteMs,
    tempo,
    pedal: map.pedal ? pedalToMs(map.pedal, tempo) : null,
    events,
  };
}
