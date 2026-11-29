import { describe, expect, it } from 'vitest';
import { parseMidiMessage } from './midiInput';

const msg = (...bytes: number[]) => new Uint8Array(bytes);

describe('parseMidiMessage', () => {
  it('parses note on/off on any channel', () => {
    expect(parseMidiMessage(msg(0x93, 60, 100), 5)).toEqual({ kind: 'noteon', note: 60, velocity: 100, perfMs: 5, source: 'midi' });
    expect(parseMidiMessage(msg(0x80, 60, 40), 6)).toEqual({ kind: 'noteoff', note: 60, perfMs: 6, source: 'midi' });
  });

  it('tags events with the sending device', () => {
    expect(parseMidiMessage(msg(0x90, 60, 100), 5, 'Roland|FP-30X')).toMatchObject({ kind: 'noteon', device: 'Roland|FP-30X' });
    expect(parseMidiMessage(msg(0x80, 60, 0), 5, 'Roland|FP-30X')).toMatchObject({ kind: 'noteoff', device: 'Roland|FP-30X' });
  });

  it('treats note-on with velocity 0 as note-off', () => {
    expect(parseMidiMessage(msg(0x90, 64, 0), 1)?.kind).toBe('noteoff');
  });

  it('parses the sustain pedal', () => {
    expect(parseMidiMessage(msg(0xb0, 64, 127), 1)).toMatchObject({ kind: 'sustain', down: true });
    expect(parseMidiMessage(msg(0xb0, 64, 10), 1)).toMatchObject({ kind: 'sustain', down: false });
  });

  it('ignores clock, active sensing, other controllers and short messages', () => {
    expect(parseMidiMessage(msg(0xf8), 1)).toBeNull();
    expect(parseMidiMessage(msg(0xfe), 1)).toBeNull();
    expect(parseMidiMessage(msg(0xb0, 1, 64), 1)).toBeNull();
    expect(parseMidiMessage(msg(0x90, 60), 1)).toBeNull();
  });
});
