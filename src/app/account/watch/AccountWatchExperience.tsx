"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNovaSettings } from "@/components/Providers";
import { getSavedProgress, saveWatchProgress } from "@/lib/storage";
import { getMovie, getSeries, imageUrl } from "@/lib/tmdb";
import type { Movie, MovieDetails, SeriesDetails } from "@/lib/types";
import { loadSeriesEpisodes, type AccountEpisode } from "../accountCatalog";
import accountStyles from "../AccountExperience.module.css";
import styles from "./AccountWatchExperience.module.css";

const VIDFAST_ORIGIN = "https://vidfast.vc";
const VIDFAST_SERVERS = ["Proxy-01", "Proxy-02", "Proxy-03", "Proxy-04", "Proxy-05", "Proxy-06"];
const SUBTITLE_LANGUAGES = [
  ["off", "Off"], ["en", "English"], ["sq", "Albanian"], ["ar", "Arabic"], ["de", "German"],
  ["es", "Spanish"], ["fr", "French"], ["it", "Italian"], ["ja", "Japanese"],
  ["ko", "Korean"], ["nl", "Dutch"], ["pl", "Polish"], ["pt", "Portuguese"],
  ["ru", "Russian"], ["tr", "Turkish"], ["zh", "Chinese"],
] as const;

type WatchDetails = MovieDetails | SeriesDetails;
type PlayerMessage = {
  type?: string;
  event?: string;
  data?: Record<string, unknown>;
  status?: Record<string, unknown>;
  [key: string]: unknown;
};

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const wholeSeconds = Math.floor(seconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const remainder = wholeSeconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function PlayerIcon({ name }: { name: "play" | "pause" | "back" | "forward" | "volume" | "muted" | "settings" | "fullscreen" | "exitFullscreen" }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "play") return <svg {...common} fill="currentColor" stroke="none"><path d="M7 4.8c0-.8.9-1.3 1.6-.9l11 7.1a1.2 1.2 0 0 1 0 2L8.6 20.1c-.7.4-1.6-.1-1.6-.9V4.8Z" /></svg>;
  if (name === "pause") return <svg {...common} fill="currentColor" stroke="none"><path d="M7 5.3c0-.7.6-1.3 1.3-1.3h1.4C10.4 4 11 4.6 11 5.3v13.4c0 .7-.6 1.3-1.3 1.3H8.3c-.7 0-1.3-.6-1.3-1.3V5.3Zm6 0c0-.7.6-1.3 1.3-1.3h1.4c.7 0 1.3.6 1.3 1.3v13.4c0 .7-.6 1.3-1.3 1.3h-1.4c-.7 0-1.3-.6-1.3-1.3V5.3Z" /></svg>;
  if (name === "back" || name === "forward") return <svg {...common} viewBox="0 0 28 24"><path d={name === "back" ? "M9 5 4.5 8.5 9 12M5 8.5h8a7 7 0 0 1 0 14" : "M19 5l4.5 3.5L19 12m4-3.5h-8a7 7 0 0 0 0 14"} /><text x="14" y="16.5" fill="currentColor" stroke="none" fontSize="7" fontWeight="700" textAnchor="middle">10</text></svg>;
  if (name === "volume" || name === "muted") return <svg {...common}><path d="M11 5 6 9H3v6h3l5 4V5Z" />{name === "volume" ? <><path d="M15 9a5 5 0 0 1 0 6" /><path d="M18 6a9 9 0 0 1 0 12" /></> : <><path d="m16 9 5 6m0-6-5 6" /></>}</svg>;
  if (name === "settings") return <svg {...common}><circle cx="12" cy="12" r="3.1" /><path d="M19.4 13.5a7.8 7.8 0 0 0 0-3l1.4-1.1-1.5-2.6-1.7.6a7.7 7.7 0 0 0-2.6-1.5L14.7 4h-3.1l-.3 1.9a7.7 7.7 0 0 0-2.6 1.5L7 6.8 5.5 9.4l1.4 1.1a7.8 7.8 0 0 0 0 3l-1.4 1.1L7 17.2l1.7-.6a7.7 7.7 0 0 0 2.6 1.5l.3 1.9h3.1l.3-1.9a7.7 7.7 0 0 0 2.6-1.5l1.7.6 1.5-2.6-1.4-1.1Z" /></svg>;
  return name === "fullscreen" ? <svg {...common}><path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4" /></svg> : <svg {...common}><path d="M8 4H4v4m12 12h4v-4M4 16v4h4m12-12V4h-4" /></svg>;
}

export default function AccountWatchExperience() {
  const searchParams = useSearchParams();
  const { settings } = useNovaSettings();
  const id = searchParams.get("id")?.trim() ?? "";
  const mediaType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const seasonNumber = Math.max(1, Number(searchParams.get("season")) || 1);
  const episodeNumber = Math.max(1, Number(searchParams.get("episode")) || 1);
  const progressId = mediaType === "tv" ? `${id}:s${seasonNumber}e${episodeNumber}` : id;

  const frameRef = useRef<HTMLIFrameElement>(null);
  const shellRef = useRef<HTMLElement>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const volumeBeforeMuteRef = useRef(0.8);
  const [title, setTitle] = useState<WatchDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [subtitleLanguage, setSubtitleLanguage] = useState(settings.subtitleLanguage || "en");
  const [server, setServer] = useState("auto");
  const [autoNext, setAutoNext] = useState(true);
  const [castState, setCastState] = useState<"idle" | "connecting" | "connected">("idle");
  const [selectedSeason, setSelectedSeason] = useState(seasonNumber);
  const [episodes, setEpisodes] = useState<AccountEpisode[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [titleAccent, setTitleAccent] = useState("#e50914");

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
    setCurrentTime(saved);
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
    const path = mediaType === "tv"
      ? `/tv/${cleanId}/${seasonNumber}/${episodeNumber}`
      : `/movie/${cleanId}`;
    const params = new URLSearchParams({
      autoPlay: settings.autoplayPlayer ? "true" : "false",
      title: "false",
      poster: "false",
      theme: "E50914",
      sub: subtitleLanguage,
      hideServer: "true",
      fullscreenButton: "false",
      chromecast: "false",
    });
    if (mediaType === "tv") {
      params.set("nextButton", "true");
      params.set("autoNext", autoNext ? "true" : "false");
    }
    if (server !== "auto") params.set("server", server);
    if (resumeAt > 0) params.set("startAt", String(Math.floor(resumeAt)));
    return `${VIDFAST_ORIGIN}${path}?${params.toString()}`;
  }, [autoNext, episodeNumber, id, mediaType, resumeAt, seasonNumber, server, settings.autoplayPlayer, subtitleLanguage]);

  const sendCommand = useCallback((command: string, values: Record<string, string | number | boolean> = {}) => {
    frameRef.current?.contentWindow?.postMessage({ command, ...values }, VIDFAST_ORIGIN);
  }, []);

  const updateControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current !== null) window.clearTimeout(hideControlsTimerRef.current);
    if (isPlaying && !settingsOpen) {
      hideControlsTimerRef.current = window.setTimeout(() => setControlsVisible(false), 3200);
    }
  }, [isPlaying, settingsOpen]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent<PlayerMessage | string>) => {
      if (event.origin !== VIDFAST_ORIGIN || event.source !== frameRef.current?.contentWindow) return;
      let message: PlayerMessage | null = null;
      if (typeof event.data === "string") {
        try { message = JSON.parse(event.data) as PlayerMessage; } catch { return; }
      } else if (event.data && typeof event.data === "object") {
        message = event.data;
      }
      if (!message) return;

      const payload = message.data && typeof message.data === "object"
        ? message.data
        : message.status && typeof message.status === "object"
          ? message.status
          : message;
      const eventName = String(payload.event ?? message.event ?? payload.type ?? message.type ?? "").toLowerCase();
      const nextTime = Number(payload.currentTime ?? payload.time ?? payload.timestamp);
      const nextDuration = Number(payload.duration);
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        currentTimeRef.current = nextTime;
        setCurrentTime(nextTime);
      }
      if (Number.isFinite(nextDuration) && nextDuration > 0) {
        durationRef.current = nextDuration;
        setDuration(nextDuration);
      }
      if (typeof payload.volume === "number") setVolume(Math.min(1, Math.max(0, payload.volume)));
      if (typeof payload.muted === "boolean") setMuted(payload.muted);
      if (typeof payload.playing === "boolean") setIsPlaying(payload.playing);
      if (eventName.includes("ready") || eventName === "playerstatus" || eventName === "status") setPlayerReady(true);
      if (eventName === "play" || eventName === "playing") {
        setIsPlaying(true);
        setPlayerReady(true);
      }
      if (eventName === "pause" || eventName === "paused") setIsPlaying(false);
      if (eventName === "ended") setIsPlaying(false);
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  useEffect(() => {
    const updateFullscreen = () => setFullscreen(document.fullscreenElement === shellRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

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

  useEffect(() => () => {
    if (hideControlsTimerRef.current !== null) window.clearTimeout(hideControlsTimerRef.current);
  }, []);

  const togglePlayback = () => {
    sendCommand(isPlaying ? "pause" : "play");
    setIsPlaying(!isPlaying);
    updateControlsVisibility();
  };

  const seekBy = (amount: number) => {
    const target = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, currentTimeRef.current + amount));
    currentTimeRef.current = target;
    setCurrentTime(target);
    sendCommand("seek", { time: target });
    updateControlsVisibility();
  };

  const changeSeek = (value: number) => {
    currentTimeRef.current = value;
    setCurrentTime(value);
    sendCommand("seek", { time: value });
    updateControlsVisibility();
  };

  const changeVolume = (value: number) => {
    const next = Math.max(0, Math.min(1, value));
    setVolume(next);
    setMuted(next === 0);
    if (next > 0) volumeBeforeMuteRef.current = next;
    sendCommand("volume", { level: next });
  };

  const toggleMute = () => {
    if (muted || volume === 0) {
      const next = volumeBeforeMuteRef.current || 0.8;
      setMuted(false);
      setVolume(next);
      sendCommand("volume", { level: next });
    } else {
      volumeBeforeMuteRef.current = volume;
      setMuted(true);
      setVolume(0);
      sendCommand("volume", { level: 0 });
    }
  };

  const toggleFullscreen = async () => {
    const shell = shellRef.current;
    if (!shell) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (shell.requestFullscreen) await shell.requestFullscreen();
      else sendCommand("fullscreen");
    } catch {
      sendCommand("fullscreen");
    }
  };

  const handleCast = async () => {
    type CastConnection = { addEventListener: (type: string, listener: () => void, options?: AddEventListenerOptions) => void };
    type CastRequest = new (urls: string[]) => { start: () => Promise<CastConnection> };
    const PresentationRequestConstructor = (window as Window & { PresentationRequest?: CastRequest }).PresentationRequest;
    if (!PresentationRequestConstructor) return;
    const castUrl = new URL(playerUrl);
    castUrl.searchParams.set("autoPlay", "true");
    setCastState("connecting");
    try {
      const connection = await new PresentationRequestConstructor([castUrl.toString()]).start();
      setCastState("connected");
      sendCommand("pause");
      const reset = () => setCastState("idle");
      connection.addEventListener("close", reset, { once: true });
      connection.addEventListener("terminate", reset, { once: true });
    } catch {
      setCastState("idle");
    }
  };

  const releaseYear = title?.release_date?.slice(0, 4) ?? "";
  const runtimeLabel = title && title.runtime > 0
    ? [Math.floor(title.runtime / 60) ? `${Math.floor(title.runtime / 60)}h` : "", title.runtime % 60 ? `${title.runtime % 60}m` : ""].filter(Boolean).join(" ")
    : "";
  const credits = title && "directors" in title ? title.directors : title && "creators" in title ? title.creators : [];
  const creditsLabel = title && "directors" in title ? "Director" : "Creator";
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const nextEpisodeHref = (() => {
    if (!title || !("seasons" in title)) return "";
    const followingEpisode = selectedSeason === seasonNumber ? episodes.find((episode) => episode.episodeNumber > episodeNumber) : undefined;
    if (followingEpisode) return `/account/watch/?id=${encodeURIComponent(id)}&type=tv&season=${seasonNumber}&episode=${followingEpisode.episodeNumber}`;
    const followingSeason = title.seasons.filter((season) => season.season_number > seasonNumber && season.season_number >= 0).sort((a, b) => a.season_number - b.season_number)[0];
    return followingSeason ? `/account/watch/?id=${encodeURIComponent(id)}&type=tv&season=${followingSeason.season_number}&episode=1` : "";
  })();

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
          ref={shellRef}
          style={{ "--title-accent": titleAccent } as React.CSSProperties}
          className={`${styles.playerShell}${fullscreen ? ` ${styles.isFullscreen}` : ""}`}
          aria-label={title ? `Playing ${title.title}` : "Video player"}
          onPointerMove={updateControlsVisibility}
          onFocus={updateControlsVisibility}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === " ") { event.preventDefault(); togglePlayback(); }
            if (event.key === "ArrowLeft") { event.preventDefault(); seekBy(-10); }
            if (event.key === "ArrowRight") { event.preventDefault(); seekBy(10); }
            if (event.key === "ArrowUp") { event.preventDefault(); changeVolume(Math.min(1, volume + 0.05)); }
            if (event.key === "ArrowDown") { event.preventDefault(); changeVolume(Math.max(0, volume - 0.05)); }
            if (event.key.toLowerCase() === "m") { event.preventDefault(); toggleMute(); }
            if (event.key.toLowerCase() === "f") { event.preventDefault(); void toggleFullscreen(); }
          }}
          tabIndex={0}
        >
          <iframe
            ref={frameRef}
            key={playerUrl}
            className={styles.vidfastFrame}
            src={playerUrl}
            title={title ? `VidFast player for ${title.title}` : "VidFast player"}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            loading="eager"
            onLoad={() => {
              setPlayerReady(true);
              window.setTimeout(() => sendCommand("getStatus"), 500);
            }}
          />
          <div className={styles.playerTopBar}>
            <button className={styles.playerTopButton} type="button" onClick={() => setSettingsOpen((open) => !open)} aria-label="Player options" aria-expanded={settingsOpen}>
              <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9.2 23.6h14.2a5.2 5.2 0 0 0 .2-10.4A7.8 7.8 0 0 0 8.8 12a5.9 5.9 0 0 0 .4 11.6Z" /></svg>
            </button>
            <div className={styles.playerTopTitle}><span>You're Watching</span><strong>{title?.title ?? "Now playing"}{releaseYear ? ` (${releaseYear})` : ""}</strong></div>
            <button className={styles.playerTopButton} type="button" onClick={() => void handleCast()} aria-label="Cast to display" title="Cast to display">
              <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 6h20a2 2 0 0 1 2 2v17h-8M5 21v4h4M5 15a10 10 0 0 1 10 10M5 10a15 15 0 0 1 15 15" /></svg>
            </button>
          </div>
          {!playerReady ? <div className={styles.loading}><span className={styles.spinner} />Connecting to VidFast</div> : null}
          {mediaType === "tv" && nextEpisodeHref && duration > 0 && progressPercent >= 90 ? <Link className={styles.nextUpButton} href={nextEpisodeHref}><span>Next episode</span><strong>{selectedSeason === seasonNumber ? episodes.find((episode) => episode.episodeNumber > episodeNumber)?.name ?? "Continue series" : "Continue series"}</strong><span aria-hidden="true">▶</span></Link> : null}
          <div className={`${styles.playerChrome}${controlsVisible ? ` ${styles.controlsVisible}` : ""}`}>
            <div className={styles.controlPanel}>
              <div className={styles.progressRow}>
                <input
                  className={styles.progress}
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={1}
                  value={duration > 0 ? Math.min(currentTime, duration) : 0}
                  onChange={(event) => changeSeek(Number(event.target.value))}
                  style={{ "--progress": `${progressPercent}%` } as React.CSSProperties}
                  aria-label="Seek video"
                />
              </div>
              <div className={styles.controlRow}>
                <div className={styles.controlGroup}>
                  <button className={styles.controlButton} type="button" onClick={togglePlayback} aria-label={isPlaying ? "Pause" : "Play"}><PlayerIcon name={isPlaying ? "pause" : "play"} /></button>
                  <button className={styles.controlButton} type="button" onClick={() => seekBy(-10)} aria-label="Back 10 seconds"><PlayerIcon name="back" /></button>
                  <button className={styles.controlButton} type="button" onClick={() => seekBy(10)} aria-label="Forward 10 seconds"><PlayerIcon name="forward" /></button>
                  <button className={styles.controlButton} type="button" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}><PlayerIcon name={muted ? "muted" : "volume"} /></button>
                  <input className={styles.volume} type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(event) => changeVolume(Number(event.target.value))} aria-label="Volume" />
                  <span className={styles.timeReadout}>{formatTime(currentTime)} / {formatTime(duration)}</span>
                </div>
                <div className={styles.controlGroup}>
                  <button className={`${styles.controlButton} ${subtitleLanguage !== "off" ? styles.activeControl : ""}`} type="button" aria-pressed={subtitleLanguage !== "off"} onClick={() => { setResumeAt(Math.floor(currentTimeRef.current)); setSubtitleLanguage((language) => language === "off" ? (settings.subtitleLanguage || "en") : "off"); }} aria-label={subtitleLanguage === "off" ? "Turn subtitles on" : `Turn subtitles off (${subtitleLanguage.toUpperCase()})`} title={subtitleLanguage === "off" ? "Subtitles off" : `Subtitles: ${subtitleLanguage.toUpperCase()}`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M6 10h5m-5 4h3m5-4h5m-5 4h3"/></svg>
                  </button>
                  <button className={`${styles.controlButton} ${settingsOpen ? styles.activeControl : ""}`} type="button" onClick={() => setSettingsOpen((open) => !open)} aria-label="Player settings" aria-expanded={settingsOpen}><PlayerIcon name="settings" /></button>
                  <button className={styles.controlButton} type="button" onClick={() => { window.open(window.location.href, "midsnack-player-popout", "popup,width=1100,height=700"); }} aria-label="Open player in a separate window" title="Pop out player">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="14" rx="2"/><path d="M14 20h7v-7m0 7-8-8M6 9h4"/></svg>
                  </button>
                  <button className={styles.controlButton} type="button" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}><PlayerIcon name={fullscreen ? "exitFullscreen" : "fullscreen"} /></button>
                </div>
              </div>
            </div>
            {settingsOpen ? (
              <div className={styles.settingsMenu} role="dialog" aria-label="Player settings">
                <div className={styles.settingsHeading}><strong>Player settings</strong><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings">×</button></div>
                <label><span>Subtitles</span><select value={subtitleLanguage} onChange={(event) => { setResumeAt(Math.floor(currentTimeRef.current)); setSubtitleLanguage(event.target.value); }}>
                  {SUBTITLE_LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select></label>
                <label className={styles.serverSelect}><span>Stream server</span><select value={server} onChange={(event) => { setResumeAt(Math.floor(currentTimeRef.current)); setServer(event.target.value); }}>
                  <option value="auto">Automatic</option>
                  {VIDFAST_SERVERS.map((item) => <option key={item} value={item}>{item.replace("-", " ")}</option>)}
                </select></label>
                {mediaType === "tv" ? <label className={styles.autoNextSetting}><span>Autoplay next episode</span><input type="checkbox" checked={autoNext} onChange={(event) => { setResumeAt(Math.floor(currentTimeRef.current)); setAutoNext(event.target.checked); }} /></label> : null}
                <p>Changing playback options reconnects at your current position.</p>
              </div>
            ) : null}
          </div>
        </section>

        {mediaType === "movie" ? (
          <section className={styles.titlePanel} aria-label="Now watching">
            <div className={styles.poster}>{title?.poster_path ? <Image src={imageUrl(title.poster_path, "w342")} alt={`${title.title} poster`} fill sizes="(max-width: 680px) 64px, 92px" /> : null}</div>
            <div className={styles.titleCopy}>
              <div className={styles.titleLine}><h1>{title?.title ?? "Loading movie…"}</h1>{releaseYear ? <span>{releaseYear}</span> : null}</div>
              <div className={styles.facts}><span>Film</span>{runtimeLabel ? <span>{runtimeLabel}</span> : null}{title && title.vote_average > 0 ? <span className={styles.rating}>★ {title.vote_average.toFixed(1)}</span> : null}</div>
              {detailsError ? <p className={styles.errorText} role="status">Title information could not load. The VidFast player can still try this ID.</p> : null}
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
