"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EpisodeBrowser } from "@/components/EpisodeBrowser";
import { useNovaSettings } from "@/components/Providers";
import { getSavedProgress } from "@/lib/storage";
import { getMovie, getSeries, imageUrl } from "@/lib/tmdb";
import type { MovieDetails, SeriesDetails } from "@/lib/types";
import "../../watch/WatchSurround.css";
import "../../watch/WatchReference.css";
import styles from "./AccountWatchExperience.module.css";

const SESSION_CHECK_ATTEMPTS = 3;
type WatchDetails = MovieDetails | SeriesDetails;

export default function AccountWatchExperience() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { settings } = useNovaSettings();
  const id = searchParams.get("id")?.trim() ?? "";
  const imdbId = searchParams.get("imdbId")?.trim() ?? "";
  const mediaType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const seasonNumber = Math.max(1, Number(searchParams.get("season")) || 1);
  const episodeNumber = Math.max(1, Number(searchParams.get("episode")) || 1);
  const progressId = mediaType === "tv" ? `${id}:s${seasonNumber}e${episodeNumber}` : id;
  const [authorized, setAuthorized] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [title, setTitle] = useState<WatchDetails | null>(null);
  const [detailsError, setDetailsError] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    const controller = new AbortController();

    const checkSession = async (attempt: number) => {
      try {
        const response = await fetch("/api/account", { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          router.replace("/");
          return;
        }
        if (!response.ok) throw new Error(`Session check failed (${response.status}).`);
        if (!active) return;
        setAuthorized(true);
        setSessionCheckFailed(false);
        setCheckingSession(false);
      } catch {
        if (!active || controller.signal.aborted) return;
        if (attempt + 1 < SESSION_CHECK_ATTEMPTS) {
          retryTimer = window.setTimeout(() => void checkSession(attempt + 1), 350 * (attempt + 1));
          return;
        }
        setSessionCheckFailed(true);
        setCheckingSession(false);
      }
    };

    setCheckingSession(true);
    setSessionCheckFailed(false);
    void checkSession(0);
    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [router, sessionCheckAttempt]);

  useEffect(() => {
    if (!authorized || !id) return;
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
  }, [authorized, id, mediaType]);

  useEffect(() => {
    if (!authorized || !id) return;
    setResumeAt(getSavedProgress(progressId));
  }, [authorized, id, progressId]);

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
      sub: settings.subtitleLanguage || "en",
    });
    if (resumeAt > 0) params.set("startAt", String(Math.floor(resumeAt)));
    return `https://vidfast.vc${path}?${params.toString()}`;
  }, [episodeNumber, id, mediaType, resumeAt, seasonNumber, settings.autoplayPlayer, settings.subtitleLanguage]);

  if (checkingSession) {
    return <main className="watch-page watch-page-cinema watch-page-immersive"><p role="status">Checking your account…</p></main>;
  }
  if (!authorized) {
    return (
      <main className={`watch-page watch-page-cinema watch-page-immersive ${styles.pageMessage}`}>
        <h1>Couldn’t verify your account</h1>
        <p>{sessionCheckFailed ? "Check your connection, then try again." : "Returning to sign in…"}</p>
        {sessionCheckFailed ? <button className={styles.retryButton} type="button" onClick={() => setSessionCheckAttempt((attempt) => attempt + 1)}>Try again</button> : null}
      </main>
    );
  }
  if (!id || (mediaType === "tv" && (!searchParams.get("season") || !searchParams.get("episode")))) {
    return (
      <main className={`watch-page watch-page-cinema watch-page-immersive ${styles.pageMessage}`}>
        <h1>Choose a title to play</h1>
        <p>The movie or episode link is missing its title information.</p>
        <Link className="watch-cinema-details" href="/account/">Back to MidSnack</Link>
      </main>
    );
  }

  const releaseYear = title?.release_date?.slice(0, 4) ?? "";
  const runtimeLabel = title && title.runtime > 0
    ? [Math.floor(title.runtime / 60) ? `${Math.floor(title.runtime / 60)}h` : "", title.runtime % 60 ? `${title.runtime % 60}m` : ""].filter(Boolean).join(" ")
    : "";
  const credits = title && "directors" in title ? title.directors : title && "creators" in title ? title.creators : [];
  const creditsLabel = title && "directors" in title ? "Director" : "Creator";

  return (
    <main className="watch-page watch-page-cinema watch-page-immersive watch-page-reference">
      <div className="watch-film-backdrop" aria-hidden="true">
        {title?.backdrop_path || title?.poster_path ? <Image src={imageUrl(title.backdrop_path ?? title.poster_path ?? "", "w780")} alt="" fill sizes="100vw" loading="lazy" /> : null}
      </div>
      <header className="watch-header watch-cinema-header">
        <Link className="back-link watch-cinema-back" href="/account/" aria-label="Back to MidSnack" title="Back to MidSnack">
          <span aria-hidden="true">←</span>
          <span className="watch-back-label">MidSnack</span>
        </Link>
        <Link className="watch-cinema-brand" href="/account/" aria-label="MidSnack home">
          <span className="watch-cinema-brand-mark" aria-hidden="true" />
          <span className="watch-cinema-brand-name">MID<span>SNACK</span></span>
          <span className="watch-cinema-brand-label">Cinema</span>
        </Link>
      </header>

      <section className="player-shell provider-player-shell" aria-label={title ? `Playing ${title.title}` : "Video player"}>
        <iframe
          key={playerUrl}
          className={styles.vidfastFrame}
          src={playerUrl}
          title={title ? `VidFast player for ${title.title}` : "VidFast player"}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer"
          loading="eager"
        />
      </section>

      <section className="watch-cinema-info watch-film-info" aria-label="Now watching">
        <div className="watch-film-poster">
          {title?.poster_path ? <Image src={imageUrl(title.poster_path, "w342")} alt={`${title.title} poster`} fill sizes="(max-width: 680px) 64px, 84px" /> : null}
        </div>
        <div className="watch-cinema-title-group">
          <div className="watch-film-title-line"><h1>{title?.title ?? (mediaType === "tv" ? "Loading episode…" : "Loading movie…")}</h1>{releaseYear ? <span className="watch-film-year">{releaseYear}</span> : null}</div>
          <div className="watch-cinema-facts">
            <span className="watch-cinema-type">{mediaType === "tv" ? "Series" : "Film"}</span>
            {runtimeLabel ? <span>{runtimeLabel}</span> : null}
            {mediaType === "tv" ? <span className="watch-cinema-episode">S{String(seasonNumber).padStart(2, "0")} · E{String(episodeNumber).padStart(2, "0")}</span> : null}
            {title && title.vote_average > 0 ? <span className="watch-cinema-rating">★ {title.vote_average.toFixed(1)}</span> : null}
          </div>
          {title?.overview ? <p className="watch-cinema-overview">{title.overview}</p> : null}
          {detailsError ? <p role="status">Title details are unavailable, but the player can still try the selected TMDB ID.</p> : null}
        </div>
        <div className="watch-film-sidebar">
          {title?.genres.length ? <ul className="watch-film-genres" aria-label="Genres">{title.genres.slice(0, 4).map((genre) => <li key={genre.id}>{genre.name}</li>)}</ul> : null}
          {title && (title.cast.length || credits.length) ? (
            <dl className="watch-film-credits">
              {title.cast.length ? <div><dt>Starring</dt><dd>{title.cast.slice(0, 5).map((person) => person.name).join(", ")}</dd></div> : null}
              {credits.length ? <div><dt>{creditsLabel}</dt><dd>{credits.map((person) => person.name).join(", ")}</dd></div> : null}
            </dl>
          ) : null}
        </div>
      </section>

      {title && "seasons" in title ? (
        <section className="inner-page-content watch-cinema-episodes" aria-label="Episode selection">
          <EpisodeBrowser series={title} initialSeasonNumber={seasonNumber} watchPath="/account/watch/" />
        </section>
      ) : null}
    </main>
  );
}
