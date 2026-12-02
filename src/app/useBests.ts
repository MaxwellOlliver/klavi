import { useStore } from 'zustand';
import { bestsStore, type BestsState } from '../state/bests';

/** Subscribe a component to a slice of the personal bests. Select primitives or stable references. */
export function useBests<T>(selector: (state: BestsState) => T): T {
  return useStore(bestsStore, selector);
}
