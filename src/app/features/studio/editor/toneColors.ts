import type { ToneModule } from '@/engine/map/tone';

/** Each module's neon, also used by the LEDs on the header's Tone button. */
export const TONE_COLORS: Record<ToneModule, string> = {
  eq: 'var(--accent)',
  chorus: 'var(--right)',
  delay: 'var(--left)',
  reverb: 'var(--primary-text)',
};

export const TONE_ORDER: readonly ToneModule[] = ['eq', 'chorus', 'delay', 'reverb'];
