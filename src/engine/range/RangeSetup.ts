import type { KeyRange } from './keyRange';

export type RangeSetupStep = 'low' | 'high' | 'review';

export type RangeSetupProblem =
  /** The key pressed for "highest" is not above the lowest key. */
  | 'not-above-low'
  /** Lowest to highest is less than an octave: almost certainly not the keyboard's ends. */
  | 'under-an-octave'
  /** A note came from a different MIDI device than the one being measured. */
  | 'other-device';

export interface RangeSetupState {
  step: RangeSetupStep;
  /** Opened automatically for a newly connected keyboard (the player can skip it). */
  firstTime: boolean;
  /** Key of the device being measured. Set by the first note unless given up front. */
  device: string | null;
  low: number | null;
  high: number | null;
  /** Note waiting to be confirmed for the current step. */
  candidate: number | null;
  problem: RangeSetupProblem | null;
}

/** At least this many keys between the ends (an octave plus one). */
const MIN_KEYS = 12;

/**
 * Measures a keyboard's range: the player presses its lowest key, then its
 * highest, confirming each one. A key confirms when it's pressed again on its
 * own, or through confirm() (a button), so the player doesn't have to reach
 * for the mouse from the far end of the keyboard.
 *
 * When several keys go down together (a bumped neighbour, a resting palm),
 * the lowest counts for the lowest step and the highest for the highest step.
 */
export class RangeSetup {
  private current: RangeSetupState;
  /** Keys held on the device being measured. */
  private readonly held = new Set<number>();

  constructor(
    private readonly fixedDevice: string | null,
    firstTime: boolean,
    private readonly onChange: (state: RangeSetupState) => void = () => {},
  ) {
    this.current = { step: 'low', firstTime, device: fixedDevice, low: null, high: null, candidate: null, problem: null };
  }

  get state(): RangeSetupState {
    return this.current;
  }

  noteOn(note: number, device: string): void {
    const s = this.current;
    if (s.step === 'review') return;
    if (s.device !== null && device !== s.device) {
      this.set({ problem: 'other-device' });
      return;
    }

    const repeat = this.held.size === 0 && note === s.candidate;
    this.held.add(note);
    if (repeat) {
      this.confirm();
      return;
    }

    if (s.step === 'low') {
      this.set({ candidate: Math.min(...this.held), device, problem: null });
      return;
    }
    const pick = Math.max(...this.held);
    const low = s.low!;
    if (pick <= low) this.set({ candidate: null, problem: 'not-above-low' });
    else if (pick - low + 1 < MIN_KEYS) this.set({ candidate: null, problem: 'under-an-octave' });
    else this.set({ candidate: pick, problem: null });
  }

  noteOff(note: number): void {
    this.held.delete(note);
  }

  /** Accept the candidate for the current step. */
  confirm(): void {
    const { step, candidate } = this.current;
    if (candidate === null || step === 'review') return;
    if (step === 'low') this.set({ step: 'high', low: candidate, candidate: null, problem: null });
    else this.set({ step: 'review', high: candidate, candidate: null, problem: null });
  }

  /** Discard the candidate. On the first step this also forgets which device was playing. */
  retry(): void {
    const s = this.current;
    this.set({ candidate: null, problem: null, device: s.step === 'low' ? this.fixedDevice : s.device });
  }

  /** Go back a step, with the previous answer as the candidate. */
  back(): void {
    const s = this.current;
    if (s.step === 'high') this.set({ step: 'low', low: null, candidate: s.low, problem: null });
    else if (s.step === 'review') this.set({ step: 'high', high: null, candidate: s.high, problem: null });
  }

  /** Start over from the lowest key. */
  restart(): void {
    this.set({ step: 'low', device: this.fixedDevice, low: null, high: null, candidate: null, problem: null });
  }

  /** The measured device and range, once both ends are confirmed. */
  result(): { device: string; range: KeyRange } | null {
    const { step, device, low, high } = this.current;
    if (step !== 'review' || device === null || low === null || high === null) return null;
    return { device, range: { low, high } };
  }

  private set(patch: Partial<RangeSetupState>): void {
    this.current = { ...this.current, ...patch };
    this.onChange(this.current);
  }
}
