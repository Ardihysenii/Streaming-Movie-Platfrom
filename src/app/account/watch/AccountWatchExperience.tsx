"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNovaSettings } from "@/components/Providers";
import { getSavedProgress, saveWatchProgress } from "@/lib/storage";
import { getMovie, getSeries, imageUrl } from "@/lib/tmdb";
import type { Movie, MovieDetails, SeriesDetails } from "@/lib/types";
import { loadSeriesEpisodes, type AccountEpisode } from "../accountCatalog";
import accountStyles from "../AccountExperience.module.css";
import VidRiftControls, { type ControlBridge } from "./VidRiftControls";
import styles from "./AccountWatchExperience.module.css";

const VIDRIFT_ORIGIN = "https://embed.vidrift.net";
const BINGEAPI_ORIGIN = "https://bingeapi.st";

type DisplayConnection = EventTarget & { state: string; terminate(): void; send(data:string):void };
type DisplayRequest = new (url: string) => { start(): Promise<DisplayConnection> };

function TvPlayback({ url, pause, position, onTime, onStop }: {
  url: string; pause: () => void; position: () => number;
  onTime: (seconds:number, duration:number) => void; onStop: () => void;
}) {
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState("idle");
  const connection = useRef<DisplayConnection | null>(null);
  const active = useRef(false);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState<number | null>(null);
  const [length, setLength] = useState(0);
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const connected = status === "connected";
  useEffect(() => {
    if (!connected || paused) return;
    const timer = window.setTimeout(() => setWaiting(true), 12000);
    return () => clearTimeout(timer);
  }, [connected, paused, time]);

  function send(command:string, value?:number) {
    const display = connection.current;
    if (display?.state === "connected") display.send(JSON.stringify({command,value}));
  }
  function reset() {
    connection.current = null;
    setStatus("idle");
    setReady(false);
    setTime(null);
    setLength(0);
    setPaused(false);
    setWaiting(false);
    onStop();
  }
  useEffect(() => {
    active.current = true;
    setSupported(window.isSecureContext && "PresentationRequest" in window);
    return () => {
      active.current = false;
      connection.current?.terminate();
      connection.current = null;
    };
  }, []);

  const [direct, setDirect] = useState(false);
  async function present(useDirect = false) {
    if (connection.current) {
      const display = connection.current;
      reset();
      display.terminate();
      return;
    }
    setStatus("connecting");
    setDirect(useDirect);
    try {
      const { PresentationRequest } = window as Window & { PresentationRequest?: DisplayRequest };
      if (!PresentationRequest) { setSupported(false); return; }
      const target = useDirect ? new URL(url) : new URL("/midsnack-tv.html", location.origin);
      if (useDirect) target.searchParams.set("autoplay","1");
      else target.hash = new URL(url).pathname;
      const display = await new PresentationRequest(target.href).start();
      if (!active.current) { display.terminate(); return; }
      connection.current = display;
      let duration = 0;
      let previous: number | undefined;
      let started = false;
      const startAt = position();
      display.addEventListener("message", event => {
        if (!active.current || connection.current !== display) return;
        let msg;
        try { msg = JSON.parse((event as MessageEvent).data); } catch { return; }
        if (!msg) return;
        if (msg.event === "hello") send("start",startAt);
        if (msg.event === "ready") { setReady(true); pause(); }
        if (msg.event === "pause" || msg.event === "play") {
          setPaused(msg.event === "pause");
          setWaiting(false);
        }
        if (!Number.isFinite(msg.value) || msg.value < 0) return;
        if (msg.event === "duration") { duration = msg.value; setLength(duration); }
        if (msg.event === "time") {
          setTime(msg.value);
          setWaiting(false);
          if (previous !== undefined && msg.value > previous) started = true;
          previous = msg.value;
          if (started) onTime(msg.value,duration);
        }
      });
      const update = () => {
        if (!active.current || connection.current !== display) return;
        if (display.state === "connected") {
          setStatus("connected");
          if (useDirect) pause();
          else send("start",startAt);
        } else if (display.state !== "connecting") {
          reset();
        }
      };
      for (const event of ["connect", "close", "terminate"]) display.addEventListener(event, update);
      update();
    } catch (error) {
      if (active.current) setStatus(error instanceof DOMException && error.name === "AbortError" ? "idle" : "error");
    }
  }

  return <details className={styles.tv}>
    <summary><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3 8V4h18v15h-7M2 12a9 9 0 0 1 9 9M2 16a5 5 0 0 1 5 5M2 20h1v1H2z"/>
    </svg>{status === "connected" ? "Display connected" : "Watch on TV"}</summary>
    {!connected && <p>Connect both devices to the same Wi-Fi. Tap the video and choose Cast or AirPlay in the player if available, then select your TV.</p>}
    {supported && <>
      {!connected && <p>Choose a compatible display to control playback from this device.</p>}
      {connected && !direct && <div className={styles.remote}>
        <p role="status">{waiting ? "No playback progress reported. Check the TV or reconnect." : !ready ? "Waiting for the TV player…" : paused ? "Paused" : "TV controls"}</p>
        {ready && <>
          {time !== null && <strong>{Math.floor(time/60)}:{String(time%60).padStart(2,"0")}</strong>}
          {length > 0 && time !== null && <input type="range" aria-label="Seek on TV" min={0} max={length} value={time}
            onChange={e=>send("seek",e.currentTarget.valueAsNumber)}/>}
          <button disabled={time===null} onClick={()=>send("seek",Math.max(0,(time??0)-10))}>−10 s</button>
          <button onClick={()=>send("play")}>Play</button>
          <button onClick={()=>send("pause")}>Pause</button>
          <button disabled={time===null} onClick={()=>send("seek",(time??0)+10)}>+10 s</button>
        </>}
      </div>}
      <button type="button" disabled={status === "connecting"} onClick={()=>present()}>
        {status === "connected" ? "Stop presenting" : status === "connecting" ? "Connecting…" : "Choose wireless display"}
      </button>
      {!connected && status !== "connecting" && <button type="button" onClick={()=>present(true)}>Present without remote</button>}
      <span role="status">{status === "error" ? "Couldn’t connect. Check display compatibility and try again." : ""}</span>
    </>}
  </details>;
}
const VIDFAST_ORIGIN = "https://vidfast.vc";
const VIDFAST_PROXY_ORIGIN = process.env.NEXT_PUBLIC_VIDFAST_PROXY_ORIGIN?.replace(/\/+$/, "");
const configuredPlayerProvider = process.env.NEXT_PUBLIC_ACCOUNT_PLAYER_PROVIDER?.trim().toLowerCase();
type AccountPlayerProvider = "vidrift" | "bingeapi" | "vidfast";
type WatchDetails = MovieDetails | SeriesDetails;
type PlayerMessage = {
  source?: string;
  type?: string;
  event?: string;
  info?: unknown;
  data?: Record<string, unknown>;
  status?: Record<string, unknown>;
  [key: string]: unknown;
};
type WatchParty = {
  code: string;
  isHost: boolean;
  serverIsHost?: boolean;
  hostId: string;
  title: { id: string | number; mediaType: "movie" | "tv"; title: string };
  episode: { season: number; episode: number; name?: string } | null;
  state: "playing" | "paused";
  positionSeconds: number;
  members: Array<{ id: string; username: string | null }>;
};

async function postWatchParty(payload: Record<string, unknown>) {
  const response = await fetch("/api/social", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Watch room request failed.");
  return body as Record<string, unknown>;
}

export default function AccountWatchExperience() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { settings } = useNovaSettings();
  const id = searchParams.get("id")?.trim() ?? "";
  const mediaType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const seasonNumber = Math.max(1, Number(searchParams.get("season")) || 1);
  const episodeNumber = Math.max(1, Number(searchParams.get("episode")) || 1);
  const partyCodeFromUrl = searchParams.get("party")?.trim().toUpperCase() ?? "";
  const watcherRoleFromUrl = searchParams.get("partyRole") === "watcher";
  const progressId = mediaType === "tv" ? `${id}:s${seasonNumber}e${episodeNumber}` : id;
  const [resumeFallback, setResumeFallback] = useState("");
  const [failedTitle, setFailedTitle] = useState("");
  const requested = searchParams.get("provider") || (configuredPlayerProvider === "vidfast" ? "vidfast" : "bingeapi");
  // Watch rooms use BingeAPI's existing host/follower protocol.
  const playerProvider: AccountPlayerProvider = partyCodeFromUrl || failedTitle === progressId
    ? "bingeapi" : requested === "vidfast" || requested === "vidrift" ? requested : "bingeapi";
  const useProxy = playerProvider === "vidfast" && searchParams.get("proxy") === "1" && Boolean(VIDFAST_PROXY_ORIGIN);
  const playerOrigin = playerProvider === "vidfast"
    ? useProxy ? VIDFAST_PROXY_ORIGIN! : VIDFAST_ORIGIN
    : playerProvider === "vidrift" ? VIDRIFT_ORIGIN : BINGEAPI_ORIGIN;

  const frameRef = useRef<HTMLIFrameElement>(null);
  const controls = useRef<ControlBridge>(null);
  const [nativeTitle, setNativeTitle] = useState("");
  const custom = playerProvider === "vidrift" && nativeTitle !== progressId;
  const playerShellRef = useRef<HTMLElement>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const resumeSeekSentRef = useRef(false);
  const playerReadyRef = useRef(false);
  const watcherAudioAppliedRef = useRef(false);
  const playerStateRef = useRef<"playing" | "paused">("paused");
  const partyRef = useRef<WatchParty | null>(null);
  const partyPollBusyRef = useRef(false);
  const partyUpdateBusyRef = useRef(false);
  const pendingHostUpdateRef = useRef<{ state: "playing" | "paused"; positionSeconds: number } | null>(null);
  const lastPartySyncCodeRef = useRef("");
  const partyHeartbeatAtRef = useRef(0);
  const [title, setTitle] = useState<WatchDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);
  const [tvUrl, setTvUrl] = useState("");
  const [selectedSeason, setSelectedSeason] = useState(seasonNumber);
  const [episodes, setEpisodes] = useState<AccountEpisode[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState("");
  const [titleAccent, setTitleAccent] = useState("#e50914");
  const [partyCode, setPartyCode] = useState(partyCodeFromUrl);
  const [hostedRoomCode, setHostedRoomCode] = useState("");
  const [watchParty, setWatchParty] = useState<WatchParty | null>(null);
  const [watchTogetherOpen, setWatchTogetherOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [partyBusy, setPartyBusy] = useState(false);
  const [partyError, setPartyError] = useState("");
  const [partyNotice, setPartyNotice] = useState("");
  const [watcherVolume, setWatcherVolume] = useState(1);
  const [watcherMuted, setWatcherMuted] = useState(false);
  const [watcherSubtitleLanguage, setWatcherSubtitleLanguage] = useState("");
  const watcherPlaybackMode = watcherRoleFromUrl || Boolean(partyCode && partyCode !== partyCodeFromUrl && hostedRoomCode !== partyCode);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setTitle(null);
    setDetailsError(false);
    const request = mediaType === "tv" ? getSeries(id, controller.signal) : getMovie(id, controller.signal);
    request.then((details) => {
      if (!controller.signal.aborted) setTitle(details);
    }).catch(() => {
      if (!controller.signal.aborted) setDetailsError(true);
    });
    return () => controller.abort();
  }, [id, mediaType]);

  useEffect(() => {
    if (!title) return;
    const fallback = `hsl(${(Number(id) * 47) % 360} 72% 54%)`;
    setTitleAccent(fallback);
    const image = new window.Image();
    image.crossOrigin = "anonymous";
    image.src = imageUrl(title.backdrop_path ?? title.poster_path ?? "", "w342");
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, 24, 24);
        const pixels = context.getImageData(0, 0, 24, 24).data;
        let red = 0; let green = 0; let blue = 0; let count = 0;
        for (let index = 0; index < pixels.length; index += 16) {
          const r = pixels[index]; const g = pixels[index + 1]; const b = pixels[index + 2];
          const max = Math.max(r, g, b); const min = Math.min(r, g, b);
          if (max - min < 24 || max < 48) continue;
          red += r; green += g; blue += b; count += 1;
        }
        if (count) setTitleAccent(`rgb(${Math.round(red / count)} ${Math.round(green / count)} ${Math.round(blue / count)})`);
      } catch { /* Cross-origin artwork may not allow canvas sampling. */ }
    };
  }, [id, title]);

  useEffect(() => {
    if (!id) return;
    const saved = getSavedProgress(progressId);
    setResumeAt(saved);
    currentTimeRef.current = saved;
  }, [id, progressId]);

  useEffect(() => {
    setSelectedSeason(seasonNumber);
  }, [id, seasonNumber]);

  useEffect(() => {
    if (mediaType !== "tv" || !id || !Number.isFinite(Number(id))) {
      setEpisodes([]);
      setEpisodesLoading(false);
      setEpisodesError("");
      return;
    }
    const controller = new AbortController();
    setEpisodes([]);
    setEpisodesLoading(true);
    setEpisodesError("");
    loadSeriesEpisodes(Number(id), selectedSeason, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setEpisodes(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setEpisodesError(error instanceof Error ? error.message : "Could not load episodes.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setEpisodesLoading(false);
      });
    return () => controller.abort();
  }, [id, mediaType, selectedSeason]);

  const playerUrl = useMemo(() => {
    if (!id) return "";
    const cleanId = encodeURIComponent(id);
    if (playerProvider !== "vidfast") {
      const path = mediaType === "tv"
        ? `/embed/tv/${cleanId}/${seasonNumber}/${episodeNumber}`
        : `/embed/movie/${cleanId}`;
      if (playerProvider === "vidrift") {
        const params = new URLSearchParams({ brandColor: "E50914" });
        if (custom) {
          params.set("hide", "progress,play,volume,skip,time,title,server,next,episodes,subtitles,settings,lock,pip,cast,fullscreen,gradient,pausecard");
          params.set("fs", "parent");
        }
        if (!settings.autoplayPlayer) params.set("autoplay", "0");
        return VIDRIFT_ORIGIN + path + "?" + params.toString();
      }
      const params = new URLSearchParams({
        autoplay: (settings.autoplayPlayer || resumeFallback === progressId) && !watcherPlaybackMode ? "1" : "0",
        color: "E50914",
        download: "0",
        resume: "0",
      });
      if (watcherPlaybackMode && watcherSubtitleLanguage) params.set("sub_lang", watcherSubtitleLanguage);
      return `${BINGEAPI_ORIGIN}${path}?${params.toString()}`;
    }

    const path = mediaType === "tv" ? `/tv/${cleanId}/${seasonNumber}/${episodeNumber}` : `/movie/${cleanId}`;
    const params = new URLSearchParams({
      autoPlay: settings.autoplayPlayer ? "true" : "false",
      theme: "E50914",
    });
    if (resumeAt > 0) params.set("startAt", String(Math.floor(resumeAt)));
    return `${playerOrigin}${path}?${params.toString()}`;
  }, [custom, episodeNumber, id, mediaType, playerOrigin, playerProvider, progressId, resumeFallback, resumeAt, seasonNumber, settings.autoplayPlayer, watcherPlaybackMode, watcherSubtitleLanguage]);

  useEffect(() => { setTvUrl(""); }, [playerUrl, partyCode, partyCodeFromUrl]);
  const sendBingeCommand = useCallback((command: "play" | "pause" | "seek" | "volume" | "mute" | "unmute" | "fullscreen", value?: number) => {
    if (playerProvider !== "bingeapi") return;
    frameRef.current?.contentWindow?.postMessage(
      { source: "bingeapi_player_command", command, ...(value === undefined ? {} : { value }) },
      playerOrigin,
    );
  }, [playerOrigin, playerProvider]);

  useEffect(() => {
    playerReadyRef.current = false;
    watcherAudioAppliedRef.current = false;
    playerStateRef.current = "paused";
    currentTimeRef.current = 0;
    durationRef.current = 0;
    resumeSeekSentRef.current = false;
  }, [playerUrl]);

  const updateHostParty = useCallback(async (state: "playing" | "paused", positionSeconds = currentTimeRef.current) => {
    const activeParty = partyRef.current;
    if (!activeParty?.isHost) return;
    const update = { state, positionSeconds: Math.max(0, positionSeconds) };
    if (partyUpdateBusyRef.current) {
      pendingHostUpdateRef.current = update;
      return;
    }
    partyUpdateBusyRef.current = true;
    try {
      let nextUpdate: typeof update | null = update;
      while (nextUpdate) {
        await postWatchParty({ action: "party_update", code: activeParty.code, ...nextUpdate });
        partyHeartbeatAtRef.current = Date.now();
        nextUpdate = pendingHostUpdateRef.current;
        pendingHostUpdateRef.current = null;
      }
    } catch (requestError) {
      pendingHostUpdateRef.current = null;
      setPartyError(requestError instanceof Error ? requestError.message : "Could not sync the room.");
    } finally {
      partyUpdateBusyRef.current = false;
    }
  }, []);

  useEffect(() => {
    try {
      setHostedRoomCode(window.sessionStorage.getItem("midsnack.watch-room-host") ?? "");
    } catch {
      setHostedRoomCode("");
    }
  }, []);

  useEffect(() => {
    if (partyCodeFromUrl) setWatchTogetherOpen(true);
    if (partyCodeFromUrl !== partyCode) setPartyCode(partyCodeFromUrl);
  }, [partyCode, partyCodeFromUrl]);

  useEffect(() => {
    if (!partyCode) {
      partyRef.current = null;
      setWatchParty(null);
      return;
    }
    if (playerProvider !== "bingeapi") {
      setPartyError("Watch together playback sync currently requires the BingeAPI player.");
      return;
    }
    let active = true;
    let joined = false;
    const loadParty = async () => {
      if (partyPollBusyRef.current) return;
      partyPollBusyRef.current = true;
      try {
        const response = await fetch(`/api/social?party=${encodeURIComponent(partyCode)}`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Could not load this watch room.");
        if (!active || !body?.party) return;
        const serverParty = body.party as WatchParty;
        const nextParty: WatchParty = {
          ...serverParty,
          serverIsHost: serverParty.isHost,
          isHost: serverParty.isHost && hostedRoomCode === serverParty.code,
        };
        partyRef.current = nextParty;
        setWatchParty(nextParty);
        setPartyError("");
        if (!nextParty.isHost && playerProvider === "bingeapi" && playerReadyRef.current) {
          const targetPosition = Math.max(0, Number(nextParty.positionSeconds) || 0);
          const firstSync = lastPartySyncCodeRef.current !== nextParty.code;
          if (firstSync || Math.abs(currentTimeRef.current - targetPosition) > 0.9) sendBingeCommand("seek", targetPosition);
          const targetState = nextParty.state === "playing" ? "playing" : "paused";
          if (firstSync || playerStateRef.current !== targetState) sendBingeCommand(targetState === "playing" ? "play" : "pause");
          lastPartySyncCodeRef.current = nextParty.code;
        }
      } catch (requestError) {
        if (active) setPartyError(requestError instanceof Error ? requestError.message : "Could not load this watch room.");
      } finally {
        partyPollBusyRef.current = false;
      }
    };
    const joinAndLoad = async () => {
      try {
        await postWatchParty({ action: "party_join", code: partyCode });
        joined = true;
        if (active) await loadParty();
      } catch (requestError) {
        if (active) setPartyError(requestError instanceof Error ? requestError.message : "Could not join this watch room.");
      }
    };
    void joinAndLoad();
    const timer = window.setInterval(() => {
      if (joined && document.visibilityState === "visible") void loadParty();
    }, 500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hostedRoomCode, partyCode, playerProvider, sendBingeCommand]);

  useEffect(() => {
    resumeSeekSentRef.current = false;
    playerReadyRef.current = false;
    const handleMessage = (event: MessageEvent<PlayerMessage | string>) => {
      if (event.origin !== playerOrigin || event.source !== frameRef.current?.contentWindow) return;
      let message: PlayerMessage | null = null;
      if (typeof event.data === "string") {
        try { message = JSON.parse(event.data) as PlayerMessage; } catch { return; }
      } else if (event.data && typeof event.data === "object") {
        message = event.data;
      }
      if (!message) return;

      if (playerProvider === "vidrift") {
        if (String(message.tmdbId) !== id) return;
        if (mediaType === "tv" && (Number(message.season) !== seasonNumber || Number(message.episode) !== episodeNumber)) {
          const season = Number(message.season);
          const episode = Number(message.episode);
          if (message.type === "vidrift:episode" && Number.isSafeInteger(season) && season > 0 &&
              Number.isSafeInteger(episode) && episode > 0) {
            const url = new URL(window.location.href);
            url.searchParams.set("season", String(season));
            url.searchParams.set("episode", String(episode));
            router.replace(url.pathname + url.search, { scroll: false });
          }
          return;
        }
        controls.current?.receive(message);
        if (message.type === "vidrift:wont-play") {
          if (currentTimeRef.current > 0) setResumeAt(currentTimeRef.current);
          setFailedTitle(progressId);
          return;
        }
        if (message.type === "vidrift:state" || message.type === "vidrift:paused" || message.type === "vidrift:unpaused" || message.type === "vidrift:progress") {
          playerStateRef.current = message.paused === true || message.type === "vidrift:paused" ? "paused" : "playing";
          const time = Number(message.currentTime);
          const duration = Number(message.duration);
          if (Number.isFinite(time) && time >= 0) currentTimeRef.current = time;
          if (Number.isFinite(duration) && duration > 0) durationRef.current = duration;
        }
        if (message.type === "vidrift:ended" && durationRef.current > 0) currentTimeRef.current = durationRef.current;
        return;
      }

      if (playerProvider === "bingeapi" && message.source === "bingeapi_player") {
        const eventInfo = Number(message.info);
        playerReadyRef.current = true;
        if (watcherPlaybackMode && !watcherAudioAppliedRef.current) {
          sendBingeCommand("volume", watcherMuted ? 0 : watcherVolume);
          if (watcherMuted) sendBingeCommand("mute");
          watcherAudioAppliedRef.current = true;
        }
        if (message.event === "volume" && Number.isFinite(eventInfo)) setWatcherVolume(Math.min(1, Math.max(0, eventInfo)));
        if (message.event === "mute") setWatcherMuted(true);
        if (message.event === "unmute") setWatcherMuted(false);
        if (message.event === "time" && Number.isFinite(eventInfo) && eventInfo >= 0) {
          currentTimeRef.current = eventInfo;
          const activeParty = partyRef.current;
          if (activeParty?.isHost && Date.now() - partyHeartbeatAtRef.current >= 5000) {
            void updateHostParty(playerStateRef.current, eventInfo);
          }
        }
        if (message.event === "duration" && Number.isFinite(eventInfo) && eventInfo > 0) durationRef.current = eventInfo;
        if (message.event === "play" || message.event === "pause") {
          playerStateRef.current = message.event === "play" ? "playing" : "paused";
          const activeParty = partyRef.current;
          if (activeParty?.isHost) void updateHostParty(playerStateRef.current, currentTimeRef.current);
        }
        if (message.event === "seek" && Number.isFinite(eventInfo) && eventInfo >= 0) {
          currentTimeRef.current = eventInfo;
          if (partyRef.current?.isHost) void updateHostParty(playerStateRef.current, eventInfo);
        }
        if (!partyCodeFromUrl && resumeAt > 0 && !resumeSeekSentRef.current) {
          sendBingeCommand("seek", Math.floor(resumeAt));
          resumeSeekSentRef.current = true;
        }
        return;
      }

      const payload = message.data && typeof message.data === "object"
        ? message.data
        : message.status && typeof message.status === "object"
          ? message.status
          : message;
      const nextTime = Number(payload.currentTime ?? payload.time ?? payload.timestamp);
      const nextDuration = Number(payload.duration);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        currentTimeRef.current = nextTime;
      }
      if (Number.isFinite(nextDuration) && nextDuration > 0) {
        durationRef.current = nextDuration;
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [id, mediaType, seasonNumber, episodeNumber, progressId, router, partyCodeFromUrl, playerOrigin, playerProvider, resumeAt, sendBingeCommand, updateHostParty, watcherMuted, watcherPlaybackMode, watcherVolume]);

  const playerName = playerProvider === "vidrift" ? "VidRift" : playerProvider === "bingeapi" ? "BingeAPI" : "VidFast";

  const saveProgress = useCallback(() => {
    const watched = currentTimeRef.current;
    if (!title || watched <= 0) return;
    const identity: Movie = {
      ...title,
      id: mediaType === "tv" ? progressId : id,
      tmdb_id: Number(id) || undefined,
      media_type: mediaType,
      ...(mediaType === "tv" ? {
        series_id: id,
        season_number: seasonNumber,
        episode_number: episodeNumber,
        title: `${title.title} · S${String(seasonNumber).padStart(2, "0")} E${String(episodeNumber).padStart(2, "0")}`,
      } : {}),
    };
    const total = durationRef.current || (title.runtime > 0 ? title.runtime * 60 : 45 * 60);
    saveWatchProgress(identity, watched, total);
  }, [episodeNumber, id, mediaType, progressId, seasonNumber, title]);

  useEffect(() => {
    const interval = window.setInterval(saveProgress, 10000);
    const flush = () => saveProgress();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      saveProgress();
    };
  }, [saveProgress]);

  const createWatchRoom = async () => {
    if (!title || playerProvider === "vidfast" || partyBusy) return;
    setPartyBusy(true);
    setPartyError("");
    setPartyNotice("");
    try {
      const episode = mediaType === "tv" ? {
        season: seasonNumber,
        episode: episodeNumber,
        name: episodes.find((item) => item.episodeNumber === episodeNumber)?.name ?? "",
      } : null;
      const roomTitle = {
        id: Number(id) || id,
        mediaType,
        title: title.title,
        year: title.release_date?.slice(0, 4) ?? "",
        posterUrl: title.poster_path ? imageUrl(title.poster_path, "w342") : null,
        backdropUrl: title.backdrop_path ? imageUrl(title.backdrop_path, "w1280") : null,
      };
      const body = await postWatchParty({ action: "party_create", title: roomTitle, episode });
      const code = typeof body.code === "string" ? body.code.toUpperCase() : "";
      if (!code) throw new Error("The room was created without a code. Try again.");
      try {
        window.sessionStorage.setItem("midsnack.watch-room-host", code);
      } catch {
        // The host role remains active in this page session if storage is unavailable.
      }
      if (playerProvider === "vidrift") setResumeAt(currentTimeRef.current || resumeAt);
      setHostedRoomCode(code);
      const optimisticParty: WatchParty = {
        code,
        isHost: true,
        serverIsHost: true,
        hostId: "",
        title: { id: roomTitle.id, mediaType, title: title.title },
        episode,
        state: playerStateRef.current,
        positionSeconds: currentTimeRef.current,
        members: [],
      };
      partyRef.current = optimisticParty;
      setWatchParty(optimisticParty);
      setPartyCode(code);
      const url = new URL(window.location.href);
      url.searchParams.set("party", code);
      url.searchParams.delete("partyRole");
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
      void updateHostParty(playerStateRef.current, currentTimeRef.current);
      setPartyNotice("Room ready. Share this code with your friends.");
    } catch (requestError) {
      setPartyError(requestError instanceof Error ? requestError.message : "Could not create a watch room.");
    } finally {
      setPartyBusy(false);
    }
  };

  const joinWatchRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6 || playerProvider === "vidfast" || partyBusy) return;
    setPartyBusy(true);
    setPartyError("");
    setPartyNotice("");
    try {
      await postWatchParty({ action: "party_join", code });
      const response = await fetch(`/api/social?party=${encodeURIComponent(code)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.party?.title?.id) {
        throw new Error(typeof body?.error === "string" ? body.error : "Could not open that watch room.");
      }
      const joinedParty = body.party as WatchParty;
      const params = new URLSearchParams({
        id: String(joinedParty.title.id),
        type: joinedParty.title.mediaType === "tv" ? "tv" : "movie",
        party: code,
        partyRole: "watcher",
      });
      if (joinedParty.title.mediaType === "tv") {
        params.set("season", String(joinedParty.episode?.season ?? 1));
        params.set("episode", String(joinedParty.episode?.episode ?? 1));
      }
      setPartyCode(code);
      setWatchTogetherOpen(false);
      router.replace(`/account/watch/?${params.toString()}`, { scroll: false });
    } catch (requestError) {
      setPartyError(requestError instanceof Error ? requestError.message : "Could not join that watch room.");
    } finally {
      setPartyBusy(false);
    }
  };

  const copyRoomCode = async () => {
    if (!watchParty) return;
    try {
      await navigator.clipboard.writeText(watchParty.code);
      setPartyNotice("Room code copied.");
    } catch {
      setPartyNotice(`Share room code ${watchParty.code} with your friends.`);
    }
  };

  const leaveWatchRoom = async () => {
    if (!watchParty || partyBusy) return;
    setPartyBusy(true);
    try {
      if (!(watchParty.serverIsHost && !watchParty.isHost)) {
        await postWatchParty({ action: "party_leave", code: watchParty.code });
      }
      partyRef.current = null;
      setWatchParty(null);
      setPartyCode("");
      if (watchParty.isHost && hostedRoomCode === watchParty.code) {
        try {
          window.sessionStorage.removeItem("midsnack.watch-room-host");
        } catch {
          // No-op if browser storage is unavailable.
        }
        setHostedRoomCode("");
      }
      setResumeAt(currentTimeRef.current);
      setPartyNotice("You left the watch room.");
      const url = new URL(window.location.href);
      url.searchParams.delete("party");
      url.searchParams.delete("partyRole");
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
    } catch (requestError) {
      setPartyError(requestError instanceof Error ? requestError.message : "Could not leave the room.");
    } finally {
      setPartyBusy(false);
    }
  };

  const releaseYear = title?.release_date?.slice(0, 4) ?? "";
  const isRoomHost = Boolean(watchParty?.isHost && watchParty.code === partyCode && hostedRoomCode === partyCode);
  const isRoomWatcher = Boolean(partyCode || partyCodeFromUrl) && !isRoomHost;
  const watchTogetherStatus = watchParty?.code === partyCode
    ? `${watchParty.members.length || 1} watching · ${isRoomHost ? "HOST · controls enabled" : "WATCHER · following host"}`
    : partyCode
      ? "Joining room · player locked"
      : "Create a room or join friends with a code.";
  const runtimeLabel = title && title.runtime > 0
    ? [Math.floor(title.runtime / 60) ? `${Math.floor(title.runtime / 60)}h` : "", title.runtime % 60 ? `${title.runtime % 60}m` : ""].filter(Boolean).join(" ")
    : "";
  const credits = title && "directors" in title ? title.directors : title && "creators" in title ? title.creators : [];
  const creditsLabel = title && "directors" in title ? "Director" : "Creator";
  if (!id || (mediaType === "tv" && (!searchParams.get("season") || !searchParams.get("episode")))) {
    return (
      <main className={styles.page}>
        <div className={styles.message}><h1>Choose a title to play</h1><p>The movie or episode link is missing its title information.</p><Link href="/account/">Back to MidSnack</Link></div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <div className={styles.ambient} aria-hidden="true">
        {title?.backdrop_path || title?.poster_path ? <Image src={imageUrl(title.backdrop_path ?? title.poster_path ?? "", "w1280")} alt="" fill sizes="100vw" priority /> : null}
      </div>
      <header className={styles.header}>
        <Link className={styles.backLink} href="/account/" aria-label="Back to MidSnack"><span aria-hidden="true">←</span><span>Back</span></Link>
        <Link className={styles.brand} href="/account/" aria-label="MidSnack home">MID<span>SNACK</span></Link>
        <div className={styles.headerTitle}>{title?.title ?? "Now playing"}</div>
        <div className={styles.headerActions}><span>{mediaType === "tv" ? `S${String(seasonNumber).padStart(2, "0")} · E${String(episodeNumber).padStart(2, "0")}` : "MOVIE"}</span></div>
      </header>

      <div className={styles.content}>
        <section
          ref={playerShellRef}
          className={styles.playerShell}
          aria-label={title ? `Playing ${title.title}` : "Video player"}
        >
          {tvUrl === playerUrl && tvUrl && !partyCode && !partyCodeFromUrl ?
            <div className={styles.tvScreen}>Playing on TV</div> : <iframe
            ref={frameRef}
            key={playerUrl}
            className={`${styles.vidfastFrame}${isRoomWatcher ? ` ${styles.playerFollowerLocked}` : ""}`}
            src={playerUrl}
            onLoad={playerProvider === "vidrift" ? event => {
              controls.current?.connect();
              if (resumeAt > 0) event.currentTarget.contentWindow?.postMessage(
                { type: "vidrift:resume", currentTime: resumeAt }, VIDRIFT_ORIGIN,
              );
            } : undefined}
            title={title ? `${playerName} player for ${title.title}` : `${playerName} player`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            inert={custom}
            tabIndex={isRoomWatcher || custom ? -1 : 0}
            aria-disabled={isRoomWatcher ? true : undefined}
          />}
          {custom && (
            <VidRiftControls key={"controls:" + playerUrl} ref={controls} frame={frameRef} shell={playerShellRef}
              title={title?.title ?? "MidSnack"} origin={VIDRIFT_ORIGIN}
              episode={mediaType === "tv" ? { season: seasonNumber, number: episodeNumber } : undefined}
              episodes={selectedSeason === seasonNumber ? episodes : []}
              onEpisode={number => {
                const url = new URL(window.location.href);
                url.searchParams.set("episode", String(number));
                router.replace(url.pathname + url.search, { scroll: false });
              }}
              onBlockedPlay={() => {
                setResumeAt(currentTimeRef.current || resumeAt);
                setResumeFallback(progressId);
                setFailedTitle(progressId);
              }}
              onNative={() => {
                setResumeAt(currentTimeRef.current || resumeAt);
                setNativeTitle(progressId);
              }}
            />
          )}
          {isRoomWatcher ? (
            <div className={styles.watcherControls} aria-label="Your local player settings">
              <button
                type="button"
                className={styles.watcherMuteButton}
                onClick={() => {
                  const nextMuted = !watcherMuted;
                  setWatcherMuted(nextMuted);
                  sendBingeCommand(nextMuted ? "mute" : "unmute");
                  if (!nextMuted) sendBingeCommand("volume", watcherVolume);
                }}
                aria-label={watcherMuted ? "Unmute" : "Mute"}
                title={watcherMuted ? "Unmute" : "Mute"}
              >
                {watcherMuted ? "Unmute" : "Mute"}
              </button>
              <input
                className={styles.watcherVolume}
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={watcherMuted ? 0 : watcherVolume}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setWatcherVolume(value);
                  if (watcherMuted && value > 0) setWatcherMuted(false);
                  sendBingeCommand("volume", value);
                }}
                aria-label="Your volume"
              />
              <label className={styles.watcherSubtitleLabel}>
                <span>Subtitles</span>
                <select
                  value={watcherSubtitleLanguage}
                  onChange={(event) => setWatcherSubtitleLanguage(event.target.value)}
                  aria-label="Your subtitle language"
                >
                  <option value="">Player default</option>
                  <option value="eng">English</option>
                  <option value="alb">Albanian</option>
                  <option value="spa">Spanish</option>
                  <option value="fre">French</option>
                  <option value="ger">German</option>
                  <option value="ita">Italian</option>
                  <option value="jpn">Japanese</option>
                </select>
              </label>
              <button
                type="button"
                className={styles.watcherFullscreenButton}
                onClick={() => {
                  const shell = playerShellRef.current;
                  if (document.fullscreenElement === shell) {
                    void document.exitFullscreen();
                  } else if (shell?.requestFullscreen) {
                    void shell.requestFullscreen().catch(() => sendBingeCommand("fullscreen"));
                  } else {
                    sendBingeCommand("fullscreen");
                  }
                }}
                aria-label="Toggle fullscreen"
                title="Fullscreen"
              >
                Fullscreen
              </button>
            </div>
          ) : null}
        </section>

        {playerProvider === "bingeapi" && !partyCode && !partyCodeFromUrl && (
          <TvPlayback key={playerUrl} url={playerUrl} pause={() => sendBingeCommand("pause")}
            position={()=>currentTimeRef.current || resumeAt}
            onTime={(seconds,duration)=>{
              currentTimeRef.current = seconds;
              if (duration) durationRef.current = duration;
              setTvUrl(playerUrl);
            }}
            onStop={()=>{
              resumeSeekSentRef.current = false;
              setResumeAt(currentTimeRef.current);
              setTvUrl("");
            }}/>
        )}
        <section className={styles.watchTogether} aria-label="Watch together">
          <div className={styles.watchTogetherIntro}>
            <span className={styles.watchTogetherIcon} aria-hidden="true">
              <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.4-3.1 2.3-4.8 5.5-4.8s5.1 1.7 5.5 4.8M16 6.5a3 3 0 0 1 0 5.8M17 14.6c2 .6 3.2 2 3.6 4.4" /></svg>
            </span>
            <span className={styles.watchTogetherCopy}>
              <strong>{watchParty ? "Watching together" : "Watch together"}</strong>
              <small>{watchTogetherStatus}</small>
            </span>
          </div>
          <button
            type="button"
            className={styles.watchTogetherToggle}
            onClick={() => setWatchTogetherOpen((open) => !open)}
            aria-expanded={watchTogetherOpen}
          >
            {watchParty?.code === partyCode ? `Room ${watchParty.code}` : watchTogetherOpen ? "Close" : "Set up room"}
          </button>
          {watchTogetherOpen ? (
            <div className={styles.watchTogetherPanel}>
              {playerProvider === "vidfast" ? (
                <p className={styles.watchTogetherHint}>Playback sync is available with the BingeAPI player. Switch the account player provider to use watch rooms.</p>
              ) : watchParty?.code === partyCode ? (
                <div className={styles.watchRoomActive}>
                  <div><span>ROOM CODE · {isRoomHost ? "HOST" : "WATCHER"}</span><strong>{watchParty.code}</strong><small>{isRoomHost ? "Share this code. Your playback controls lead the room." : `Following ${watchParty.members.find((member) => member.id === watchParty.hostId)?.username ?? "the host"} at the same playback position.`}</small></div>
                  <div className={styles.watchRoomActions}>
                    <button type="button" onClick={() => void copyRoomCode()}>Copy code</button>
                    <button type="button" onClick={() => void leaveWatchRoom()} disabled={partyBusy}>{partyBusy ? "Leaving…" : isRoomHost ? "End room" : "Leave room"}</button>
                  </div>
                </div>
              ) : (
                <div className={styles.watchRoomSetup}>
                  <div className={styles.watchRoomCreate}>
                    <div><strong>Start a room for this title</strong><small>Your friends join the same movie or episode. You control playback.</small></div>
                    <button type="button" onClick={() => void createWatchRoom()} disabled={!title || partyBusy}>{partyBusy ? "Creating…" : "Create room"}</button>
                  </div>
                  <form className={styles.watchRoomJoin} onSubmit={joinWatchRoom}>
                    <label htmlFor="watch-room-code">Have a room code?</label>
                    <div><input id="watch-room-code" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="6 character code" autoComplete="off" maxLength={6} /><button type="submit" disabled={joinCode.length !== 6 || partyBusy}>{partyBusy ? "Joining…" : "Join room"}</button></div>
                  </form>
                </div>
              )}
              {partyNotice ? <p className={styles.watchTogetherNotice} role="status">{partyNotice}</p> : null}
              {partyError ? <p className={styles.watchTogetherError} role="alert">{partyError}</p> : null}
            </div>
          ) : null}
        </section>

        {mediaType === "movie" ? (
          <section className={styles.titlePanel} aria-label="Now watching">
            <div className={styles.poster}>{title?.poster_path ? <Image src={imageUrl(title.poster_path, "w342")} alt={`${title.title} poster`} fill sizes="(max-width: 680px) 64px, 92px" /> : null}</div>
            <div className={styles.titleCopy}>
              <div className={styles.titleLine}><h1>{title?.title ?? "Loading movie…"}</h1>{releaseYear ? <span>{releaseYear}</span> : null}</div>
              <div className={styles.facts}><span>Film</span>{runtimeLabel ? <span>{runtimeLabel}</span> : null}{title && title.vote_average > 0 ? <span className={styles.rating}>★ {title.vote_average.toFixed(1)}</span> : null}</div>
              {detailsError ? <p className={styles.errorText} role="status">Title information could not load. The {playerName} player can still try this ID.</p> : null}
            </div>
            <aside className={styles.titleAside}>
              {title?.genres.length ? <ul>{title.genres.slice(0, 4).map((genre) => <li key={genre.id}>{genre.name}</li>)}</ul> : null}
              {title && title.cast.length ? <div className={styles.credits}><p><strong>Starring</strong> {title.cast.slice(0, 5).map((person) => person.name).join(", ")}</p></div> : null}
            </aside>
          </section>
        ) : null}

        {mediaType === "movie" && title?.overview ? (
          <section className={styles.movieDescription} aria-labelledby="account-watch-description-title">
            <span>ABOUT THE FILM</span>
            <h2 id="account-watch-description-title">{title.title}</h2>
            <p>{title.overview}</p>
          </section>
        ) : null}

        {title && "seasons" in title ? (
          <section className={accountStyles.episodesSection} aria-labelledby="account-watch-episodes-title" style={{ "--episode-accent": titleAccent, background: "transparent" } as React.CSSProperties}>
            <header className={accountStyles.episodesHeader}>
              <h2 id="account-watch-episodes-title">{title.seasons.find((season) => season.season_number === selectedSeason)?.name ?? `Season ${selectedSeason}`}</h2>
              {title.seasons.length ? (
                <details className={accountStyles.episodesSeasonPicker}>
                  <summary aria-label="Choose season">
                    <span>{title.seasons.find((season) => season.season_number === selectedSeason)?.name ?? `Season ${selectedSeason}`}</span>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
                  </summary>
                  <div className={accountStyles.episodesSeasonMenu}>
                    {title.seasons.map((season) => (
                      <button type="button" className={season.season_number === selectedSeason ? accountStyles.episodesSeasonActive : ""} aria-current={season.season_number === selectedSeason ? "true" : undefined} key={season.id} onClick={(event) => { setSelectedSeason(season.season_number); const picker = event.currentTarget.closest("details"); if (picker) picker.open = false; }}>
                        {season.name || `Season ${season.season_number}`}
                      </button>
                    ))}
                  </div>
                </details>
              ) : null}
            </header>
            <div className={accountStyles.episodesList} aria-busy={episodesLoading}>
              {episodesLoading ? <p className={accountStyles.episodesMessage}>Loading episodes…</p> : null}
              {!episodesLoading && episodesError ? <p className={accountStyles.episodesMessage}>{episodesError}</p> : null}
              {!episodesLoading && !episodesError && episodes.length === 0 ? <p className={accountStyles.episodesMessage}>No episodes are available for this season.</p> : null}
              {!episodesLoading && !episodesError ? episodes.map((episode) => (
                <Link
                  className={`${accountStyles.episodeCard}${selectedSeason === seasonNumber && episode.episodeNumber === episodeNumber + 1 ? ` ${styles.nextEpisode}` : ""}`}
                  href={`/account/watch/?id=${encodeURIComponent(id)}&type=tv&season=${selectedSeason}&episode=${episode.episodeNumber}`}
                  key={episode.id}
                  aria-current={selectedSeason === seasonNumber && episode.episodeNumber === episodeNumber + 1 ? "true" : undefined}
                  aria-label={`${selectedSeason === seasonNumber && episode.episodeNumber === episodeNumber + 1 ? "Next episode" : "Play episode"} — season ${selectedSeason}, episode ${episode.episodeNumber}: ${episode.name}`}
                >
                  <span className={accountStyles.episodeNumber}>{episode.episodeNumber}.</span>
                  {episode.stillUrl ? <img className={accountStyles.episodeStill} src={episode.stillUrl} alt="" loading="lazy" decoding="async" /> : <span className={accountStyles.episodeStillFallback}>E{String(episode.episodeNumber).padStart(2, "0")}</span>}
                  <span className={accountStyles.episodeDetails}><strong>{episode.name}</strong>{episode.overview ? <span className={accountStyles.episodeOverview}>{episode.overview}</span> : null}</span>
                </Link>
              )) : null}
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
