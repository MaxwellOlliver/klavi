import { describe, expect, it } from 'vitest';
import { toneSettings } from '../audio/ToneRack';
import { docFromMap, mapFromDoc, setTone } from '../editor/doc';
import { packKlavi, unpackKlavi } from './klaviPackage';
import { DEFAULT_TONE, delaySeconds, isToneActive, parseTone, presetOf, TONE_PRESETS, withSound, type MapTone } from './tone';
import type { KlaviMap } from './types';
import { parseKlaviMap } from './validate';

const map = (): KlaviMap => ({
  formatVersion: 1,
  meta: { title: 'Tone test', license: 'original' },
  ppq: 480,
  tempo: [{ tick: 0, bpm: 100 }],
  meters: [{ tick: 0, meter: [4, 4] }],
  range: { low: 60, high: 64 },
  parts: [
    {
      id: 'rh',
      name: 'Right hand',
      defaultRole: 'player',
      hand: 'R',
      instrument: { kind: 'sampled-piano', id: 'grand' },
      notes: [
        { tick: 0, note: 60, durationTicks: 480, velocity: 80 },
        { tick: 480, note: 64, durationTicks: 480, velocity: 80 },
      ],
    },
  ],
});

const withReverb = (patch: Partial<MapTone['reverb']> = {}): MapTone => ({ ...DEFAULT_TONE, reverb: { ...DEFAULT_TONE.reverb, on: true, ...patch } });

describe('parseTone', () => {
  it('fills in whatever is missing with the defaults', () => {
    expect(parseTone({})).toEqual(DEFAULT_TONE);
    expect(parseTone({ reverb: { on: true, mix: 0.5 } })).toEqual(withReverb({ mix: 0.5 }));
  });

  it('clamps numbers to their ranges and drops bad values', () => {
    const tone = parseTone({
      eq: { on: 'yes', low: 40, mid: -40, high: Number.NaN },
      delay: { division: '1/3', feedback: 5, highCut: 10 },
    })!;
    expect(tone.eq).toEqual({ on: false, low: 12, mid: -12, high: 0 });
    expect(tone.delay.division).toBe(DEFAULT_TONE.delay.division);
    expect(tone.delay.feedback).toBe(0.9);
    expect(tone.delay.highCut).toBe(500);
  });

  it('keeps a known instrument and drops an unknown one', () => {
    expect(parseTone({ sound: 'wurlitzer' })).toEqual({ ...DEFAULT_TONE, sound: 'wurlitzer' });
    expect(parseTone({ sound: 'theremin' })).not.toHaveProperty('sound');
    expect(parseTone({ sound: 42 })).not.toHaveProperty('sound');
  });

  it('is undefined for anything that is not a tone', () => {
    expect(parseTone(undefined)).toBeUndefined();
    expect(parseTone('hall')).toBeUndefined();
    expect(parseTone([1, 2])).toBeUndefined();
  });
});

describe('tone in the map', () => {
  it('survives the map parser and a .klavi package', () => {
    const tone = withReverb({ size: 0.9 });
    const parsed = parseKlaviMap(JSON.parse(JSON.stringify({ ...map(), tone })));
    expect(parsed.tone).toEqual(tone);
    const { map: unpacked } = unpackKlavi(packKlavi({ ...map(), tone }, null));
    expect(unpacked.tone).toEqual(tone);
  });

  it('is left out of maps that never had one, and of invalid ones', () => {
    expect(parseKlaviMap(map())).not.toHaveProperty('tone');
    expect(parseKlaviMap({ ...map(), tone: 'loud' })).not.toHaveProperty('tone');
  });

  it('goes through the editor unchanged, and only once it is set', () => {
    const plain = map();
    expect(mapFromDoc(docFromMap(plain))).not.toHaveProperty('tone'); // opening an old map doesn't change it
    const tone = withReverb();
    const doc = setTone(docFromMap(plain), tone);
    expect(mapFromDoc(doc).tone).toBe(tone);
    expect(mapFromDoc(docFromMap({ ...plain, tone })).tone).toEqual(tone);
  });
});

describe('delaySeconds', () => {
  it('follows the tempo for note values', () => {
    const delay = { ...DEFAULT_TONE.delay, division: '1/4' as const };
    expect(delaySeconds(delay, 120)).toBeCloseTo(0.5);
    expect(delaySeconds({ ...delay, division: '1/8.' }, 120)).toBeCloseTo(0.375);
    expect(delaySeconds({ ...delay, division: '1/8t' }, 60)).toBeCloseTo(1 / 3);
    expect(delaySeconds(delay, 60)).toBeCloseTo(1); // half speed: twice as long
  });

  it('uses the free time, and stays within what the delay line holds', () => {
    expect(delaySeconds({ ...DEFAULT_TONE.delay, division: 'free', timeMs: 420 }, 120)).toBeCloseTo(0.42);
    expect(delaySeconds({ ...DEFAULT_TONE.delay, division: '1/2' }, 20)).toBe(2);
  });
});

describe('presets', () => {
  it('have unique ids, and every one passes validation unchanged', () => {
    expect(new Set(TONE_PRESETS.map((p) => p.id)).size).toBe(TONE_PRESETS.length);
    for (const p of TONE_PRESETS) expect(parseTone(p.tone)).toEqual(p.tone);
  });

  it('are recognised by value; anything else is custom', () => {
    expect(presetOf(undefined)?.id).toBe('dry');
    const hall = TONE_PRESETS.find((p) => p.id === 'hall')!;
    expect(presetOf(JSON.parse(JSON.stringify(hall.tone)))?.id).toBe('hall');
    expect(presetOf(withReverb({ mix: 0.123 }))).toBeNull();
  });

  it('are about the effects: the instrument does not change which preset a tone is', () => {
    const hall = TONE_PRESETS.find((p) => p.id === 'hall')!;
    expect(presetOf(withSound(hall.tone, 'fm'))?.id).toBe('hall');
  });

  it('only the dry one changes nothing', () => {
    expect(isToneActive(undefined)).toBe(false);
    for (const p of TONE_PRESETS) expect(isToneActive(p.tone)).toBe(p.id !== 'dry');
  });
});

describe('toneSettings', () => {
  it('passes the sound through untouched when every module is off', () => {
    const s = toneSettings({ ...DEFAULT_TONE, eq: { on: false, low: 6, mid: 6, high: 6 } }, 120);
    expect(s.eq).toEqual({ low: 0, mid: 0, high: 0 });
    for (const module of [s.chorus, s.delay, s.reverb]) {
      expect(module.dry).toBe(1);
      expect(module.wet).toBe(0);
    }
  });

  it('crossfades at equal power', () => {
    const s = toneSettings({ ...DEFAULT_TONE, chorus: { ...DEFAULT_TONE.chorus, on: true, mix: 0.5 } }, 120);
    expect(s.chorus.dry).toBeCloseTo(Math.SQRT1_2);
    expect(s.chorus.wet).toBeCloseTo(Math.SQRT1_2);
    const full = toneSettings({ ...DEFAULT_TONE, chorus: { ...DEFAULT_TONE.chorus, on: true, mix: 1 } }, 120);
    expect(full.chorus.dry).toBeCloseTo(0);
  });

  it('keeps the reverb tank stable and syncs the delay to the tempo it is given', () => {
    const s = toneSettings(withReverb({ size: 1 }), 90);
    expect(s.reverb.decay).toBeLessThan(1);
    const delay = toneSettings({ ...DEFAULT_TONE, delay: { ...DEFAULT_TONE.delay, on: true, division: '1/4' } }, 90);
    expect(delay.delay.timeS).toBeCloseTo(60 / 90);
  });
});

describe('withSound', () => {
  it('sets or clears the instrument and leaves the effects alone', () => {
    const tone = withReverb();
    const fm = withSound(tone, 'fm');
    expect(fm.sound).toBe('fm');
    expect(fm.reverb).toBe(tone.reverb);
    const none = withSound(fm, null);
    expect(none).not.toHaveProperty('sound');
    expect(JSON.parse(JSON.stringify(none))).toEqual(tone);
  });

  it('round-trips through the map parser', () => {
    const tone = withSound(withReverb(), 'tine');
    expect(parseKlaviMap(JSON.parse(JSON.stringify({ ...map(), tone }))).tone).toEqual(tone);
  });
});
