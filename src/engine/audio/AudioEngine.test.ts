import { describe, expect, it } from 'vitest';
import { AudioEngine, type Instrument, type InstrumentFactory } from './AudioEngine';
import { DEFAULT_SOUND, isSoundId, SOUNDS } from './sounds';

interface FakeInstrument extends Instrument {
  sound: string;
  started: number[];
  disposed: boolean;
  finish(): void;
  fail(): void;
}

function setup() {
  const made: FakeInstrument[] = [];
  const factory: InstrumentFactory = (_ctx, sound) => {
    let finish = () => {};
    let fail = () => {};
    const ready = new Promise<void>((resolve, reject) => {
      finish = resolve;
      fail = () => reject(new Error('network'));
    });
    const fake: FakeInstrument = {
      sound: sound.id,
      started: [],
      disposed: false,
      ready,
      finish: () => finish(),
      fail: () => fail(),
      start: (e) => {
        fake.started.push(Number(typeof e === 'object' ? e.note : e));
        return () => {};
      },
      stop: () => {},
      dispose: () => {
        fake.disposed = true;
      },
    };
    made.push(fake);
    return fake;
  };
  const ctx = { state: 'running' } as unknown as AudioContext;
  return { engine: new AudioEngine(ctx, factory), made };
}

describe('sound catalog', () => {
  it('has unique ids and a default', () => {
    expect(new Set(SOUNDS.map((s) => s.id)).size).toBe(SOUNDS.length);
    expect(isSoundId(DEFAULT_SOUND)).toBe(true);
    expect(isSoundId('kazoo')).toBe(false);
  });
});

describe('AudioEngine sound switching', () => {
  it('loads the grand piano by default', async () => {
    const { engine, made } = setup();
    const loading = engine.load();
    expect(engine.isLoaded).toBe(false);
    made[0]!.finish();
    await loading;
    expect(engine.playingSound).toBe('grand');
    engine.noteOn(60, 80);
    expect(made[0]!.started).toEqual([60]);
  });

  it('keeps playing the old sound until the new one has loaded', async () => {
    const { engine, made } = setup();
    const first = engine.load();
    made[0]!.finish();
    await first;

    engine.setSound('wurlitzer');
    const second = engine.load();
    engine.noteOn(62, 80); // still the grand
    expect(made[0]!.started).toEqual([62]);
    made[1]!.finish();
    await second;
    engine.noteOn(64, 80);
    expect(made[1]!.started).toEqual([64]);
    expect(made[0]!.disposed).toBe(true);
    expect(engine.playingSound).toBe('wurlitzer');
  });

  it('lets a later choice overtake one still loading', async () => {
    const { engine, made } = setup();
    const first = engine.load();
    made[0]!.finish();
    await first;

    engine.setSound('wurlitzer');
    const toWurlitzer = engine.load();
    engine.setSound('fm');
    const toFm = engine.load();
    made[1]!.finish(); // the Wurlitzer arrives first, but it's no longer wanted
    let settled = false;
    void toWurlitzer.then(() => (settled = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false); // waits for the FM piano
    expect(made[1]!.disposed).toBe(true);
    expect(engine.playingSound).toBe('grand');

    made[2]!.finish();
    await Promise.all([toWurlitzer, toFm]);
    expect(engine.playingSound).toBe('fm');
  });

  it('drops a load when the choice goes back to the sound already playing', async () => {
    const { engine, made } = setup();
    const first = engine.load();
    made[0]!.finish();
    await first;

    engine.setSound('organ');
    const toOrgan = engine.load();
    engine.setSound('grand');
    made[1]!.finish();
    await toOrgan;
    expect(made[1]!.disposed).toBe(true);
    expect(engine.playingSound).toBe('grand');
  });

  it('keeps the current sound when the new one fails to load', async () => {
    const { engine, made } = setup();
    const first = engine.load();
    made[0]!.finish();
    await first;

    engine.setSound('cp80');
    const failing = engine.load();
    made[1]!.fail();
    await expect(failing).rejects.toThrow('network');
    expect(engine.playingSound).toBe('grand');
    engine.noteOn(60, 80);
    expect(made[0]!.started).toEqual([60]);
  });
});
