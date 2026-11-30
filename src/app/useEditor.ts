import { useStore } from 'zustand';
import { editorStore, type EditorState } from '../state/editorStore';

/** Subscribe a component to a slice of the editor store. Select primitives or stable references. */
export function useEditor<T>(selector: (state: EditorState) => T): T {
  return useStore(editorStore, selector);
}
