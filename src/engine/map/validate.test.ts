import { describe, expect, it } from 'vitest';
import { docFromMap, mapFromDoc, setAudioSource } from '../editor/doc';
import { bachPreludeDemo } from './demo';
import { isCoverImage, isDifficulty, isMapColors, MAX_COVER_CHARS, parseKlaviMap } from './validate';

describe('parseKlaviMap', () => {
  it('accepts a map exported by the editor, audio track included', () => {
    const map = mapFromDoc(setAudioSource(docFromMap(bachPreludeDemo()), { id: 1, fileName: 'bach.ogg', durationMs: 60_000 }));
    const parsed = parseKlaviMap(JSON.parse(JSON.stringify(map)));
    expect(parsed).toEqual(map);
  });

  it('keeps a cover image and drops anything else in its place', () => {
    const cover = 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const withCover = (value: unknown) => ({ ...bachPreludeDemo(), meta: { ...bachPreludeDemo().meta, cover: value } });
    expect(parseKlaviMap(withCover(cover)).meta.cover).toBe(cover);
    for (const bad of ['https://example.com/cover.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,AAAA"); background: red', 42]) {
      const parsed = parseKlaviMap(withCover(bad));
      expect(parsed.meta.title).toBe(bachPreludeDemo().meta.title);
      expect('cover' in parsed.meta).toBe(false);
    }
    expect(isCoverImage(`data:image/png;base64,${'A'.repeat(MAX_COVER_CHARS)}`)).toBe(false);
  });

  it('keeps the valid spans of a recorded pedal, sorted, and drops a pedal that is not a list', () => {
    const withPedal = (pedal: unknown) => ({ ...bachPreludeDemo(), pedal });
    expect(parseKlaviMap(withPedal([{ tick: 960, durationTicks: 480 }, { tick: 'x' }, { tick: 0, durationTicks: 240 }])).pedal).toEqual([
      { tick: 0, durationTicks: 240 },
      { tick: 960, durationTicks: 480 },
    ]);
    expect(parseKlaviMap(withPedal([])).pedal).toEqual([]);
    expect('pedal' in parseKlaviMap(withPedal('down'))).toBe(false);
    expect('pedal' in parseKlaviMap(bachPreludeDemo())).toBe(false);
  });

  it('keeps two hex colours, lowercased, and drops anything else in their place', () => {
    const withColors = (value: unknown) => ({ ...bachPreludeDemo(), meta: { ...bachPreludeDemo().meta, colors: value } });
    expect(parseKlaviMap(withColors(['#22E8FF', '#ff2bd6'])).meta.colors).toEqual(['#22e8ff', '#ff2bd6']);
    for (const bad of [['#22e8ff'], ['#22e8ff', '#ff2bd6', '#000000'], ['red', 'blue'], ['#22e8ff', '#fff'], ['#22e8ff', '#ff2bd6); background: url(x)'], '#22e8ff', 7]) {
      expect('colors' in parseKlaviMap(withColors(bad)).meta).toBe(false);
      expect(isMapColors(bad)).toBe(false);
    }
  });

  it('keeps a difficulty from 1 to 5 and drops anything else in its place', () => {
    const withDifficulty = (value: unknown) => ({ ...bachPreludeDemo(), meta: { ...bachPreludeDemo().meta, difficulty: value } });
    expect(parseKlaviMap(withDifficulty(1)).meta.difficulty).toBe(1);
    expect(parseKlaviMap(withDifficulty(5)).meta.difficulty).toBe(5);
    for (const bad of [0, 6, 2.5, '3', null, Number.NaN]) {
      expect('difficulty' in parseKlaviMap(withDifficulty(bad)).meta).toBe(false);
    }
    expect(isDifficulty(3)).toBe(true);
  });

  it('rejects things that are not maps, with a readable reason', () => {
    expect(() => parseKlaviMap(null)).toThrow('Not a Klavi map');
    expect(() => parseKlaviMap({ ...bachPreludeDemo(), formatVersion: 2 })).toThrow('format 2');
    const broken = bachPreludeDemo();
    (broken.parts[0]!.notes[0] as unknown as Record<string, unknown>).tick = 'soon';
    expect(() => parseKlaviMap(broken)).toThrow('invalid note');
  });
});
