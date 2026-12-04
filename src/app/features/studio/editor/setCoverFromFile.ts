import type { Editor } from '@/engine/editor/Editor';
import { editorStore } from '@/state/editorStore';
import { readCoverImage } from '@/app/lib/coverImage';

/** Shrink an image file into the map's cover, or say why it can't be one. */
export async function setCoverFromFile(editor: Editor, file: File): Promise<void> {
  try {
    editor.setCover(await readCoverImage(file));
  } catch (err) {
    editorStore.setState({ error: `Couldn't use ${file.name} as the cover: ${err instanceof Error ? err.message : String(err)}` });
  }
}
