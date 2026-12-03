import { packKlavi, PACKAGE_EXTENSION } from '../engine/map/klaviPackage';
import type { KlaviMap } from '../engine/map/types';

/** The audio file that goes in a package with its map. */
export interface AudioFile {
  blob: Blob;
  name: string;
}

/** Download a map with its song as a .klavi package named after its title. */
export async function downloadPackage(map: KlaviMap, audio: AudioFile | null): Promise<void> {
  const bytes = packKlavi(map, audio ? { name: audio.name, bytes: new Uint8Array(await audio.blob.arrayBuffer()) } : null);
  save(new Blob([bytes as BlobPart], { type: 'application/zip' }), `${slug(map.meta.title)}${PACKAGE_EXTENSION}`);
}

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()
      .slice(0, 60) || 'untitled'
  );
}
