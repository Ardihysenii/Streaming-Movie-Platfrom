"use client";

import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import "./WatchSurround.css";
import "./WatchReference.css";
import CustomMoviePlayer from "@/components/CustomMoviePlayer";
import { BackIcon } from "@/components/Icons";
import { EpisodeBrowser } from "@/components/EpisodeBrowser";
import { PageLoader } from "@/components/Loading";
import { getSavedProgress, saveWatchProgress } from "@/lib/storage";
import { getMovie, getSeries, imageUrl } from "@/lib/tmdb";
import type { Movie, MovieDetails, SeriesDetails } from "@/lib/types";

// Decorative title artwork only; never samples or overlays the video/iframe.
function WatchAmbient({ backdropPath }: { backdropPath: string | null }) {
  return (
    <div className="watch-film-backdrop" aria-hidden="true">
      {backdropPath ? (
        <Image src={imageUrl(backdropPath, "w780")} alt="" fill sizes="100vw" loading="lazy" />
      ) : null}
    </div>
  );
}

export default function WatchPage() {
  const searchParams = useSearchParams();
  const queryId = searchParams.get("id")?.trim() ?? "";
  const queryImdbId = searchParams.get("imdbId")?.trim() ?? "";
  const queryType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const querySeason = Number(searchParams.get("season"));
  const queryEpisode = Number(searchParams.get("episode"));
  const playerSeed: MovieDetails | SeriesDetails | null = queryId && (queryType !== "tv" || (querySeason && queryEpisode))
    ? ({
        id: queryImdbId || queryId,
        tmdb_id: /^\d+$/.test(queryId) ? Number(queryId) : undefined,
        media_type: queryType,
        title: queryType === "tv" ? "Starting your episode…" : "Starting your movie…",
        overview: "",
        poster_path: null,
        backdrop_path: null,
        release_date: "",
        vote_average: 0,
        vote_count: 0,
        popularity: 0,
        genre_ids: [],
        runtime: 0,
        genres: [],
        cast: [],
        ...(queryType === "tv"
          ? { creators: [], seasons: [], number_of_seasons: 0, number_of_episodes: 0 }
          : { directors: [] }),
      } as MovieDetails | SeriesDetails)
    : null;
  const [movie, setMovie] = useState<MovieDetails | SeriesDetails | null>(playerSeed);
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const [missingId, setMissingId] = useState(false);
  const [isSeries, setIsSeries] = useState(queryType === "tv");
  const [seasonNumber, setSeasonNumber] = useState<number | undefined>(queryType === "tv" && querySeason > 0 ? querySeason : undefined);
  const [episodeNumber, setEpisodeNumber] = useState<number | undefined>(queryType === "tv" && queryEpisode > 0 ? queryEpisode : undefined);
  const [resumeAt, setResumeAt] = useState(0);
  const [continueItem, setContinueItem] = useState<Movie | null>(null);
  const watchPageRef = useRef<HTMLElement>(null);
  const latestProgressRef = useRef(0);
  const lastSavedProgressRef = useRef(0);
  const detailsRequestKeyRef = useRef("");

  useEffect(() => {
    const controller = new AbortController();
    const id = queryId;
    const type = queryType;
    const season = querySeason;
    const episode = queryEpisode;
    const requestKey = `${id}:${type}:${queryImdbId}`;
    if (detailsRequestKeyRef.current === requestKey) return () => controller.abort();
    detailsRequestKeyRef.current = requestKey;
    setMissingId(false);
    setMovie(playerSeed);
    setDetailsLoaded(false);
    setResumeAt(0);
    setContinueItem(null);
    lastSavedProgressRef.current = 0;
    if (!id || (type === "tv" && (!season || !episode))) {
      setMissingId(true);
      return () => controller.abort();
    }

    const detailsRequest = type === "tv" ? getSeries(id, controller.signal) : getMovie(id, controller.signal);
    setIsSeries(type === "tv");
    setSeasonNumber(type === "tv" ? season : undefined);
    setEpisodeNumber(type === "tv" ? episode : undefined);

    detailsRequest
      .then((details) => {
        const progressId = type === "tv" ? String(queryImdbId || id) + ":s" + season + "e" + episode : id;
        // TMDB detail records use the IMDb ID as `id`, while cards and watch
        // URLs commonly use the numeric TMDB ID. Check both aliases so a
        // movie always resumes the exact position that was saved for it.
        const progressIds: Array<string | number> = type === "tv"
          ? [progressId]
          : [details.id, details.tmdb_id, queryImdbId, progressId].filter(
              (value, index, values): value is string | number => (
                value !== undefined && values.indexOf(value) === index
              ),
            );
        const progress = progressIds.reduce<number>(
          (saved, candidate) => saved || getSavedProgress(candidate),
          0,
        );
        setMovie(details);
        setDetailsLoaded(true);
        const continueItem: Movie = type === "tv"
          ? {
              ...details,
              id: progressId,
              series_id: details.id,
              season_number: season,
              episode_number: episode,
              title: details.title + " · S" + season.toString().padStart(2, "0") + " E" + episode.toString().padStart(2, "0"),
            }
          : details;
        setResumeAt(progress);
        setContinueItem(continueItem);
      })
      .catch(() => undefined);


    return () => controller.abort();
  }, [queryEpisode, queryId, queryImdbId, querySeason, queryType]);

  useEffect(() => {
    if (!continueItem) return;

    const persistProgress = () => {
      const current = latestProgressRef.current;
      if (current <= 0) return;
      const fallbackDuration = "runtime" in continueItem && typeof continueItem.runtime === "number"
        ? continueItem.runtime * 60
        : 45 * 60;
      saveWatchProgress(
        continueItem,
        current,
        fallbackDuration,
      );
    };

    window.addEventListener("pagehide", persistProgress);
    document.addEventListener("visibilitychange", persistProgress);
    return () => {
      persistProgress();
      window.removeEventListener("pagehide", persistProgress);
      document.removeEventListener("visibilitychange", persistProgress);
    };
  }, [continueItem]);

  // Reserve the actual info-panel height before sizing the desktop frame.
  // This observes page layout only, never the video, iframe, or controls.
  useEffect(() => {
    const page = watchPageRef.current;
    const header = page?.querySelector<HTMLElement>(".watch-cinema-header");
    const info = page?.querySelector<HTMLElement>(".watch-film-info");
    if (!page || !header || !info) return;
    const measure = () => {
      const headerStyle = window.getComputedStyle(header);
      const pageStyle = window.getComputedStyle(page);
      page.style.setProperty("--watch-header-height", Math.ceil(header.getBoundingClientRect().height + (parseFloat(headerStyle.marginBottom) || 0)) + "px");
      page.style.setProperty("--watch-info-height", Math.ceil(info.getBoundingClientRect().height) + "px");
      page.style.setProperty("--watch-page-spacing", ((parseFloat(pageStyle.paddingTop) || 0) + 22) + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(info);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [movie, missingId]);

  const handleEpisodeChange = useCallback((nextSeason: number, nextEpisode: number) => {
    const season = Math.max(1, Math.floor(nextSeason));
    const episode = Math.max(1, Math.floor(nextEpisode));
    setSeasonNumber(season);
    setEpisodeNumber(episode);
    setResumeAt(0);
    latestProgressRef.current = 0;
    lastSavedProgressRef.current = 0;
    const episodeTag = `S${season.toString().padStart(2, "0")} E${episode.toString().padStart(2, "0")}`;
    setContinueItem((current) => current ? {
      ...current,
      id: `${queryImdbId || queryId}:s${season}e${episode}`,
      season_number: season,
      episode_number: episode,
      title: `${movie?.title || current.title.split(" · S")[0]} · ${episodeTag}`,
    } : current);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("type", "tv");
    nextUrl.searchParams.set("season", String(season));
    nextUrl.searchParams.set("episode", String(episode));
    window.history.replaceState(window.history.state, "", nextUrl.toString());
  }, [movie?.title, queryId, queryImdbId]);

  const handleProgress = (currentTime: number, duration: number) => {
    if (!continueItem || !Number.isFinite(currentTime) || currentTime <= 0) return;
    latestProgressRef.current = currentTime;
    const reachedEnd = Number.isFinite(duration) && duration > 0 && currentTime >= duration - 1;
    if (!reachedEnd && currentTime - lastSavedProgressRef.current < 3) return;
    lastSavedProgressRef.current = currentTime;
    const fallbackDuration = "runtime" in continueItem && typeof continueItem.runtime === "number"
      ? continueItem.runtime * 60
      : 45 * 60;
    saveWatchProgress(
      continueItem,
      currentTime,
      Number.isFinite(duration) && duration > 0 ? duration : fallbackDuration,
    );
  };

  if (missingId) {
    return (
      <main className="message-page">
        <p className="eyebrow">Nothing queued</p>
        <h1>Select a movie or episode before opening the player.</h1>
        <Link className="primary-button" href="/">Browse NOVA</Link>
      </main>
    );
  }

  if (!movie) return <PageLoader label="Preparing the player" />;

  const nextEpisode = isSeries && "seasons" in movie
    ? (() => {
        const seasons = movie.seasons
          .filter((season) => season.season_number > 0 && season.episode_count > 0)
          .sort((a, b) => a.season_number - b.season_number);
        const currentSeason = seasons.find((season) => season.season_number === seasonNumber);
        if (
          currentSeason
          && typeof seasonNumber === "number"
          && typeof episodeNumber === "number"
          && episodeNumber < currentSeason.episode_count
        ) {
          return { seasonNumber, episodeNumber: episodeNumber + 1 };
        }
        const followingSeason = seasons.find((season) => season.season_number > (seasonNumber ?? 0));
        return followingSeason ? { seasonNumber: followingSeason.season_number, episodeNumber: 1 } : null;
      })()
    : null;
  const nextEpisodeHref = nextEpisode
    ? `/watch/?id=${encodeURIComponent(String(movie.tmdb_id ?? movie.id))}&type=tv&season=${nextEpisode.seasonNumber}&episode=${nextEpisode.episodeNumber}`
    : "";
  const nextEpisodeLabel = nextEpisode
    ? `S${nextEpisode.seasonNumber.toString().padStart(2, "0")} · E${nextEpisode.episodeNumber.toString().padStart(2, "0")}`
    : "";
  const episodeLabel = isSeries && seasonNumber && episodeNumber
    ? `S${seasonNumber.toString().padStart(2, "0")} · E${episodeNumber.toString().padStart(2, "0")}`
    : null;

  const detailsHref = isSeries ? `/series/details/?id=${movie.id}` : `/movie/?id=${movie.id}`;
  const releaseYear = String(movie.release_date ?? "").slice(0, 4);
  const runtimeMinutes = movie.runtime ?? 0;
  const runtimeLabel = runtimeMinutes > 0
    ? [Math.floor(runtimeMinutes / 60) ? `${Math.floor(runtimeMinutes / 60)}h` : "", runtimeMinutes % 60 ? `${runtimeMinutes % 60}m` : ""].filter(Boolean).join(" ")
    : "";

  const credits = "directors" in movie ? movie.directors : movie.creators;
  const creditsLabel = "directors" in movie ? "Director" : "Creator";

  return (
    <main ref={watchPageRef} className="watch-page watch-page-cinema watch-page-immersive watch-page-reference">
      <WatchAmbient key={movie.backdrop_path || "ambient-default"} backdropPath={movie.backdrop_path ?? movie.poster_path ?? null} />
      <header className="watch-header watch-cinema-header">
        <Link className="back-link watch-cinema-back" href={detailsHref} aria-label="Back to details" title="Back to details">
          <BackIcon />
          <span className="watch-back-label">Details</span>
        </Link>
        <div className="watch-cinema-brand"><span className="watch-cinema-brand-mark" aria-hidden="true" /><span className="watch-cinema-brand-name">NIGHTOWL</span><span className="watch-cinema-brand-label">Cinema</span></div>
      </header>

      <section className="player-shell provider-player-shell">
        <CustomMoviePlayer
          key={queryId}
          // The watch URL ID is the authoritative TMDB ID for the provider.
          // Do not fall back to the movie/IMDb identifier when a numeric TMDB ID is present.
          tmdbId={/^\d+$/.test(queryId) ? queryId : movie.tmdb_id ?? movie.id}
          imdbId={movie.id}
          mediaType={isSeries ? "tv" : "movie"}
          seasonNumber={seasonNumber}
          episodeNumber={episodeNumber}
          resumeAt={resumeAt}
          onProgress={handleProgress}
          onEpisodeChange={handleEpisodeChange}
          title={movie.title}
          overview={movie.overview}
          releaseYear={String(movie.release_date ?? "").slice(0, 4)}
          runtimeMinutes={movie.runtime ?? 0}
          rating={movie.vote_average ?? 0}
          backdropUrl={movie.backdrop_path ? "https://image.tmdb.org/t/p/w1280" + movie.backdrop_path : ""}
          posterUrl={movie.poster_path ? "https://image.tmdb.org/t/p/w780" + movie.poster_path : ""}
          logoUrl={movie.logo_url ?? ""}
          logoWidth={movie.logo_width}
          logoHeight={movie.logo_height}
          nextEpisodeHref={nextEpisodeHref}
          nextEpisodeLabel={nextEpisodeLabel}
        />
      </section>

      <section className="watch-cinema-info watch-film-info" aria-label="Now watching">
        <div className="watch-film-poster">
          <Image src={imageUrl(movie.poster_path, "w342")} alt={movie.title + " poster"} fill sizes="(max-width: 680px) 64px, 84px" />
        </div>
        <div className="watch-cinema-title-group">
          <div className="watch-film-title-line">
            <h1>{movie.title}</h1>
            {releaseYear ? <span className="watch-film-year">{releaseYear}</span> : null}
          </div>
          <div className="watch-cinema-facts">
            <span className="watch-cinema-type">{isSeries ? "Series" : "Film"}</span>
            {runtimeLabel ? <span>{runtimeLabel}</span> : null}
            {episodeLabel ? <span className="watch-cinema-episode">{episodeLabel}</span> : null}
            {movie.vote_average > 0 ? <span className="watch-cinema-rating" aria-label={`Rating ${movie.vote_average.toFixed(1)} out of 10`}><span aria-hidden="true">★</span> {movie.vote_average.toFixed(1)}</span> : null}
          </div>
          {movie.overview ? <p className="watch-cinema-overview">{movie.overview}</p> : null}
        </div>
        <div className="watch-film-sidebar">
          {movie.genres.length ? (
            <ul className="watch-film-genres" aria-label="Genres">
              {movie.genres.slice(0, 4).map((genre) => <li key={genre.id}>{genre.name}</li>)}
            </ul>
          ) : null}
          {movie.cast.length || credits.length ? (
            <dl className="watch-film-credits">
              {movie.cast.length ? <div><dt>Starring</dt><dd>{movie.cast.slice(0, 5).map((person) => person.name).join(", ")}</dd></div> : null}
              {credits.length ? <div><dt>{creditsLabel}</dt><dd>{credits.map((person) => person.name).join(", ")}</dd></div> : null}
            </dl>
          ) : null}
          <div className="watch-cinema-actions">
            <Link className="watch-cinema-details" href={detailsHref}>About this title <span aria-hidden="true">↗</span></Link>
            <button
              className="watch-cinema-source-action"
              type="button"
              onClick={() => {
                window.dispatchEvent(new Event("nova:open-custom-source-picker"));
              }}
            >
              Change server
            </button>
          </div>
        </div>
      </section>

      {detailsLoaded && isSeries && "seasons" in movie ? (
        <section className="inner-page-content watch-cinema-episodes" aria-label="Episode selection">
          <EpisodeBrowser series={movie} initialSeasonNumber={seasonNumber} />
        </section>
      ) : null}
    </main>
  );
}

