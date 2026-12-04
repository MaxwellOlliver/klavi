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

  it('reads the sustain pedal from the piano tracks, half pedal counting from 64', () => {
    const data = file((midi) => {
      const t = midi.addTrack();
      t.addNote({ midi: 60, ticks: 0, durationTicks: 1920 });
      t.addCC({ number: 64, ticks: 0, value: 1 });
      t.addCC({ number: 64, ticks: 480, value: 0 });
      t.addCC({ number: 64, ticks: 960, value: 70 / 127 });
      t.addCC({ number: 64, ticks: 1200, value: 90 / 127 }); // still down
      t.addCC({ number: 64, ticks: 1440, value: 40 / 127 });
      t.addCC({ number: 64, ticks: 1680, value: 1 }); // held to the end
      const strings = midi.addTrack();
      strings.instrument.number = 48;
      strings.addNote({ midi: 72, ticks: 0, durationTicks: 480 });
      strings.addCC({ number: 64, ticks: 100, value: 1 }); // not the piano's pedal
    });
    expect(importMidi(data, 'x.mid').pedal).toEqual([
      { tick: 0, durationTicks: 480 },
      { tick: 960, durationTicks: 480 },
      { tick: 1680, durationTicks: 240 },
    ]);
  });

  it('leaves the pedal out when the file never touches it', () => {
    const data = file((midi) => {
      midi.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 480 });
    });
    expect(importMidi(data, 'x.mid')).not.toHaveProperty('pedal');
  });

  it('rejects files without notes', () => {
    expect(() => importMidi(file(() => {}), 'empty.mid')).toThrow(/no playable notes/);
  });
});
