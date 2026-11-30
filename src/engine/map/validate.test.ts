import { describe, expect, it } from 'vitest';
import { docFromMap, mapFromDoc, setAudioSource } from '../editor/doc';
import { bachPreludeDemo } from './demo';
import { parseKlaviMap } from './validate';

describe('parseKlaviMap', () => {
  it('accepts a map exported by the editor, audio track included', () => {
    const map = mapFromDoc(setAudioSource(docFromMap(bachPreludeDemo()), { id: 1, fileName: 'bach.ogg', durationMs: 60_000 }));
    const parsed = parseKlaviMap(JSON.parse(JSON.stringify(map)));
    expect(parsed).toEqual(map);
  });

  it('rejects things that are not maps, with a readable reason', () => {
    expect(() => parseKlaviMap(null)).toThrow('Not a Klavi map');
    expect(() => parseKlaviMap({ ...bachPreludeDemo(), formatVersion: 2 })).toThrow('format 2');
    const broken = bachPreludeDemo();
    (broken.parts[0]!.notes[0] as unknown as Record<string, unknown>).tick = 'soon';
    expect(() => parseKlaviMap(broken)).toThrow('invalid note');
  });
});
