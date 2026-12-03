import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { bachPreludeDemo } from './demo';
import { packKlavi, unpackKlavi } from './klaviPackage';
import type { KlaviMap } from './types';

const withAudio = (fileName: string): KlaviMap => ({
  ...bachPreludeDemo(),
  audio: { fileName, gain: 0.8, clips: [{ sourceStartMs: 0, sourceEndMs: 4000, startMs: 0, rate: 1 }] },
});
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);

describe('klavi packages', () => {
  it('round-trips a map with its audio file', () => {
    const map = withAudio('song.mp3');
    const audio = { name: 'song.mp3', bytes: bytes(5000) };
    const out = unpackKlavi(packKlavi(map, audio));
    expect(out.map).toEqual(map);
    expect(out.audio?.name).toBe('song.mp3');
    expect(Array.from(out.audio!.bytes)).toEqual(Array.from(audio.bytes));
  });

  it('round-trips a map without audio', () => {
    const out = unpackKlavi(packKlavi(bachPreludeDemo(), null));
    expect(out.map.meta.title).toBe(bachPreludeDemo().meta.title);
    expect(out.audio).toBeNull();
  });

  it('packs no audio for a map without an audio track, even if a file is given', () => {
    const out = unpackKlavi(packKlavi(bachPreludeDemo(), { name: 'stray.mp3', bytes: bytes(10) }));
    expect(out.audio).toBeNull();
  });

  it('gives no audio when the map has a track but the file was left out', () => {
    const out = unpackKlavi(packKlavi(withAudio('song.mp3'), null));
    expect(out.map.audio?.fileName).toBe('song.mp3');
    expect(out.audio).toBeNull();
  });

  it("finds the audio file even if it was renamed inside the package", () => {
    const map = withAudio('song.mp3');
    const zip = zipSync({ 'map.json': strToU8(JSON.stringify(map)), 'audio/renamed.mp3': bytes(20) });
    expect(unpackKlavi(zip).audio?.name).toBe('song.mp3');
  });

  it('keeps a file name with slashes inside the audio folder', () => {
    const map = withAudio('../../evil/song.mp3');
    const out = unpackKlavi(packKlavi(map, { name: map.audio!.fileName, bytes: bytes(8) }));
    expect(out.audio?.bytes.length).toBe(8);
  });

  it('explains what is wrong with a file that is not a package', () => {
    expect(() => unpackKlavi(strToU8('not a zip at all'))).toThrow(/not a zip/);
    expect(() => unpackKlavi(zipSync({ 'other.txt': strToU8('hi') }))).toThrow(/no map\.json/);
  });
});
