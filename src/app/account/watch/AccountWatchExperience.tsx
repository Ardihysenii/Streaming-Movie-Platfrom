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

const BINGEAPI_ORIGIN = "https://bingeapi.st";
const VIDFAST_ORIGIN = "https://vidfast.vc";
const VIDFAST_PROXY_ORIGIN = process.env.NEXT_PUBLIC_VIDFAST_PROXY_ORIGIN?.replace(/\/+$/, "");
const configuredPlayerProvider = process.env.NEXT_PUBLIC_ACCOUNT_PLAYER_PROVIDER?.trim().toLowerCase();
type AccountPlayerProvider = "bingeapi" | "vidfast";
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

export default function AccountWatchExperience() {
  const searchParams = useSearchParams();
  const { settings } = useNovaSettings();
  const id = searchParams.get("id")?.trim() ?? "";
  const mediaType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const seasonNumber = Math.max(1, Number(searchParams.get("season")) || 1);
  const episodeNumber = Math.max(1, Number(searchParams.get("episode")) || 1);
  const progressId = mediaType === "tv" ? `${id}:s${seasonNumber}e${episodeNumber}` : id;
  const playerProvider: AccountPlayerProvider = configuredPlayerProvider === "vidfast" ? "vidfast" : "bingeapi";
  const useProxy = playerProvider === "vidfast" && searchParams.get("proxy") === "1" && Boolean(VIDFAST_PROXY_ORIGIN);
  const playerOrigin = playerProvider === "vidfast"
    ? useProxy ? VIDFAST_PROXY_ORIGIN! : VIDFAST_ORIGIN
    : BINGEAPI_ORIGIN;

  const frameRef = useRef<HTMLIFrameElement>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const resumeSeekSentRef = useRef(false);
  const [title, setTitle] = useState<WatchDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);
  const [selectedSeason, setSelectedSeason] = useState(seasonNumber);
  const [episodes, setEpisodes] = useState<AccountEpisode[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState("");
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
    if (playerProvider === "bingeapi") {
      const path = mediaType === "tv"
        ? `/embed/tv/${cleanId}/${seasonNumber}/${episodeNumber}`
        : `/embed/movie/${cleanId}`;
      const params = new URLSearchParams({
        autoplay: settings.autoplayPlayer ? "1" : "0",
        color: "E50914",
        resume: "0",
      });
      return `${BINGEAPI_ORIGIN}${path}?${params.toString()}`;
    }

    const path = mediaType === "tv" ? `/tv/${cleanId}/${seasonNumber}/${episodeNumber}` : `/movie/${cleanId}`;
    const params = new URLSearchParams({
      autoPlay: settings.autoplayPlayer ? "true" : "false",
      theme: "E50914",
    });
    if (resumeAt > 0) params.set("startAt", String(Math.floor(resumeAt)));
    return `${playerOrigin}${path}?${params.toString()}`;
  }, [episodeNumber, id, mediaType, playerOrigin, playerProvider, resumeAt, seasonNumber, settings.autoplayPlayer]);

  useEffect(() => {
    resumeSeekSentRef.current = false;
    const handleMessage = (event: MessageEvent<PlayerMessage | string>) => {
      if (event.origin !== playerOrigin || event.source !== frameRef.current?.contentWindow) return;
      let message: PlayerMessage | null = null;
      if (typeof event.data === "string") {
        try { message = JSON.parse(event.data) as PlayerMessage; } catch { return; }
      } else if (event.data && typeof event.data === "object") {
        message = event.data;
      }
      if (!message) return;

      if (playerProvider === "bingeapi" && message.source === "bingeapi_player") {
        const eventInfo = Number(message.info);
        if (message.event === "time" && Number.isFinite(eventInfo) && eventInfo >= 0) currentTimeRef.current = eventInfo;
        if (message.event === "duration" && Number.isFinite(eventInfo) && eventInfo > 0) durationRef.current = eventInfo;
        if (resumeAt > 0 && !resumeSeekSentRef.current) {
          frameRef.current?.contentWindow?.postMessage({ source: "bingeapi_player_command", command: "seek", value: Math.floor(resumeAt) }, playerOrigin);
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
  }, [playerOrigin, playerProvider, resumeAt]);

  const playerName = playerProvider === "bingeapi" ? "BingeAPI" : "VidFast";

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

  const releaseYear = title?.release_date?.slice(0, 4) ?? "";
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
          className={styles.playerShell}
          aria-label={title ? `Playing ${title.title}` : "Video player"}
        >
          <iframe
            ref={frameRef}
            key={playerUrl}
            className={styles.vidfastFrame}
            src={playerUrl}
            title={title ? `${playerName} player for ${title.title}` : `${playerName} player`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
          />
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
