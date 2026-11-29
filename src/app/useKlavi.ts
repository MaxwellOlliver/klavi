import { useStore } from 'zustand';
import { klaviStore, type KlaviState } from '../state/store';

/** Subscribe a component to a slice of the store. Select primitives or stable references. */
export function useKlavi<T>(selector: (state: KlaviState) => T): T {
  return useStore(klaviStore, selector);
}
