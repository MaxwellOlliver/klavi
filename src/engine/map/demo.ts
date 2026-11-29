import { computeRange, type KlaviMap, type MapNote, type MapPart } from './types';

/**
 * J. S. Bach, Prelude in C major, BWV 846 (Well-Tempered Clavier I), bars 1–11.
 * The composition is public domain; this encoding was written for Klavi.
 *
 * Every half bar follows the same figure over a five-note chord [a, b, c, d, e]:
 *   left hand:  a (held 8 sixteenths), b (held 7 sixteenths)
 *   right hand: c d e c d e (sixteenths)
 */
const CHORDS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [60, 64, 67, 72, 76], // C  — C4 E4 G4 C5 E5
  [60, 62, 69, 74, 77], // Dm7/C — C4 D4 A4 D5 F5
  [59, 62, 67, 74, 77], // G7/B — B3 D4 G4 D5 F5
  [60, 64, 67, 72, 76], // C
  [60, 64, 69, 76, 81], // Am/C — C4 E4 A4 E5 A5
  [60, 62, 66, 69, 74], // D7/C — C4 D4 F#4 A4 D5
  [59, 62, 67, 74, 79], // G/B — B3 D4 G4 D5 G5
  [59, 60, 64, 67, 72], // Cmaj7/B — B3 C4 E4 G4 C5
  [57, 60, 64, 67, 72], // Am7 — A3 C4 E4 G4 C5
  [50, 57, 62, 66, 72], // D7 — D3 A3 D4 F#4 C5
  [55, 59, 62, 67, 71], // G — G3 B3 D4 G4 B4
];

const PPQ = 960;
const SIXTEENTH = PPQ / 4;
const PIANO = { kind: 'sampled-piano', id: 'splendid-grand' } as const;

export function bachPreludeDemo(): KlaviMap {
  const left: MapNote[] = [];
  const right: MapNote[] = [];

  CHORDS.forEach(([a, b, c, d, e], bar) => {
    for (let half = 0; half < 2; half++) {
      const start = (bar * 16 + half * 8) * SIXTEENTH;
      left.push({ tick: start, note: a, durationTicks: 8 * SIXTEENTH, velocity: 72 });
      left.push({ tick: start + SIXTEENTH, note: b, durationTicks: 7 * SIXTEENTH, velocity: 62 });
      [c, d, e, c, d, e].forEach((note, i) => {
        right.push({ tick: start + (2 + i) * SIXTEENTH, note, durationTicks: SIXTEENTH, velocity: i % 3 === 0 ? 70 : 62 });
      });
    }
  });

  const parts: MapPart[] = [
    { id: 'rh', name: 'Right hand', defaultRole: 'player', hand: 'R', instrument: PIANO, notes: right },
    { id: 'lh', name: 'Left hand', defaultRole: 'player', hand: 'L', instrument: PIANO, notes: left },
  ];

  return {
    formatVersion: 1,
    meta: {
      title: 'Prelude in C major, BWV 846 (bars 1–11)',
      composer: 'J. S. Bach',
      mapper: 'Klavi',
      license: 'public-domain',
    },
    ppq: PPQ,
    tempo: [{ tick: 0, bpm: 66 }],
    meters: [{ tick: 0, meter: [4, 4] }],
    range: computeRange(parts),
    parts,
  };
}
