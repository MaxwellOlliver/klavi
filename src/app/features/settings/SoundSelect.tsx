import { soundInfo } from '@/engine/audio/sounds';
import { updateSettings } from '@/state/store';
import { SoundPicker } from '@/app/components/SoundPicker';
import { useKlavi } from '@/app/hooks/useKlavi';

/**
 * The player's own sound (settings): what songs without one of their own play
 * on, and their keys between songs. Whichever screen is open loads the new
 * sound (the old one keeps playing until it's ready) and plays a chord when it is.
 */
export function SoundSelect() {
  const sound = useKlavi((s) => s.settings.sound);
  const songSound = useKlavi((s) => s.song?.sound ?? null);
  return (
    <SoundPicker
      label="Your sound"
      value={sound}
      onChange={(id) => id && updateSettings({ sound: id })}
      hint={
        <>
          {soundInfo(sound).description} Songs that bring their own instrument play on it
          {songSound ? `, like the selected song (${soundInfo(songSound).name})` : ''}.
        </>
      }
    />
  );
}
