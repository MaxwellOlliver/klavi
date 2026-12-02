import { useStore } from 'zustand';
import { mapStore, type MapLibraryState } from '../state/mapLibrary';

/** Subscribe a component to a slice of Studio's map library. Select primitives or stable references. */
export function useMaps<T>(selector: (state: MapLibraryState) => T): T {
  return useStore(mapStore, selector);
}
