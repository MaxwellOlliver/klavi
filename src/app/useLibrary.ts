import { useStore } from 'zustand';
import { libraryStore, type LibraryState } from '../state/songLibrary';

/** Subscribe a component to a slice of the song library. Select primitives or stable references. */
export function useLibrary<T>(selector: (state: LibraryState) => T): T {
  return useStore(libraryStore, selector);
}
