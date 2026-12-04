import { Menu } from '@base-ui/react/menu';
import { useRef, type CSSProperties } from 'react';
import type { Editor } from '@/engine/editor/Editor';
import { AUDIO_HEIGHT, KEYS_WIDTH, RULER_HEIGHT } from '@/engine/editor/viewport';
import { Knob } from '@/app/components/Knob';
import { useEditor } from '@/app/hooks/useEditor';
import { formatTime } from '@/app/lib/format';

const AUDIO_FILE_ACCEPT = 'audio/*,.mp3,.ogg,.wav,.m4a,.flac';

/**
 * Controls laid over the audio lane of the piano roll (which the canvas
 * draws): its label column holds the track's volume knob, a mute switch and a
 * menu for the file (replace, load again, remove). Without a track, the lane
 * invites you to drop the song or load it. Only the controls take the
 * pointer; clicks on the lane itself still reach the canvas (clips, trims).
 */
export function AudioLane({ editor }: { editor: Editor }) {
  const track = useEditor((s) => s.doc?.audio ?? null);
  const status = useEditor((s) => s.audio);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickFile = () => fileRef.current?.click();
  const style = { '--lane-top': `${RULER_HEIGHT}px`, '--lane-h': `${AUDIO_HEIGHT - 1}px`, '--lane-head': `${KEYS_WIDTH}px` } as CSSProperties;

  return (
    <div className="lane" style={style}>
      <div className="lane-head">
        <div className="lane-title">
          <span>Audio</span>
          {track && <FileMenu editor={editor} onPick={pickFile} />}
        </div>
        {track && (
          <div className="lane-mix">
            <Knob
              size="small"
              label="Audio track volume"
              position={track.gain}
              defaultPosition={0.8}
              display={`${Math.round(track.gain * 100)}%`}
              dim={track.muted}
              color="var(--primary-text)"
              title="Audio track volume: drag up or down, scroll, or double-click for 80%"
              onChange={(gain) => editor.setAudioMix({ gain: Math.round(gain * 100) / 100 })}
            />
            <button
              type="button"
              className={`lane-mute ${track.muted ? 'lane-mute-on' : ''}`}
              aria-pressed={track.muted}
              aria-label={track.muted ? 'Unmute the audio track' : 'Mute the audio track'}
              title={track.muted ? 'Unmute the audio track' : 'Mute the audio track'}
              onClick={() => editor.setAudioMix({ muted: !track.muted })}
            >
              <SpeakerIcon muted={track.muted} />
            </button>
          </div>
        )}
      </div>

      {!track && (
        <div className="lane-empty">
          {status.status === 'loading' ? (
            <span>Reading the audio file…</span>
          ) : (
            <>
              <span>Drop the song here (MP3, OGG, WAV) to map along to it, or</span>
              <button type="button" className="btn-soft lane-load" onClick={pickFile}>
                Load audio…
              </button>
            </>
          )}
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={AUDIO_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void editor.loadAudio(file, file.name);
        }}
      />
    </div>
  );
}

/** The file behind the track: its name and length, and what you can do with it. */
function FileMenu({ editor, onPick }: { editor: Editor; onPick: () => void }) {
  const track = useEditor((s) => s.doc?.audio ?? null);
  const missing = useEditor((s) => s.audio.status === 'missing');
  const stretching = useEditor((s) => s.audio.stretching);
  if (!track) return null;
  return (
    <Menu.Root>
      <Menu.Trigger className="lane-menu-btn" aria-label="Audio file" title="Audio file: replace or remove it">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="12.5" cy="8" r="1.4" />
        </svg>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="sel-positioner" side="bottom" align="start" sideOffset={6} collisionPadding={10}>
          <Menu.Popup className="sel-popup lane-menu">
            <div className="lane-menu-head">
              <div className="lane-menu-file">{track.fileName}</div>
              <div className="hint">
                {missing ? 'Not loaded in this browser' : formatTime(track.sourceDurationMs)} · {track.clips.length} clip{track.clips.length === 1 ? '' : 's'}
                {stretching && ' · changing speed…'}
              </div>
            </div>
            <Menu.Separator className="lane-menu-sep" />
            {missing && (
              <Menu.Item className="sel-item lane-menu-item" onClick={onPick}>
                Load it again…
              </Menu.Item>
            )}
            <Menu.Item className="sel-item lane-menu-item" onClick={onPick}>
              Replace audio…
            </Menu.Item>
            <Menu.Item className="sel-item lane-menu-item lane-menu-danger" onClick={() => editor.removeAudioTrack()}>
              Remove audio
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const SpeakerIcon = ({ muted }: { muted: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 6h2.2L8 3.3v9.4L4.7 10H2.5z" fill="currentColor" stroke="none" />
    {muted ? <path d="m10.5 6 3.5 4m0-4-3.5 4" /> : <path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.4 3.9a5.8 5.8 0 0 1 0 8.2" />}
  </svg>
);
