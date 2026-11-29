import { describe, expect, it } from 'vitest';
import type { KlaviState } from '../../state/store';
import { activeKeyboard } from './activeKeyboard';

const device = (key: string) => ({ key, id: key, name: key, manufacturer: '' });

const state = (patch: Partial<Pick<KlaviState, 'keyboards' | 'octaveShift'>> & { active?: string | null; connected?: string[] } = {}) => ({
  midi: { status: 'ready' as const, error: null, active: patch.active === undefined ? 'piano' : patch.active, devices: (patch.connected ?? ['piano']).map(device) },
  keyboards: patch.keyboards ?? { piano: { name: 'piano', range: { low: 36, high: 96 } } },
  octaveShift: patch.octaveShift ?? {},
});

describe('activeKeyboard', () => {
  it('gives the measured range of the keyboard in use', () => {
    expect(activeKeyboard(state())).toEqual({ key: 'piano', measured: { low: 36, high: 96 }, shift: 0, range: { low: 36, high: 96 } });
  });

  it('applies the octave shift seen this session', () => {
    expect(activeKeyboard(state({ octaveShift: { piano: -1 } }))?.range).toEqual({ low: 24, high: 84 });
  });

  it('has no range for a skipped or unmeasured keyboard', () => {
    expect(activeKeyboard(state({ keyboards: { piano: { name: 'piano', range: null } } }))?.range).toBeNull();
    expect(activeKeyboard(state({ keyboards: {} }))?.range).toBeNull();
  });

  it('is null when the keyboard in use is not connected', () => {
    expect(activeKeyboard(state({ connected: [] }))).toBeNull();
    expect(activeKeyboard(state({ active: null }))).toBeNull();
  });
});
