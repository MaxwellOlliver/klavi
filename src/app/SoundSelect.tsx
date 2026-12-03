import type { ReactNode } from 'react';
import { SOUND_GROUPS, SOUNDS, soundInfo, type SoundId } from '../engine/audio/sounds';
import { klaviStore, updateSettings } from '../state/store';
import { Select, type SelectEntry } from './Select';
import { useKlavi } from './useKlavi';

const SOUND_OPTIONS: SelectEntry<SoundId | null>[] = SOUND_GROUPS.map((group) => ({
  group,
  options: SOUNDS.filter((s) => s.group === group).map((s) => ({ value: s.id, label: s.name })),
}));

/**
 * A list of the instrument sounds, with the loading progress and any error
 * of the sound being switched to. With `playerChoice` it also offers "the
 * player's own sound" (value null), for a map that doesn't pick one.
 */
export function SoundPicker(props: {
  label: string;
  value: SoundId | null;
  onChange: (id: SoundId | null) => void;
  /** Label of the "player's own sound" option; without it the option isn't offered. */
  playerChoice?: string;
  /** Under the list; defaults to the chosen sound's description. */
  hint?: ReactNode;
}) {
  const loading = useKlavi((s) => s.soundLoading);
  const error = useKlavi((s) => s.soundError);

  return (
    <div className="field">
      <span className="field-label">
        {props.label}
        {loading && (
          <span className="field-value" role="status">
            Loading {soundInfo(loading.id).name}
            {loading.total ? ` ${loading.loaded}/${loading.total}` : '…'}
          </span>
        )}
      </span>
      <Select
        ariaLabel={props.label}
        className="sel-sound"
        value={props.value}
        onChange={props.onChange}
        options={props.playerChoice !== undefined ? [{ value: null, label: props.playerChoice }, ...SOUND_OPTIONS] : SOUND_OPTIONS}
      />
      <span className="hint">{props.hint ?? (props.value ? soundInfo(props.value).description : null)}</span>
      {error && (
        <span className="sound-error" role="alert">
          {error}{' '}
          <button className="link" onClick={() => klaviStore.setState({ soundError: null })}>
            Dismiss
          </button>
        </span>
      )}
    </div>
  );
}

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
