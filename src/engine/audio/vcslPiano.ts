import { Instrument, type SmplrGroup, type SmplrPreset, type SmplrRegion } from 'smplr';

/**
 * Pianos from the Versilian Community Sample Library (CC0), hosted next to
 * smplr's other samples.
 *
 * smplr has a Versilian loader, but its SFZ reader ignores what these pianos
 * rely on: release samples (`trigger=release`), separate sample sets for the
 * sustain pedal up and down (`locc64`/`hicc64`), pedal noises triggered by the
 * pedal itself (`on_locc64`), and round robins whose count is written on each
 * region. Played through it, every key-down would also fire the key-off noise
 * and both pedal sets. So we read the SFZ ourselves and keep what a key-down
 * should play: the pedal-up attack samples (AudioEngine handles the pedal by
 * holding notes), with round robins taking turns.
 */

export const VCSL_BASE_URL = 'https://smpldsnds.github.io/sgossner-vcsl';

/** Rate the samples were recorded at; SFZ `offset` counts frames at this rate. */
const SAMPLE_RATE = 48000;

type Opcodes = Record<string, string>;

/** `<header>` or `key=value`. A value runs to the next `key=` on the line, since sample paths contain spaces. */
const TOKEN = /<(\w+)>|(\w+)=(.*?)(?=\s+\w+=|\s*<|\s*$)/g;

interface SfzRegion {
  /** Index of the SFZ `<group>` it belongs to (round robins only alternate within one). */
  group: number;
  op: Opcodes;
}

/** The regions of an SFZ, each with its group's and the global opcodes merged in. */
function parseSfz(text: string): SfzRegion[] {
  const regions: SfzRegion[] = [];
  let global: Opcodes = {};
  let group: Opcodes = {};
  let current: Opcodes = global;
  let groupIndex = -1;
  let inRegion = false;
  const close = () => {
    if (inRegion) regions.push({ group: groupIndex, op: { ...global, ...group, ...current } });
    inRegion = false;
  };
  for (const raw of text.split('\n')) {
    const comment = raw.indexOf('//');
    const line = comment >= 0 ? raw.slice(0, comment) : raw;
    for (const m of line.matchAll(TOKEN)) {
      const header = m[1];
      if (header) {
        close();
        if (header === 'region') {
          inRegion = true;
          current = {};
        } else if (header === 'group') {
          groupIndex++;
          group = {};
          current = group;
        } else {
          // <control>, <global>, <master>: defaults for everything after.
          global = { ...global };
          current = global;
        }
      } else if (m[2]) {
        current[m[2]] = m[3]!.trim();
      }
    }
  }
  close();
  return regions;
}

function num(op: Opcodes, key: string): number | undefined {
  const v = op[key];
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** Whether a key-down with the pedal up plays this region. */
function playsOnKeyDown(op: Opcodes): boolean {
  const trigger = op.trigger ?? 'attack';
  if (trigger !== 'attack') return false; // release samples, legato-only layers
  if (Object.keys(op).some((k) => k.startsWith('on_lo') || k.startsWith('on_hi'))) return false; // fired by a controller, not a key
  const cc64 = [num(op, 'locc64') ?? 0, num(op, 'hicc64') ?? 127];
  return cc64[0] <= 0 && 0 <= cc64[1]; // pedal-down sets need CC64 > 0
}

function toRegion(op: Opcodes, gainDb: number): SmplrRegion | null {
  const sample = op.sample;
  if (!sample) return null;
  const key = num(op, 'key');
  const lokey = num(op, 'lokey') ?? key ?? 0;
  const hikey = num(op, 'hikey') ?? key ?? 127;
  if (lokey > hikey) return null;
  const region: SmplrRegion = {
    sample: sample.replace(/\\/g, '/').replace(/\.\w+$/, ''),
    keyRange: [lokey, hikey],
    pitch: num(op, 'pitch_keycenter') ?? key ?? lokey,
  };
  const lovel = num(op, 'lovel');
  const hivel = num(op, 'hivel');
  if (lovel !== undefined || hivel !== undefined) region.velRange = [lovel ?? 0, hivel ?? 127];
  const volume = (num(op, 'volume') ?? 0) + gainDb; // dB, in SFZ and smplr alike
  if (volume !== 0) region.volume = volume;
  const tune = num(op, 'tune'); // cents; smplr's tune is semitones
  if (tune !== undefined) region.tune = tune / 100;
  const attack = num(op, 'ampeg_attack');
  if (attack !== undefined) region.ampAttack = attack;
  const decay = num(op, 'ampeg_decay');
  if (decay !== undefined) region.ampDecay = decay;
  const sustain = num(op, 'ampeg_sustain'); // percent; smplr's is 0…1
  if (sustain !== undefined) region.ampSustain = sustain / 100;
  const release = num(op, 'ampeg_release');
  if (release !== undefined) region.ampRelease = release;
  const offset = num(op, 'offset'); // frames; smplr's is seconds
  if (offset !== undefined && offset > 0) region.offset = offset / SAMPLE_RATE;
  const seqPosition = num(op, 'seq_position');
  if (seqPosition !== undefined) region.seqPosition = seqPosition;
  return region;
}

/**
 * A smplr preset for a VCSL piano SFZ: the regions a key-down plays with the
 * pedal up. Regions that take turns (`seq_length`) get one smplr group per
 * key and velocity range, limited to that range, because smplr advances a
 * group's round-robin counter on every note the group matches. `gainDb` is
 * added to every region's volume. A region whose sample is in `missing`
 * plays the nearest available sample instead (see `standIn`).
 */
export function vcslPianoPreset(
  sfzText: string,
  baseUrl: string,
  { gainDb = 0, missing = [] }: { gainDb?: number; missing?: readonly string[] } = {},
): SmplrPreset {
  const plain: SmplrRegion[] = [];
  const turns = new Map<string, SmplrGroup>();
  for (const { group, op } of parseSfz(sfzText)) {
    if (!playsOnKeyDown(op)) continue;
    const region = toRegion(op, gainDb);
    if (!region) continue;
    const seqLength = num(op, 'seq_length') ?? 1;
    if (seqLength <= 1) {
      delete region.seqPosition; // with nothing to alternate with, position 1 plays every time
      if ((num(op, 'seq_position') ?? 1) === 1) plain.push(region);
      continue;
    }
    const keyRange = region.keyRange!;
    const velRange = region.velRange ?? [0, 127];
    const id = `${group}:${keyRange.join('-')}:${velRange.join('-')}:${seqLength}`;
    let set = turns.get(id);
    if (!set) {
      set = { keyRange, velRange, seqLength, regions: [] };
      turns.set(id, set);
    }
    set.regions.push(region);
  }
  const groups = [{ regions: plain }, ...turns.values()];
  if (missing.length > 0) standIn(groups, new Set(missing));
  return {
    samples: { baseUrl, formats: ['ogg', 'm4a'] },
    groups: groups.filter((g) => g.regions.length > 0),
  };
}

/**
 * Give each region whose sample is missing the nearest available one (by
 * pitch, among samples for the middle of its velocity range), pitch-shifted
 * over the region's own keys, so those keys still sound. Regions with nothing
 * to stand in are dropped.
 */
function standIn(groups: SmplrGroup[], missing: ReadonlySet<string>): void {
  const available = groups.flatMap((g) => g.regions).filter((r) => !missing.has(r.sample));
  for (const group of groups) {
    group.regions = group.regions.flatMap((region) => {
      if (!missing.has(region.sample)) return [region];
      const [lo, hi] = region.velRange ?? [0, 127];
      const mid = (lo + hi) / 2;
      const atVelocity = available.filter((r) => !r.velRange || (r.velRange[0] <= mid && mid <= r.velRange[1]));
      const pool = atVelocity.length > 0 ? atVelocity : available;
      let best: SmplrRegion | undefined;
      for (const r of pool) if (!best || Math.abs(r.pitch! - region.pitch!) < Math.abs(best.pitch! - region.pitch!)) best = r;
      if (!best) return [];
      // What belongs to the sample (pitch, tuning, level, start, decay) comes
      // with it; the keys, velocities and release stay this region's.
      const patched: SmplrRegion = { ...region, sample: best.sample };
      for (const key of SAMPLE_FIELDS) {
        if (best[key] === undefined) delete patched[key];
        else Object.assign(patched, { [key]: best[key] });
      }
      return [patched];
    });
  }
}

const SAMPLE_FIELDS = ['pitch', 'volume', 'tune', 'offset', 'ampDecay', 'ampSustain'] as const;

/** The folder an instrument's SFZ sits in, which its sample paths are relative to. */
function folderOf(instrument: string): string {
  return `${VCSL_BASE_URL}/${instrument.slice(0, instrument.lastIndexOf('/') + 1)}`;
}

/**
 * Samples an SFZ names that the host doesn't have (smplr counts a failed
 * sample as loaded and plays nothing). Every other sample of the pianos in
 * sounds.ts was checked to load (December 2026).
 */
const MISSING_SAMPLES: Record<string, readonly string[]> = {
  // Its only samples for the top eight keys (F7–C8).
  'Chordophones/Zithers/Upright Piano, Yamaha': [
    'Upright Piano, Yamaha/Sustains/Upright1_Sus_G6_vl1_rr1',
    'Upright Piano, Yamaha/Sustains/Upright1_Sus_G6_vl3_rr2',
  ],
};

/** smplr instrument for a VCSL piano, e.g. `Chordophones/Zithers/Grand Piano, Steinway B`. */
export const VcslPiano = Instrument<{ instrument: string; gainDb: number }>((_ctx, options, smplr) =>
  fetch(`${VCSL_BASE_URL}/${options.instrument}.sfz`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    })
    .then((sfz) =>
      smplr.loadInstrument(
        vcslPianoPreset(sfz, folderOf(options.instrument), {
          gainDb: options.gainDb,
          missing: MISSING_SAMPLES[options.instrument],
        }),
      ),
    ),
);
