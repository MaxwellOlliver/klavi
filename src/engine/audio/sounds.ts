/**
 * The instrument sounds the player can choose from. Pure data (no smplr
 * import) so the store and the UI can use it; AudioEngine turns a SoundInfo
 * into a loaded instrument.
 */

export type SoundId =
  | 'grand'
  | 'steinway'
  | 'kawai'
  | 'kawailegacy'
  | 'knightupright'
  | 'yamahaupright'
  | 'bright'
  | 'honkytonk'
  | 'tine'
  | 'wurlitzer'
  | 'cp80'
  | 'pianet'
  | 'fm'
  | 'harpsichord'
  | 'clavinet'
  | 'organ';

export type SoundGroup = 'Acoustic pianos' | 'Electric pianos' | 'Other keyboards';

/** Where the samples come from (each maps onto a smplr instrument). */
export type SoundSource =
  /** smplr SplendidGrandPiano: multi-sampled concert grand. */
  | { kind: 'grand' }
  /** smplr ElectricPiano: SFZ sample sets of vintage electric pianos. */
  | { kind: 'electric'; instrument: 'CP80' | 'PianetT' | 'WurlitzerEP200' | 'TX81Z' }
  /** smplr Soundfont: General MIDI instruments (MusyngKite). */
  | { kind: 'soundfont'; instrument: string }
  /**
   * A Versilian Community Sample Library piano (CC0), read by vcslPiano.ts;
   * `instrument` is its SFZ path. `gainDb` brings it to the grand's loudness
   * (measured at C2, C4 and C6, soft to hard), so switching sounds keeps the level.
   */
  | { kind: 'versilian'; instrument: string; gainDb: number };

export interface SoundInfo {
  id: SoundId;
  name: string;
  group: SoundGroup;
  /** One line on what it sounds like. */
  description: string;
  source: SoundSource;
}

export const SOUNDS: readonly SoundInfo[] = [
  { id: 'grand', name: 'Grand piano', group: 'Acoustic pianos', description: 'Concert grand, sampled at many velocities.', source: { kind: 'grand' } },
  { id: 'steinway', name: 'Steinway B grand', group: 'Acoustic pianos', description: 'Steinway Model B grand, recorded close up.', source: { kind: 'versilian', instrument: 'Chordophones/Zithers/Grand Piano, Steinway B', gainDb: 6.5 } },
  { id: 'kawai', name: 'Kawai grand', group: 'Acoustic pianos', description: 'Kawai grand with six velocity layers, from soft to hard.', source: { kind: 'versilian', instrument: 'Chordophones/Zithers/Grand Piano, Kawai', gainDb: 9 } },
  { id: 'kawailegacy', name: 'Kawai grand (older set)', group: 'Acoustic pianos', description: 'An earlier, smaller recording of the Kawai. Loads faster.', source: { kind: 'versilian', instrument: 'Chordophones/Zithers/Grand Piano, Kawai - Legacy', gainDb: 7.5 } },
  { id: 'knightupright', name: 'Knight upright', group: 'Acoustic pianos', description: 'Small upright piano, closer and boxier than a grand.', source: { kind: 'versilian', instrument: 'Chordophones/Zithers/Upright Piano, Knight', gainDb: 1.5 } },
  { id: 'yamahaupright', name: 'Yamaha upright', group: 'Acoustic pianos', description: 'Upright piano whose repeated notes alternate between two takes.', source: { kind: 'versilian', instrument: 'Chordophones/Zithers/Upright Piano, Yamaha', gainDb: 7 } },
  { id: 'bright', name: 'Bright piano', group: 'Acoustic pianos', description: 'A brighter acoustic piano that cuts through.', source: { kind: 'soundfont', instrument: 'bright_acoustic_piano' } },
  { id: 'honkytonk', name: 'Honky-tonk piano', group: 'Acoustic pianos', description: 'Slightly detuned saloon upright.', source: { kind: 'soundfont', instrument: 'honkytonk_piano' } },
  { id: 'tine', name: 'Tine electric piano', group: 'Electric pianos', description: 'Mellow, bell-like Rhodes-style electric piano.', source: { kind: 'soundfont', instrument: 'electric_piano_1' } },
  { id: 'wurlitzer', name: 'Wurlitzer', group: 'Electric pianos', description: 'Reedy electric piano that barks when played hard.', source: { kind: 'electric', instrument: 'WurlitzerEP200' } },
  { id: 'cp80', name: 'Electric grand (CP-80)', group: 'Electric pianos', description: 'Electro-acoustic stage grand from the late 70s.', source: { kind: 'electric', instrument: 'CP80' } },
  { id: 'pianet', name: 'Pianet', group: 'Electric pianos', description: 'Short, percussive 60s electric piano.', source: { kind: 'electric', instrument: 'PianetT' } },
  { id: 'fm', name: 'FM electric piano', group: 'Electric pianos', description: 'Glassy 80s digital electric piano.', source: { kind: 'electric', instrument: 'TX81Z' } },
  { id: 'harpsichord', name: 'Harpsichord', group: 'Other keyboards', description: 'Plucked strings, no dynamics.', source: { kind: 'soundfont', instrument: 'harpsichord' } },
  { id: 'clavinet', name: 'Clavinet', group: 'Other keyboards', description: 'Funky, percussive keyboard.', source: { kind: 'soundfont', instrument: 'clavinet' } },
  { id: 'organ', name: 'Drawbar organ', group: 'Other keyboards', description: 'Sustains while held; no piano decay.', source: { kind: 'soundfont', instrument: 'drawbar_organ' } },
];

export const DEFAULT_SOUND: SoundId = 'grand';

export const SOUND_GROUPS: readonly SoundGroup[] = ['Acoustic pianos', 'Electric pianos', 'Other keyboards'];

const BY_ID = new Map(SOUNDS.map((s) => [s.id, s]));

export function isSoundId(value: unknown): value is SoundId {
  return typeof value === 'string' && BY_ID.has(value as SoundId);
}

export function soundInfo(id: SoundId): SoundInfo {
  return BY_ID.get(id) ?? BY_ID.get(DEFAULT_SOUND)!;
}
