import { SOUND_GROUPS, SOUNDS, soundInfo, type SoundId } from '../engine/audio/sounds';
import { klaviStore, updateSettings } from '../state/store';
import { useKlavi } from './useKlavi';

/**
 * Picks the instrument for your notes and the parts the game plays. Shared by
 * Play and Studio: whichever screen is open loads the new sound (the old one
 * keeps playing until it's ready) and plays a chord when it is.
 */
export function SoundSelect() {
  const sound = useKlavi((s) => s.settings.sound);
  const loading = useKlavi((s) => s.soundLoading);
  const error = useKlavi((s) => s.soundError);

  return (
    <div className="field">
      <label className="field-label" htmlFor="sound-select">
        Sound
        {loading && (
          <span className="field-value" role="status">
            Loading{loading.total ? ` ${loading.loaded}/${loading.total}` : '…'}
          </span>
        )}
      </label>
      <select id="sound-select" className="text" value={sound} onChange={(e) => updateSettings({ sound: e.target.value as SoundId })}>
        {SOUND_GROUPS.map((group) => (
          <optgroup key={group} label={group}>
            {SOUNDS.filter((s) => s.group === group).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <span className="hint">{soundInfo(sound).description}</span>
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
