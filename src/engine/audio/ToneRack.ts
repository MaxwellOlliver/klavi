import { Reverb } from 'smplr';
import { DEFAULT_TONE, delaySeconds, MAX_DELAY_S, type MapTone } from '../map/tone';

/** What the AudioEngine needs from the effects; narrowed so tests can fake it. */
export interface ToneChain {
  /** Instruments play into this. */
  readonly input: AudioNode;
  /** Set the effects. `bpm` is the tempo the song is heard at, for tempo-synced delays. */
  apply(tone: MapTone | undefined, bpm: number): void;
  dispose(): void;
}

/** Every gain and time in the rack, worked out from a tone. Pure, so it can be tested without Web Audio. */
export interface ToneSettings {
  eq: { low: number; mid: number; high: number };
  chorus: { dry: number; wet: number; rate: number; depthS: number };
  delay: { dry: number; wet: number; timeS: number; feedback: number; highCut: number; pingPong: boolean };
  reverb: { dry: number; wet: number; decay: number; damping: number; bandwidth: number; preDelayS: number };
}

const CHORUS_BASE_S = 0.012;
const CHORUS_MAX_DEPTH_S = 0.0045;
/** The Dattorro tank scales its wet output by 0.6; this brings it back up so Mix means what it says. */
const REVERB_MAKEUP = 1.5;

/** Equal-power crossfade: at 50% both sides are at −3 dB, so turning Mix doesn't dip the level. */
function crossfade(mix: number, on: boolean): { dry: number; wet: number } {
  if (!on) return { dry: 1, wet: 0 };
  const m = Math.min(1, Math.max(0, mix));
  return { dry: Math.cos((m * Math.PI) / 2), wet: Math.sin((m * Math.PI) / 2) };
}

export function toneSettings(tone: MapTone | undefined, bpm: number): ToneSettings {
  const t = tone ?? DEFAULT_TONE;
  const eqOn = t.eq.on;
  const reverb = crossfade(t.reverb.mix, t.reverb.on);
  return {
    eq: { low: eqOn ? t.eq.low : 0, mid: eqOn ? t.eq.mid : 0, high: eqOn ? t.eq.high : 0 },
    chorus: { ...crossfade(t.chorus.mix, t.chorus.on), rate: t.chorus.rate, depthS: t.chorus.depth * CHORUS_MAX_DEPTH_S },
    delay: {
      ...crossfade(t.delay.mix, t.delay.on),
      timeS: delaySeconds(t.delay, bpm),
      feedback: Math.min(0.9, Math.max(0, t.delay.feedback)),
      highCut: t.delay.highCut,
      pingPong: t.delay.pingPong,
    },
    reverb: {
      dry: reverb.dry,
      wet: reverb.wet * REVERB_MAKEUP,
      // The tank's feedback: 0.1 is a small room, 0.92 a long hall (1 would ring forever).
      decay: 0.1 + t.reverb.size * 0.82,
      damping: 0.005 + t.reverb.damping * 0.7,
      bandwidth: 0.9999 - t.reverb.damping * 0.35,
      preDelayS: t.reverb.preDelayMs / 1000,
    },
  };
}

/** Time constant for parameter changes: quick, but long enough not to click. */
const SMOOTH_S = 0.03;

/**
 * The effects the instrument plays through, in series:
 *
 *   input → EQ (low shelf, mid bell, high shelf) → chorus → delay → reverb → destination
 *
 * Each of chorus, delay and reverb blends its own dry and wet signals, like a
 * pedal. The dry path is only gains and filters (no delay), so live notes are
 * heard as soon as before. A module that's off has its wet gain at 0 and its
 * dry at 1, so turning it on or off never reconnects anything (no clicks).
 *
 * The reverb is smplr's Dattorro plate (an AudioWorklet); until its worklet
 * has loaded, or where AudioWorklet isn't available, the reverb is silent and
 * everything else still plays.
 */
export class ToneRack implements ToneChain {
  readonly input: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly lfo: OscillatorNode;
  private readonly output: GainNode;

  private readonly low: BiquadFilterNode;
  private readonly mid: BiquadFilterNode;
  private readonly high: BiquadFilterNode;

  private readonly chorusDry: GainNode;
  private readonly chorusWet: GainNode;
  private readonly chorusL: DelayNode;
  private readonly chorusR: DelayNode;
  private readonly lfoL: GainNode;
  private readonly lfoR: GainNode;

  private readonly delayDry: GainNode;
  private readonly delayWet: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly cutL: BiquadFilterNode;
  private readonly cutR: BiquadFilterNode;
  private readonly sendL: GainNode;
  private readonly sendR: GainNode;
  /** Feedback: each line into itself (normal) or into the other (ping-pong). */
  private readonly fbLL: GainNode;
  private readonly fbRR: GainNode;
  private readonly fbLR: GainNode;
  private readonly fbRL: GainNode;

  private readonly reverbDry: GainNode;
  private readonly reverbWet: GainNode;
  private readonly reverb: ReturnType<typeof Reverb> | null;
  private settings: ToneSettings;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode = ctx.destination,
  ) {
    const gain = (value = 1) => this.track(new GainNode(ctx, { gain: value }));
    const filter = (type: BiquadFilterType, frequency: number, Q = 0.7) => this.track(new BiquadFilterNode(ctx, { type, frequency, Q }));

    this.input = gain();
    this.output = gain();

    // EQ
    this.low = filter('lowshelf', 180);
    this.mid = filter('peaking', 1100, 0.8);
    this.high = filter('highshelf', 5200);
    this.input.connect(this.low).connect(this.mid).connect(this.high);

    // Chorus: two short delays swept by one LFO in opposite directions, left and right.
    const chorusIn = this.high;
    const chorusOut = gain();
    this.chorusDry = gain();
    this.chorusWet = gain(0);
    this.chorusL = this.track(new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: CHORUS_BASE_S }));
    this.chorusR = this.track(new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: CHORUS_BASE_S }));
    const chorusMerge = this.track(new ChannelMergerNode(ctx, { numberOfInputs: 2 }));
    this.lfo = this.track(new OscillatorNode(ctx, { type: 'sine', frequency: DEFAULT_TONE.chorus.rate }));
    this.lfoL = gain(0);
    this.lfoR = gain(0);
    this.lfo.connect(this.lfoL).connect(this.chorusL.delayTime);
    this.lfo.connect(this.lfoR).connect(this.chorusR.delayTime);
    this.lfo.start();
    chorusIn.connect(this.chorusDry).connect(chorusOut);
    chorusIn.connect(this.chorusL).connect(chorusMerge, 0, 0);
    chorusIn.connect(this.chorusR).connect(chorusMerge, 0, 1);
    chorusMerge.connect(this.chorusWet).connect(chorusOut);

    // Delay: a stereo pair with a high cut in the loop, so echoes darken as they repeat.
    const delayOut = gain();
    this.delayDry = gain();
    this.delayWet = gain(0);
    this.delayL = this.track(new DelayNode(ctx, { maxDelayTime: MAX_DELAY_S + 0.1, delayTime: 0.3 }));
    this.delayR = this.track(new DelayNode(ctx, { maxDelayTime: MAX_DELAY_S + 0.1, delayTime: 0.3 }));
    this.cutL = filter('lowpass', 4500);
    this.cutR = filter('lowpass', 4500);
    this.sendL = gain();
    this.sendR = gain();
    this.fbLL = gain(0);
    this.fbRR = gain(0);
    this.fbLR = gain(0);
    this.fbRL = gain(0);
    const delayMerge = this.track(new ChannelMergerNode(ctx, { numberOfInputs: 2 }));
    chorusOut.connect(this.delayDry).connect(delayOut);
    chorusOut.connect(this.sendL).connect(this.delayL).connect(this.cutL);
    chorusOut.connect(this.sendR).connect(this.delayR).connect(this.cutR);
    this.cutL.connect(delayMerge, 0, 0);
    this.cutR.connect(delayMerge, 0, 1);
    this.cutL.connect(this.fbLL).connect(this.delayL);
    this.cutR.connect(this.fbRR).connect(this.delayR);
    this.cutL.connect(this.fbLR).connect(this.delayR);
    this.cutR.connect(this.fbRL).connect(this.delayL);
    delayMerge.connect(this.delayWet).connect(delayOut);

    // Reverb
    this.reverbDry = gain();
    this.reverbWet = gain(0);
    delayOut.connect(this.reverbDry).connect(this.output);
    this.reverb = createReverb(ctx);
    if (this.reverb) {
      delayOut.connect(this.reverb.input);
      this.reverb.connect(this.reverbWet);
      void this.reverb.ready().then(() => {
        if (!this.disposed) this.setReverbParams(this.settings, true);
      });
    }
    this.reverbWet.connect(this.output);

    this.output.connect(destination);
    this.settings = toneSettings(undefined, 120);
    this.set(this.settings, true);
  }

  apply(tone: MapTone | undefined, bpm: number): void {
    if (this.disposed) return;
    this.settings = toneSettings(tone, bpm);
    this.set(this.settings, false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.lfo.stop();
    for (const node of this.nodes) node.disconnect();
  }

  private track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  private set(s: ToneSettings, now: boolean): void {
    const to = (param: AudioParam, value: number) => {
      if (now) param.value = value;
      else param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH_S);
    };
    to(this.low.gain, s.eq.low);
    to(this.mid.gain, s.eq.mid);
    to(this.high.gain, s.eq.high);

    to(this.chorusDry.gain, s.chorus.dry);
    to(this.chorusWet.gain, s.chorus.wet);
    to(this.lfo.frequency, s.chorus.rate);
    to(this.lfoL.gain, s.chorus.depthS);
    to(this.lfoR.gain, -s.chorus.depthS);

    to(this.delayDry.gain, s.delay.dry);
    to(this.delayWet.gain, s.delay.wet);
    // A longer glide on the time, like turning the knob on a tape echo: no zipper noise.
    if (now) {
      this.delayL.delayTime.value = s.delay.timeS;
      this.delayR.delayTime.value = s.delay.timeS;
    } else {
      this.delayL.delayTime.setTargetAtTime(s.delay.timeS, this.ctx.currentTime, 0.08);
      this.delayR.delayTime.setTargetAtTime(s.delay.timeS, this.ctx.currentTime, 0.08);
    }
    to(this.cutL.frequency, s.delay.highCut);
    to(this.cutR.frequency, s.delay.highCut);
    const fb = s.delay.feedback;
    // Ping-pong: the dry signal enters on the left only and every echo crosses sides.
    to(this.sendL.gain, 1);
    to(this.sendR.gain, s.delay.pingPong ? 0 : 1);
    to(this.fbLL.gain, s.delay.pingPong ? 0 : fb);
    to(this.fbRR.gain, s.delay.pingPong ? 0 : fb);
    to(this.fbLR.gain, s.delay.pingPong ? fb : 0);
    to(this.fbRL.gain, s.delay.pingPong ? fb : 0);

    to(this.reverbDry.gain, s.reverb.dry);
    to(this.reverbWet.gain, s.reverb.wet);
    this.setReverbParams(s, now);
  }

  private setReverbParams(s: ToneSettings, now: boolean): void {
    const reverb = this.reverb;
    if (!reverb?.isReady) return;
    const set = (name: Parameters<typeof reverb.getParam>[0], value: number) => {
      const param = reverb.getParam(name);
      if (!param) return;
      if (now) param.value = value;
      else param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH_S);
    };
    set('wet', 1);
    set('dry', 0);
    set('decay', s.reverb.decay);
    set('damping', s.reverb.damping);
    set('bandwidth', s.reverb.bandwidth);
    // Pre-delay is in samples, and a whole number of them: jump rather than glide.
    const preDelay = reverb.getParam('preDelay');
    if (preDelay) preDelay.value = Math.round(s.reverb.preDelayS * this.ctx.sampleRate);
  }
}

function createReverb(ctx: AudioContext): ReturnType<typeof Reverb> | null {
  if (typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return null;
  try {
    return Reverb(ctx);
  } catch {
    return null;
  }
}
