import { useState, type CSSProperties, type ReactNode } from "react";
import styles from "./PlaybackBar.module.css";

export type PlaybackCommand = "toggle" | "play" | "pause" | "seek" | "volume" | "mute" | "unmute" | "fullscreen";

type Props = {
  time: number;
  duration: number;
  playing: boolean | null;
  muted: boolean;
  volume: number;
  title: string;
  episode: string;
  send: (command: PlaybackCommand, value?: number) => void;
  fullscreen: () => void;
};

function clock(seconds: number) {
  const s = Math.floor(Math.max(0, seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return (s >= 3600 ? Math.floor(s / 3600) + ":" : "") + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
}

function Action({ label, run, children }: { label: string; run: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={run}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
    </button>
  );
}

function Skip({ forward }: { forward: boolean }) {
  return <>
    <path transform={forward ? "translate(24 0) scale(-1 1)" : undefined}
      d="M4 9a9 9 0 1 1 0 8M4 4v5h5" />
    <text x="12" y="16" textAnchor="middle" fill="currentColor" stroke="none" fontSize="9" fontWeight="700">10</text>
  </>;
}

export default function PlaybackBar({ time, duration, playing, muted, volume, title, episode, send, fullscreen }: Props) {
  const [preview, setPreview] = useState<number | null>(null);
  const position = Math.min(preview ?? time, duration);
  const seek = (value: number) => send("seek", Math.max(0, Math.min(duration, value)));
  const playLabel = playing === null ? "Play or pause" : playing ? "Pause" : "Play";

  return (
    <div className={styles.bar} role="group" aria-label="Playback controls">
      {duration > 0 && <div className={styles.timeline}>
        <input type="range" min={0} max={duration} step="any" value={position}
          aria-label="Seek" aria-valuetext={clock(position) + " of " + clock(duration)}
          style={{ "--played": position / duration * 100 + "%" } as CSSProperties}
          onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPreview(position); }}
          onPointerCancel={() => setPreview(null)}
          onPointerUp={e => { seek(e.currentTarget.valueAsNumber); setPreview(null); }}
          onChange={e => preview === null ? seek(e.target.valueAsNumber) : setPreview(e.target.valueAsNumber)} />
        <span>{clock(duration - position)} left</span>
      </div>}
      <div className={styles.row}>
        <Action label={playLabel} run={() => send("toggle")}>
          {playing ? <path fill="currentColor" stroke="none" d="M5 3h5v18H5zm9 0h5v18h-5z"/> :
            <path fill="currentColor" stroke="none" d="M5 2.8v18.4L21 12z"/>}
        </Action>
        {duration > 0 && <>
          <Action label="Back 10 seconds" run={() => seek(time - 10)}><Skip forward={false}/></Action>
          <Action label="Forward 10 seconds" run={() => seek(time + 10)}><Skip forward/></Action>
        </>}
        <Action label={muted ? "Unmute" : "Mute"} run={() => send(muted ? "unmute" : "mute")}>
          <path fill="currentColor" d="M3 9h4l5-5v16l-5-5H3z"/>
          <path d={muted ? "M16 9l6 6m0-6-6 6" : "M16 8q4 4 0 8m3-11q6 7 0 14"}/>
        </Action>
        <input className={styles.volume} type="range" min={0} max={1} step={0.05}
          aria-label="Volume" aria-valuetext={Math.round((muted ? 0 : volume) * 100) + "%"}
          value={muted ? 0 : volume} onChange={e => {
            if (muted && e.target.valueAsNumber > 0) send("unmute");
            send("volume", e.target.valueAsNumber);
          }} />
        <strong>{title}{episode && <small>{episode}</small>}</strong>
        {episode && <Action label="Choose episode" run={() => document.getElementById("account-watch-episodes-title")?.focus()}>
          <path d="M3 17V7h15v10zm3 3h15V10M6 4h9"/>
        </Action>}
        <Action label="Fullscreen" run={fullscreen}>
          <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>
        </Action>
      </div>
    </div>
  );
}
