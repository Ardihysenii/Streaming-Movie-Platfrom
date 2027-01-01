"use client";

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import type { AccountEpisode } from "../accountCatalog";
import css from "./VidRiftControls.module.css";

type Message = Record<string, unknown>;
export type ControlBridge = { connect: () => void; receive: (message: Message) => void };
type Props = {
  ref: Ref<ControlBridge>;
  frame: RefObject<HTMLIFrameElement | null>;
  shell: RefObject<HTMLElement | null>;
  title: string;
  origin: string;
  episode?: { season: number; number: number };
  episodes: AccountEpisode[];
  onEpisode: (number: number) => void;
  onNative: () => void;
};
type Choice = { value: string | number; label: string; state?: string };
function options(value: unknown): Choice[] {
  return Array.isArray(value) ? value.filter(item => item && typeof item.label === "string" &&
    (typeof item.value === "string" || typeof item.value === "number")) : [];
}
function clock(value: number) {
  const t = Math.floor(Math.max(0, value));
  const two = (n: number) => String(n).padStart(2, "0");
  return (t >= 3600 ? Math.floor(t / 3600) + ":" : "") + two(Math.floor(t / 60) % 60) + ":" + two(t % 60);
}

const paths = {
  play: "M6 3L21 12 6 21Z",
  pause: "M6 4h4v16H6z M15 4h4v16h-4z",
  skip: "M4 9a9 9 0 1 1 0 8M4 4v5h5",
  volume: "M2 9h4l6-5v16l-6-5H2z M16 8q4 4 0 8m3-11q6 7 0 14",
  mute: "M2 9h4l6-5v16l-6-5H2z M16 9l6 6m0-6-6 6",
  fullscreen: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  exit: "M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3",
  captions: "M2 4h20v14h-8l-4 4v-4H2z M6 10h5m3 0h4M6 14h2m3 0h7",
  settings: "M3 6h8m5 0h5M3 12h3m5 0h10M3 18h11m5 0h2M11 4h5v4h-5zM6 10h5v4H6zM14 16h5v4h-5z",
  episodes: "M2 4h16v12H2zM6 20h16V8",
  next: "M4 5l12 7-12 7zM19 5v14",
  close: "M5 5l14 14M5 19L19 5",
};
function IconButton({ icon, label, run, reverse, open }: {
  icon: keyof typeof paths; label: string; run: () => void; reverse?: boolean; open?: boolean;
}) {
  return <button type="button" className={css.icon} title={label} aria-label={label} aria-expanded={open} onClick={run}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path transform={reverse ? "translate(24 0) scale(-1 1)" : undefined} d={paths[icon]}
        fill={["play","pause","next"].includes(icon) ? "currentColor" : "none"}/>
      {icon === "skip" && <text x="12" y="16" textAnchor="middle" fill="currentColor" stroke="none" fontSize="9" fontWeight="700">10</text>}
    </svg>
  </button>;
}

function ChoiceList({label, field, list, state, choose}: {
label: string; field: string; list: Choice[]; state: Message;
choose: (field: string, value: Choice["value"]) => void;
}) {
  return <section>
    <h3>{label}</h3>
    {!list.length && <p>{field === "audio" ? "Default audio" : "No tracks available"}</p>}
    {list.map(item => {
      const selected = String(state?.[field]) === String(item.value);
      return <button key={item.value} type="button" aria-pressed={selected} disabled={item.state === "failed"}
        onClick={() => choose(field, item.value)}>{item.label}</button>;
    })}
  </section>;
}

export default function VidRiftControls({ ref, frame, shell, title, origin, episode, episodes, onEpisode, onNative }: Props) {
  const [state, setState] = useState<Message | null>(null);
  const [menu, setMenu] = useState("");
  const [visible, setVisible] = useState(true);
  const [started, setStarted] = useState(false);
  const [needsInteraction, setNeedsInteraction] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const waitingForPlay = useRef(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const playTimer = useRef<number | undefined>(undefined);
  const clickTimer = useRef<number | undefined>(undefined);
  const touch = useRef(false);
  const surface = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const [full, setFull] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [position, setPosition] = useState(0);
  const last = useRef({ seconds: 0, at: 0 });
  const timeout = useRef<number | undefined>(undefined);
  const hide = useRef<number | undefined>(undefined);
  const alertTimer = useRef<number | undefined>(undefined);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const paused = state?.paused !== false;
  const duration = Number(state?.duration) || 0;
  const time = Math.min(duration, Math.max(0, preview ?? position));
  const subtitleSize = Number((state?.subtitleStyle as Message | undefined)?.size ?? 100);
  const offset = Number(state?.subtitleOffset ?? 0);
  const muted = state?.muted === true || state?.volume === 0;
  const next = episodes.find(e => e.episodeNumber === (episode?.number ?? 0) + 1);

  function send(command: string, fields: Message = {}) {
    frame.current?.contentWindow?.postMessage({ type: "vidrift:" + command, ...fields }, origin);
  }
  function reveal() {
    setVisible(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setVisible(false), 3200);
  }
  function sync(seconds: unknown) {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return;
    last.current = { seconds, at: performance.now() };
    setPosition(seconds);
  }
  function toggleFull() {
    const box = shell.current;
    if (!box) return;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (full) { setFull(false); return; }
    if (document.fullscreenEnabled && box.requestFullscreen) {
      void box.requestFullscreen().catch(() => setFull(true));
    } else setFull(true);
  }
  useImperativeHandle(ref, () => ({
    connect() {
      window.clearTimeout(timeout.current);
      setTimedOut(false);
      setStarted(false);
      waitingForPlay.current = false;
      setRetryFailed(false);
      setNeedsInteraction(false);
      window.clearTimeout(playTimer.current);
      setState(null);
      timeout.current = window.setTimeout(() => setTimedOut(true), 10000);
      reveal();
      send("get-state");
      send("fullscreen-state", { on: full });
    },
    // The parent validates origin, source window, title and episode before forwarding.
    receive(m) {
      const playing = m.type === "vidrift:unpaused" || m.type === "vidrift:progress" ||
        (m.type === "vidrift:state" && m.paused === false);
      if (playing) {
        window.clearTimeout(playTimer.current);
        if (waitingForPlay.current) {
          waitingForPlay.current = false;
          setNeedsInteraction(false);
          setRetryFailed(false);
          reveal();
        }
        if (m.type !== "vidrift:state" || Number(m.duration) > 0) setStarted(true);
      }
      if (m.type === "vidrift:unreleased") setStarted(true);
      switch (m.type) {
        case "vidrift:state":
          if (typeof m.paused !== "boolean") return;
          window.clearTimeout(timeout.current);
          setTimedOut(false);
          setState(m);
          sync(m.currentTime);
          break;
        case "vidrift:progress":
        case "vidrift:paused":
        case "vidrift:unpaused":
        case "vidrift:ended":
          if (!waitingForPlay.current && (m.type === "vidrift:unpaused" || m.type === "vidrift:paused")) {
            setNeedsInteraction(false);
          }
          sync(m.currentTime);
          setState(old => old && ({ ...old, paused: m.type === "vidrift:paused" || m.type === "vidrift:ended",
            duration: m.duration ?? old.duration }));
          break;
        case "vidrift:fullscreen": if (typeof m.on === "boolean" && m.on !== full) toggleFull(); break;
        case "vidrift:command-error":
          if (m.reason === "click-required") {
            window.clearTimeout(playTimer.current);
            setMenu("");
            reveal();
            if (needsInteraction && waitingForPlay.current) setRetryFailed(true);
            setNeedsInteraction(true);
            break;
          }
          setNotice("This option is unavailable on the current source.");
          window.clearTimeout(alertTimer.current);
          alertTimer.current = window.setTimeout(() => setNotice(""), 4000);
          if (m.command !== "get-state") send("get-state");
          break;
      }
    },
  }));

  // Some sessions require a trusted gesture inside the cross-origin frame.
  // Focus can unlock commands without actually starting playback.
  useEffect(() => {
    const video = frame.current;
    if (!needsInteraction || !video) return;
    video.removeAttribute("inert");
    video.setAttribute("tabindex", "0");
    let check: number | undefined;
    let retry: number | undefined;
    let attempted = false;
    function activated() {
      window.clearTimeout(check);
      check = window.setTimeout(() => {
        if (document.activeElement !== video || attempted) return;
        attempted = true;
        video?.contentWindow?.postMessage({ type: "vidrift:get-state" }, origin);
        if (!waitingForPlay.current) {
          setNeedsInteraction(false);
          reveal();
          return;
        }
        // A real click might already have resumed the stream. Never toggle it back off.
        retry = window.setTimeout(() => {
          if (!waitingForPlay.current) return;
          video?.contentWindow?.postMessage({ type: "vidrift:play" }, origin);
          playTimer.current = window.setTimeout(() => {
            if (waitingForPlay.current) setRetryFailed(true);
          }, 2200);
        }, 200);
      }, 250);
    }
    window.addEventListener("blur", activated);
    video.addEventListener("focus", activated);
    return () => {
      window.clearTimeout(check);
      window.clearTimeout(retry);
      window.removeEventListener("blur", activated);
      video.removeEventListener("focus", activated);
      video.setAttribute("inert", "");
      video.setAttribute("tabindex", "-1");
    };
  }, [needsInteraction, frame, origin]);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === shell.current);
    document.addEventListener("fullscreenchange", change);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      [timeout, hide, alertTimer, clickTimer, playTimer].forEach(timer => window.clearTimeout(timer.current));
    };
  }, [shell]);
  useEffect(() => {
    const box = shell.current;
    if (!box) return;
    const old = document.body.style.overflow;
    if (full) {
      box.classList.add(css.full);
      document.body.style.overflow = "hidden";
    }
    frame.current?.contentWindow?.postMessage({ type: "vidrift:fullscreen-state", on: full }, origin);
    return () => {
      box.classList.remove(css.full);
      if (full) document.body.style.overflow = old;
    };
  }, [full, shell, frame, origin]);
  const speed = Number(state?.speed) || 1;
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      const { seconds, at } = last.current;
      // Interpolate between five-second progress reports without running through a stall.
      setPosition(seconds + Math.min(5, (performance.now() - at) / 1000) * speed);
    }, 250);
    return () => window.clearInterval(timer);
  }, [paused, speed]);
  useEffect(() => {
    if (!menu) return;
    panel.current?.focus();
    function outside(event: Event) {
      if (event.target instanceof Node && event.target !== surface.current && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) setMenu("");
    }
    document.addEventListener("pointerdown", outside);
    window.addEventListener("blur", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", outside);
    };
  }, [menu]);

  function cancelRecovery() {
    waitingForPlay.current = false;
    window.clearTimeout(playTimer.current);
    setRetryFailed(false);
    setNeedsInteraction(false);
    reveal();
  }
  if (needsInteraction) return (
    <div className={css.fallback} role="status">
      {retryFailed ? "Playback is still paused. Try the original player." : "Tap directly on the video below to enable playback."}
      <button type="button" onClick={onNative}>Use VidRift controls</button>
      <button type="button" onClick={cancelRecovery}>Return to MidSnack controls</button>
    </div>
  );
  if (!state && timedOut) return (
    <div className={css.fallback} role="status">
      MidSnack controls could not connect.
      <button type="button" onClick={onNative}>Use VidRift controls</button>
    </div>
  );
  const intro = !started && (
    <div key="intro" className={css.loading} role="status" aria-label={state && paused ? "Ready to play" : "Loading video"}>
      <div className={css.signature} aria-hidden="true">
        <span className={css.wordmark} />
        <span className={css.monogram} />
      </div>
    </div>
  );
  if (!state) return <div className={css.controls}>{intro}</div>;
  function close() {
    setMenu("");
    trigger.current?.focus();
    reveal();
  }
  function show(name: string) {
    if (menu === name) return close();
    trigger.current = document.activeElement as HTMLElement;
    setMenu(name);
  }
  function choose(field: string, value: Choice["value"]) {
    send("set", { [field]: value });
    close();
  }
  const shared = {state, choose};
  const subtitles = options(state.subtitles);
  if (subtitles.length && !subtitles.some(item => item.value === "off")) subtitles.unshift({ value: "off", label: "Off" });
  const menuButton = (icon: keyof typeof paths, name: string) =>
    <IconButton icon={icon} label={name} open={menu === name} run={() => show(name)}/>;
  const play = () => {
    window.clearTimeout(playTimer.current);
    waitingForPlay.current = paused;
    setRetryFailed(false);
    send(paused ? "play" : "pause");
    if (paused) {
      // A blocked play request can also return no error or playback event.
      playTimer.current = window.setTimeout(() => {
        if (waitingForPlay.current) setNeedsInteraction(true);
      }, 1800);
    }
  };
  const seek = (currentTime: number) => send("resume", { currentTime });
  const sound = () => send("set", muted && state.volume === 0 ? { muted: false, volume: 0.5 } : { muted: !muted });
  return <div className={css.controls} data-visible={visible || paused || !!menu || preview !== null}
    onPointerEnter={reveal} onPointerMove={reveal} onPointerDown={reveal} onFocus={reveal} onKeyDown={e => {
      if (e.key === "Escape") { if (menu) close(); else if (full) toggleFull(); }
    }}>
    {intro}
    <button type="button" ref={surface} className={css.surface} aria-label={menu ? "Dismiss menu" : "Toggle playback"}
      onPointerDown={e => { touch.current = e.pointerType === "touch"; }}
      onContextMenu={e => e.preventDefault()}
      onClick={e => {
        reveal();
        if (menu) { close(); return; }
        if (e.detail === 0) { play(); return; }
        // Touch reveals the controls. Playback uses the central play button.
        if (touch.current) return;
        if (clickTimer.current !== undefined) {
          window.clearTimeout(clickTimer.current);
          clickTimer.current = undefined;
          toggleFull();
        } else {
          clickTimer.current = window.setTimeout(() => {
            clickTimer.current = undefined;
            play();
          }, 220);
        }
      }}
      onKeyDown={e => {
        if (menu || e.ctrlKey || e.metaKey || e.altKey) return;
        switch (e.key.toLowerCase()) {
          case "arrowleft": send("skip", { seconds: -10 }); break;
          case "arrowright": send("skip", { seconds: 10 }); break;
          case "m": sound(); break;
          case "f": toggleFull(); break;
          default: return;
        }
        e.preventDefault();
        reveal();
      }}
    />
    <div className={css.dock} role="group" aria-label="Playback controls">
      {duration > 0 && <div className={css.timeline}>
        <input aria-label="Seek" type="range" min="0" max={duration} step="any" value={time}
          aria-valuetext={clock(time) + " of " + clock(duration)}
          style={{ "--played": time / duration * 100 + "%" } as CSSProperties}
          onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPreview(time); }}
          onPointerUp={e => { seek(e.currentTarget.valueAsNumber); setPreview(null); }}
          onPointerCancel={() => setPreview(null)}
          onChange={e => preview === null ? seek(e.target.valueAsNumber) : setPreview(e.target.valueAsNumber)} />
        <span>{clock(preview ?? (duration - time))}</span>
      </div>}
      <div className={css.row}>
        <div className={css.transport}>
          <IconButton icon={paused ? "play" : "pause"} label={paused ? "Play" : "Pause"} run={play}/>
          <IconButton icon="skip" label="Back 10 seconds" run={() => send("skip", { seconds: -10 })}/>
          <IconButton icon="skip" reverse label="Forward 10 seconds" run={() => send("skip", { seconds: 10 })}/>
        </div>
        <IconButton icon={muted ? "mute" : "volume"} label={muted ? "Unmute" : "Mute"} run={sound}/>
        <input className={css.volume} aria-label="Volume" type="range" min="0" max="1" step="0.05"
          value={muted ? 0 : Number(state.volume ?? 1)} onChange={e => send("set", { volume: e.target.valueAsNumber, muted: false })}/>
        <strong>{title}{episode && <small>S{episode.season} E{episode.number}</small>}</strong>
        {next && <IconButton icon="next" label="Next episode" run={() => onEpisode(next.episodeNumber)}/>}
        {!!episodes.length && menuButton("episodes", "Episodes")}
        {menuButton("captions", "Audio & Subtitles")}
        {menuButton("settings", "Playback settings")}
        <IconButton icon={full ? "exit" : "fullscreen"} label={full ? "Exit fullscreen" : "Fullscreen"} run={toggleFull}/>
      </div>
    </div>
    {notice && <div role="status" className={css.notice}>{notice}</div>}
    {menu && <div className={css.panel} role="dialog" aria-label={menu} ref={panel} tabIndex={-1}>
      <header>{menu}<IconButton label="Close menu" icon="close" run={close}/></header>
      {menu === "Audio & Subtitles" ? <div className={css.columns}>
        <ChoiceList {...shared} label="Audio" field="audio" list={options(state.audios)}/>
        <ChoiceList {...shared} label="Subtitles" field="subtitle" list={subtitles}/>
        {subtitles.length > 0 && <div className={css.captionTools}>
          <label>Size
            <select value={subtitleSize} onChange={e => send("set", { subtitleStyle: { size: Number(e.target.value) } })}>
              {Array.from(new Set([75,100,125,150,175,200,subtitleSize])).sort((a,b) => a-b).map(size =>
                <option key={size} value={size}>{size}%</option>)}
            </select>
          </label>
          <label>Sync
            <input aria-label="Subtitle timing" type="range" min={-30} max={30} step={0.5} value={offset}
              onChange={e => send("set", { subtitleOffset: e.target.valueAsNumber })}/>
            <span>{offset > 0 ? "+" : ""}{offset}s</span>
          </label>
        </div>}
      </div> : menu === "Episodes" ? <section>
        {episodes.map(e => <button type="button" key={e.id} aria-pressed={episode?.number === e.episodeNumber}
          onClick={() => { close(); onEpisode(e.episodeNumber); }}>{e.episodeNumber}. {e.name}</button>)}
      </section> : <>
        <div className={css.columns}>
          <ChoiceList {...shared} label="Playback speed" field="speed" list={[0.5,0.75,1,1.25,1.5,2].map(value => ({ value, label: value === 1 ? "Normal" : value + "×" }))}/>
          {!!options(state.qualities).length && <ChoiceList {...shared} label="Quality" field="quality" list={options(state.qualities)}/>}
          {!!options(state.servers).length && <ChoiceList {...shared} label="Server" field="server" list={options(state.servers)}/>}
          {!!options(state.sources).length && <ChoiceList {...shared} label="Source" field="source" list={options(state.sources)}/>}
        </div>
        <section><button type="button" onClick={onNative}>Use original player controls</button></section>
      </>}
    </div>}
  </div>;
}
