import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { compileMap } from './compile';
import { importMidi } from './importMidi';

function file(build: (midi: Midi) => void): Uint8Array {
  const midi = new Midi();
  build(midi);
  return midi.toArray();
}

describe('importMidi', () => {
  it('splits a single piano track at middle C', () => {
    const data = file((midi) => {
      midi.header.setTempo(100);
      const t = midi.addTrack();
      t.instrument.number = 0;
      t.addNote({ midi: 48, ticks: 0, durationTicks: 480, velocity: 0.5 });
      t.addNote({ midi: 64, ticks: 0, durationTicks: 480, velocity: 0.8 });
      t.addNote({ midi: 67, ticks: 480, durationTicks: 480, velocity: 0.8 });
    });
    const map = importMidi(data, 'song.mid');
    expect(map.meta.title).toBe('song');
    expect(map.parts.map((p) => [p.id, p.hand, p.notes.map((n) => n.note)])).toEqual([
      ['rh', 'R', [64, 67]],
      ['lh', 'L', [48]],
    ]);
    expect(map.range).toEqual({ low: 48, high: 67 });
    expect(map.tempo[0]?.bpm).toBeCloseTo(100, 3);
  });

  it('assigns hands by average pitch across two piano tracks and keeps others as accompaniment', () => {
    const data = file((midi) => {
      const low = midi.addTrack();
      low.name = 'Lower';
      low.addNote({ midi: 40, ticks: 0, durationTicks: 480 });
      const high = midi.addTrack();
      high.name = 'Upper';
      high.addNote({ midi: 76, ticks: 0, durationTicks: 480 });
      const strings = midi.addTrack();
      strings.instrument.number = 48;
      strings.addNote({ midi: 60, ticks: 0, durationTicks: 960 });
    });
    const map = importMidi(data, 'x.mid');
    expect(map.parts.map((p) => [p.name, p.hand ?? null, p.defaultRole])).toEqual([
      ['Upper', 'R', 'player'],
      ['Lower', 'L', 'player'],
      [expect.any(String), null, 'accompaniment'],
    ]);

    const rightOnly = compileMap(map, 'R');
    expect(rightOnly.player.map((n) => n.note)).toEqual([76]);
    expect(rightOnly.accompaniment.map((n) => n.note).sort()).toEqual([40, 60]);
  });

  it('rejects files without notes', () => {
    expect(() => importMidi(file(() => {}), 'empty.mid')).toThrow(/no playable notes/);
  });
});
