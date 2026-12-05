import { describe, expect, it } from 'vitest';
import { vcslPianoPreset } from './vcslPiano';

const BASE = 'https://example.test/Zithers/';

// Shaped like the VCSL piano SFZs: damped keys, undamped top keys, a pedal-down
// copy, release samples, pedal noises and per-region round robins.
const SFZ = `// Generation Options: --volume 5

<group>
trigger=attack
ampeg_attack=0.004000
ampeg_release=0.400000
locc64=0
hicc64=64

<region>
lovel=0
hivel=65
sample=Grand Piano, Test/NoSus/Piano_A#0_vl1.wav
pitch_keycenter=22
lokey=21
hikey=23
volume=1.5
tune=-12
offset=480

<region>
lovel=66
hivel=127
sample=Grand Piano, Test/NoSus/Piano_A#0_vl2.wav
pitch_keycenter=22
lokey=21
hikey=23
ampeg_decay=5
ampeg_sustain=0

<group>
ampeg_release=10.000000

<region>
sample=Grand Piano, Test/NoSus/Piano_C8.wav
pitch_keycenter=108
lokey=106
hikey=108

<group>
locc64=65
hicc64=127

<region>
sample=Grand Piano, Test/Sus/Piano_A#0.wav
pitch_keycenter=22
lokey=21
hikey=23

<group>
trigger=release
rt_decay=3

<region>
sample=Grand Piano, Test/Rel/Rel_A#0.wav
pitch_keycenter=22
lokey=21
hikey=23

<group>
lokey=127
hikey=0
on_locc64=65
on_hicc64=127

<region>
sample=Grand Piano, Test/Pedal/Down.wav

<group>
trigger=attack

<region>
seq_length=2
seq_position=1
lovel=0
hivel=65
sample=Grand Piano, Test/RR/C1_rr1.wav
pitch_keycenter=24
lokey=24
hikey=26

<region>
seq_length=2
seq_position=2
lovel=0
hivel=65
sample=Grand Piano, Test/RR/C1_rr2.wav
pitch_keycenter=24
lokey=24
hikey=26

<region>
//seq_length=2
//seq_position=2
lovel=66
hivel=127
sample=Grand Piano, Test/RR/C1_loud.wav
pitch_keycenter=24
lokey=24
hikey=26
`;

describe('vcslPianoPreset', () => {
  const preset = vcslPianoPreset(SFZ, BASE);
  const all = preset.groups.flatMap((g) => g.regions);
  const samples = all.map((r) => r.sample);

  it('loads samples from the SFZ folder without their extension', () => {
    expect(preset.samples).toEqual({ baseUrl: BASE, formats: ['ogg', 'm4a'] });
    expect(samples).toContain('Grand Piano, Test/NoSus/Piano_A#0_vl1');
  });

  it('keeps only what a key-down plays with the pedal up', () => {
    expect(samples.sort()).toEqual([
      'Grand Piano, Test/NoSus/Piano_A#0_vl1',
      'Grand Piano, Test/NoSus/Piano_A#0_vl2',
      'Grand Piano, Test/NoSus/Piano_C8',
      'Grand Piano, Test/RR/C1_loud',
      'Grand Piano, Test/RR/C1_rr1',
      'Grand Piano, Test/RR/C1_rr2',
    ]);
  });

  it('converts SFZ units to smplr units and inherits group opcodes', () => {
    const soft = all.find((r) => r.sample.endsWith('vl1'))!;
    expect(soft).toMatchObject({
      keyRange: [21, 23],
      pitch: 22,
      velRange: [0, 65],
      volume: 1.5,
      tune: -0.12,
      ampAttack: 0.004,
      ampRelease: 0.4,
      offset: 0.01,
    });
    const loud = all.find((r) => r.sample.endsWith('vl2'))!;
    expect(loud).toMatchObject({ ampDecay: 5, ampSustain: 0 });
    const top = all.find((r) => r.sample.endsWith('C8'))!;
    expect(top.ampRelease).toBe(10);
    expect(top.velRange).toBeUndefined();
  });

  it('gives each set of round robins its own group, limited to its keys and velocities', () => {
    const turns = preset.groups.filter((g) => g.seqLength !== undefined);
    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ keyRange: [24, 26], velRange: [0, 65], seqLength: 2 });
    expect(turns[0]!.regions.map((r) => [r.sample, r.seqPosition])).toEqual([
      ['Grand Piano, Test/RR/C1_rr1', 1],
      ['Grand Piano, Test/RR/C1_rr2', 2],
    ]);
    // A commented-out round robin is a plain region that always plays.
    const loud = all.find((r) => r.sample.endsWith('C1_loud'))!;
    expect(loud.seqPosition).toBeUndefined();
    expect(preset.groups[0]!.regions).toContain(loud);
  });

  it('adds the gain to every region, whether or not it had a volume', () => {
    const louder = vcslPianoPreset(SFZ, BASE, { gainDb: 6 }).groups.flatMap((g) => g.regions);
    expect(louder.find((r) => r.sample.endsWith('vl1'))!.volume).toBe(7.5);
    expect(louder.find((r) => r.sample.endsWith('C8'))!.volume).toBe(6);
  });

  it('plays the nearest available sample at the same velocity in place of a missing one', () => {
    const missing = ['Grand Piano, Test/NoSus/Piano_C8', 'Grand Piano, Test/RR/C1_rr1'];
    const regions = vcslPianoPreset(SFZ, BASE, { missing }).groups.flatMap((g) => g.regions);
    expect(regions.map((r) => r.sample)).not.toEqual(expect.arrayContaining([missing[0]]));
    // C8's keys keep their range and long release but play C1's soft take (the
    // nearest pitch among samples for velocity 63.5, the middle of its range;
    // the loud C1 starts at 66), shifted up from its pitch.
    const top = regions.find((r) => r.keyRange![0] === 106)!;
    expect(top).toMatchObject({ sample: 'Grand Piano, Test/RR/C1_rr2', pitch: 24, keyRange: [106, 108], ampRelease: 10 });
    expect(top.velRange).toBeUndefined();
    // A missing round robin takes its sibling's sample and keeps its turn.
    const rr = regions.find((r) => r.seqPosition === 1)!;
    expect(rr).toMatchObject({ sample: 'Grand Piano, Test/RR/C1_rr2', keyRange: [24, 26], velRange: [0, 65] });
  });

  it('leaves out a region with no sample', () => {
    expect(vcslPianoPreset('<group>\n<region>\nlokey=1\nhikey=2\n', BASE).groups).toEqual([]);
  });
});
