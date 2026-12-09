"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { Credits } from "@/components/Credits";
import { WishlistButton } from "@/components/MovieCard";
import { useNovaSettings } from "@/components/Providers";
import { readContinueWatching } from "@/lib/storage";
import type { ContinueWatchingItem, Movie } from "@/lib/types";
import styles from "./AccountExperience.module.css";
import heroStyles from "./AccountDetailsHero.module.css";
import {
  ACCOUNT_GENRES,
  loadGenreShelves,
  loadNewReleases,
  loadSeriesEpisodes,
  loadTitleDetails,
  loadTopMovies,
  type AccountGenreCard,
  type AccountGenreShelf,
  type AccountEpisode,
  type AccountMediaFilter,
  type AccountSortMode,
  type AccountTitle,
} from "./accountCatalog";

function watchHref(title: AccountTitle, seasonNumber = 1, episodeNumber = 1) {
  const id = encodeURIComponent(String(title.id));
  return title.mediaType === "tv"
    ? `/watch/?id=${id}&type=tv&season=${seasonNumber}&episode=${episodeNumber}`
    : `/watch/?id=${id}`;
}

function continueHref(item: ContinueWatchingItem) {
  const id = encodeURIComponent(String(item.tmdb_id ?? item.id));
  if (item.media_type === "tv") {
    const seriesId = item.series_id ? `&imdbId=${encodeURIComponent(String(item.series_id))}` : "";
    return `/watch/?id=${id}${seriesId}&type=tv&season=${item.season_number ?? 1}&episode=${item.episode_number ?? 1}`;
  }
  return `/watch/?id=${id}&type=movie`;
}

function posterSource(path: string | null) {
  if (!path) return null;
  return path.startsWith("http") ? path : `https://image.tmdb.org/t/p/w500${path}`;
}

export default function AccountExperience() {
  const { setSettingsOpen } = useNovaSettings();
  const [selectedGenre, setSelectedGenre] = useState<AccountGenreCard | null>(null);
  const [featuredTitle, setFeaturedTitle] = useState<AccountTitle | null>(null);
  const [mediaFilter, setMediaFilter] = useState<AccountMediaFilter>("all");
  const [sortMode, setSortMode] = useState<AccountSortMode>("popular");
  const [activeSection, setActiveSection] = useState("home");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [email, setEmail] = useState("");
  const [topMovies, setTopMovies] = useState<AccountTitle[]>([]);
  const [newReleases, setNewReleases] = useState<AccountTitle[]>([]);
  const [continueWatching, setContinueWatching] = useState<ContinueWatchingItem[]>([]);
  const [genreShelves, setGenreShelves] = useState<AccountGenreShelf[]>([]);
  const [loadingTopMovies, setLoadingTopMovies] = useState(true);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingTitle, setLoadingTitle] = useState(false);
  const [error, setError] = useState("");
  const [trailerStarted, setTrailerStarted] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [heroCompact, setHeroCompactState] = useState(false);
  const [episodeSeason, setEpisodeSeason] = useState<number | null>(null);
  const [episodes, setEpisodes] = useState<AccountEpisode[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [episodeError, setEpisodeError] = useState("");
  const featureRequest = useRef<AbortController | null>(null);
  const episodeRequest = useRef<AbortController | null>(null);
  const heroIdleTimer = useRef<number | null>(null);
  const titleLockupRef = useRef<HTMLDivElement | null>(null);
  const heroButtonsRef = useRef<HTMLDivElement | null>(null);
  const episodeSectionRef = useRef<HTMLElement>(null);
  const heroCompactRef = useRef(false);

  const setHeroCompact = useCallback((next: boolean) => {
    if (heroCompactRef.current === next) return;
    const title = titleLockupRef.current;
    if (next && title) {
      const titleRect = titleLockupRef.current?.getBoundingClientRect();
      const buttonsRect = heroButtonsRef.current?.getBoundingClientRect();
      if (titleRect && buttonsRect) {
        title.style.setProperty("--idle-title-y", `${buttonsRect.top - titleRect.bottom - 12}px`);
      }
    } else if (title) {
      title.style.removeProperty("--idle-title-y");
    }
    heroCompactRef.current = next;
    setHeroCompactState(next);
  }, []);

  const clearHeroIdleTimer = useCallback(() => {
    if (heroIdleTimer.current !== null) {
      window.clearTimeout(heroIdleTimer.current);
      heroIdleTimer.current = null;
    }
  }, []);

  const scheduleHeroIdleTimer = useCallback(() => {
    clearHeroIdleTimer();
    if (!featuredTitle || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    heroIdleTimer.current = window.setTimeout(() => setHeroCompact(true), 2000);
  }, [clearHeroIdleTimer, featuredTitle, setHeroCompact]);

  const handleHeroPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    setHeroCompact(false);
    scheduleHeroIdleTimer();
  }, [scheduleHeroIdleTimer, setHeroCompact]);

  const handleHeroFocus = useCallback(() => {
    clearHeroIdleTimer();
    setHeroCompact(false);
  }, [clearHeroIdleTimer, setHeroCompact]);

  useEffect(() => {
    document.body.dataset.accountHome = "true";
    return () => {
      delete document.body.dataset.accountHome;
      featureRequest.current?.abort();
      episodeRequest.current?.abort();
      clearHeroIdleTimer();
    };
  }, [clearHeroIdleTimer]);

  useEffect(() => {
    setEpisodes([]);
    setEpisodeError("");
    setEpisodeSeason(featuredTitle?.seasons?.[0]?.seasonNumber ?? (featuredTitle?.mediaType === "tv" ? 1 : null));
    setHeroCompact(false);
  }, [featuredTitle?.id, setHeroCompact]);

  useEffect(() => {
    if (!featuredTitle || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      clearHeroIdleTimer();
      return;
    }
    heroIdleTimer.current = window.setTimeout(() => setHeroCompact(true), 2000);
    return clearHeroIdleTimer;
  }, [clearHeroIdleTimer, featuredTitle?.id, setHeroCompact]);

  useEffect(() => {
    if (!featuredTitle || featuredTitle.mediaType !== "tv" || episodeSeason === null) {
      setEpisodes([]);
      setLoadingEpisodes(false);
      setEpisodeError("");
      return;
    }
    const controller = new AbortController();
    episodeRequest.current?.abort();
    episodeRequest.current = controller;
    setLoadingEpisodes(true);
    setEpisodeError("");
    loadSeriesEpisodes(featuredTitle.id, episodeSeason, controller.signal)
      .then((nextEpisodes) => {
        if (!controller.signal.aborted) setEpisodes(nextEpisodes);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setEpisodeError(reason instanceof Error ? reason.message : "Could not load episodes.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingEpisodes(false);
      });
    return () => controller.abort();
  }, [episodeSeason, featuredTitle?.id, featuredTitle?.mediaType]);

  useEffect(() => {
    setTrailerStarted(false);
    setTrailerVisible(false);
    if (!featuredTitle?.trailerKey) return;
    const timer = window.setTimeout(() => setTrailerStarted(true), 2600);
    return () => window.clearTimeout(timer);
  }, [featuredTitle?.id, featuredTitle?.trailerKey]);

  useEffect(() => {
    const keepAccountEntry = () => {
      window.history.pushState(
        { ...(window.history.state ?? {}), accountExperience: true },
        "",
        window.location.href,
      );
    };

    keepAccountEntry();
    const keepSignedInRoute = () => {
      if (!window.location.pathname.startsWith("/account")) {
        window.history.replaceState(
          { ...(window.history.state ?? {}), accountExperience: true },
          "",
          "/account/",
        );
      }
      keepAccountEntry();
    };

    window.addEventListener("popstate", keepSignedInRoute);
    return () => window.removeEventListener("popstate", keepSignedInRoute);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadTopMovies(controller.signal)
      .then((titles) => {
        if (!controller.signal.aborted) setTopMovies(titles);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTopMovies(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const refreshContinue = () => {
      const incomplete = readContinueWatching().filter((item) => (
        item.watchedSeconds > 0
        && item.watchedSeconds < Math.max(60, item.estimatedDurationSeconds - 15)
        && !String(item.id).startsWith("ia:")
      ));
      setContinueWatching(incomplete);
    };
    refreshContinue();
    window.addEventListener("nova:continue-updated", refreshContinue);
    window.addEventListener("storage", refreshContinue);
    return () => {
      window.removeEventListener("nova:continue-updated", refreshContinue);
      window.removeEventListener("storage", refreshContinue);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadNewReleases(controller.signal)
      .then((titles) => {
        if (!controller.signal.aborted) setNewReleases(titles);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingCatalog(true);
    setError("");
    loadGenreShelves(mediaFilter, sortMode, controller.signal)
      .then((shelves) => {
        if (!controller.signal.aborted) setGenreShelves(shelves);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Could not load the catalog from TMDB.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCatalog(false);
      });
    return () => controller.abort();
  }, [mediaFilter, sortMode]);

  useEffect(() => {
    fetch("/api/account", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (typeof payload?.user?.email === "string") setEmail(payload.user.email);
      })
      .catch(() => undefined);
  }, []);

  const clearFeature = useCallback(() => {
    featureRequest.current?.abort();
    setTrailerStarted(false);
    setTrailerVisible(false);
    setSelectedGenre(null);
    setFeaturedTitle(null);
    setLoadingTitle(false);
    setError("");
  }, []);

  const openCatalogTitle = useCallback(async (title: AccountTitle, genre: AccountGenreCard) => {
    featureRequest.current?.abort();
    setTrailerStarted(false);
    setTrailerVisible(false);
    const controller = new AbortController();
    featureRequest.current = controller;
    setSelectedGenre({ ...genre, artworkUrl: title.backdropUrl, previewTitle: title.title, preview: title });
    setFeaturedTitle(null);
    setLoadingTitle(true);
    setError("");
    try {
      const details = await loadTitleDetails(title, controller.signal);
      if (!controller.signal.aborted) setFeaturedTitle(details);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not load this title.");
      }
    } finally {
      if (!controller.signal.aborted) setLoadingTitle(false);
    }
  }, []);

  const chooseMedia = (filter: AccountMediaFilter, section: string, nextSort: AccountSortMode = "popular") => {
    setMediaFilter(filter);
    setSortMode(nextSort);
    setActiveSection(section);
    clearFeature();
    setSearchOpen(false);
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleShelves = genreShelves
    .map((shelf) => ({
      ...shelf,
      titles: shelf.titles.filter((title) => !normalizedSearch || title.title.toLowerCase().includes(normalizedSearch)),
    }))
    .filter((shelf) => !normalizedSearch || shelf.genre.label.toLowerCase().includes(normalizedSearch) || shelf.titles.length > 0);

  const genreSpotlights = useMemo(() => {
    const usedMovieIds = new Set<number>();
    return ACCOUNT_GENRES.map((genre) => {
      const shelf = genreShelves.find((candidate) => candidate.genre.id === genre.id);
      let title = shelf?.spotlight ?? null;
      if (!title || usedMovieIds.has(title.id)) {
        title = shelf?.titles.find((candidate) => candidate.mediaType === "movie" && !usedMovieIds.has(candidate.id)) ?? null;
      }
      if (title) usedMovieIds.add(title.id);
      return { genre, title };
    });
  }, [genreShelves]);

  const cardGenre = (genre: AccountGenreCard) => genre;
  const ambientImage = featuredTitle?.backdropUrl ?? null;
  const ambientStyle: CSSProperties = ambientImage
    ? { backgroundImage: `linear-gradient(rgba(5,6,8,.78), rgba(5,6,8,.88)), url("${ambientImage}")` }
    : {};
  const wishlistMovie = useMemo<Movie | null>(() => featuredTitle ? ({
    id: featuredTitle.id,
    tmdb_id: featuredTitle.id,
    media_type: featuredTitle.mediaType,
    title: featuredTitle.title,
    overview: featuredTitle.overview,
    poster_path: featuredTitle.posterPath,
    backdrop_path: featuredTitle.backdropPath,
    release_date: featuredTitle.releaseDate,
    vote_average: featuredTitle.rating,
    genre_ids: [],
  }) : null, [featuredTitle]);

  return (
    <main className={styles.accountBackdrop} style={ambientStyle}>
      <div className={`${styles.appFrame} ${activeSection === "home" && !selectedGenre ? styles.appFrameHome : ""} ${selectedGenre ? styles.appFrameSelected : ""}`}>
        <aside className={styles.sidebar} aria-label="Account navigation">
          <div className={styles.sidebarSearch}>
            <button
              type="button"
              className={`${styles.searchToggle} ${activeSection === "search" ? styles.navActive : ""}`}
              aria-label={searchOpen ? "Close catalog search" : "Search titles"}
              onClick={() => {
                setSearchOpen((open) => !open);
                setActiveSection(searchOpen ? "home" : "search");
                clearFeature();
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.1 4.1" /></svg>
              <span>Search</span>
            </button>
            {searchOpen ? (
              <input
                className={styles.searchInput}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Find titles or genres"
                aria-label="Find titles or genres"
                autoFocus
              />
            ) : null}
          </div>
          <nav className={styles.sideNav} aria-label="Browse">
            <button type="button" className={activeSection === "home" ? styles.navActive : ""} onClick={() => { chooseMedia("all", "home"); setSearchQuery(""); }}>HOME</button>
            <button type="button" className={activeSection === "tv" ? styles.navActive : ""} onClick={() => chooseMedia("tv", "tv")}>TV SHOWS</button>
            <button type="button" className={activeSection === "movies" ? styles.navActive : ""} onClick={() => chooseMedia("movie", "movies")}>MOVIES</button>
            <button type="button" className={activeSection === "latest" ? styles.navActive : ""} onClick={() => chooseMedia("all", "latest", "latest")}>LATEST</button>
            <Link href="/wishlist/" className={styles.sideLink}>MY LIST</Link>
          </nav>
        </aside>

        <div className={styles.appMain}>
          <header className={styles.topbar}>
            {selectedGenre ? (
              <Link href="/account/" className={styles.brand} aria-label="Go to account homepage" onClick={clearFeature}>
                <img src="/account/midsnack-logo.png" alt="MidSnack" />
              </Link>
            ) : (
              <div className={styles.brand} aria-label="MidSnack">
                <img src="/account/midsnack-logo.png" alt="MidSnack" />
              </div>
            )}
            <button type="button" className={styles.profileButton} onClick={() => setSettingsOpen(true)} aria-label="Open account settings">
              <span className={styles.avatar}>{email ? email.slice(0, 1).toUpperCase() : "N"}</span>
              <span className={styles.profileName}>{email || "My Account"}</span>
            </button>
          </header>

          {selectedGenre && featuredTitle ? (
            <div className={styles.titlePage}>
              <div
                className={heroStyles.hero}
                style={featuredTitle.backdropUrl ? { backgroundImage: `linear-gradient(90deg,rgba(8,8,9,.76) 0%,rgba(8,8,9,.42) 42%,rgba(8,8,9,.03) 100%),linear-gradient(0deg,rgba(8,8,9,.66) 0%,transparent 58%),url("${featuredTitle.backdropUrl}")` } : undefined}
                onPointerMove={handleHeroPointerMove}
                onFocusCapture={handleHeroFocus}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) scheduleHeroIdleTimer();
                }}
              >
                {featuredTitle.trailerKey && trailerStarted ? (
                  <iframe
                    className={`${heroStyles.trailerFrame} ${trailerVisible ? heroStyles.trailerVisible : ""}`}
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(featuredTitle.trailerKey)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(featuredTitle.trailerKey)}&playsinline=1&rel=0&modestbranding=1&showinfo=0&iv_load_policy=3&cc_load_policy=0&disablekb=1&enablejsapi=1`}
                    title={`${featuredTitle.title} trailer`}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    onLoad={() => setTrailerVisible(true)}
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                ) : null}
                <div className={heroStyles.heroContent}>
                  <section className={`${heroStyles.movieCopy} ${heroCompact ? heroStyles.compactCopy : ""}`} aria-label={`${featuredTitle.title} details`}>
                    <div className={heroStyles.heroMain}>
                    <div className={heroStyles.titleLockup} ref={titleLockupRef}>
                      {featuredTitle.studios[0] ? (
                        <div className={heroStyles.featuredStudio} aria-label={`Studio: ${featuredTitle.studios[0].name}`}>
                          {featuredTitle.studios[0].logoUrl ? (
                            <img src={featuredTitle.studios[0].logoUrl} alt={featuredTitle.studios[0].name} />
                          ) : (
                            <span>{featuredTitle.studios[0].name}</span>
                          )}
                        </div>
                      ) : null}
                      {featuredTitle.titleLogoUrl ? <img className={heroStyles.movieTitleLogo} src={featuredTitle.titleLogoUrl} alt={featuredTitle.title} /> : null}
                      {featuredTitle.tagline ? <p className={heroStyles.titleTagline}>{featuredTitle.tagline}</p> : null}
                    </div>
                    <div className={heroStyles.titleRule} aria-hidden="true" />
                    <div className={heroStyles.titleCredits}>
                      {featuredTitle.studios.length ? (
                        <div className={heroStyles.studioRow} aria-label="Production studios">
                          <b className={heroStyles.creditLabel}>STUDIO</b>
                          {featuredTitle.studios.map((studio) => (
                            <span className={heroStyles.studio} key={studio.name}>
                              {studio.logoUrl ? <img src={studio.logoUrl} alt="" loading="lazy" /> : null}
                              <span>{studio.name}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {featuredTitle.cast.length ? (
                        <p className={heroStyles.creditLine}><b>STARS</b><span>{featuredTitle.cast.slice(0, 3).map((person) => person.name).join(", ")}</span></p>
                      ) : null}
                      {featuredTitle.director ? (
                        <p className={heroStyles.creditLine}><b>{featuredTitle.mediaType === "tv" ? "CREATOR" : "DIRECTOR"}</b><span>{featuredTitle.director}</span></p>
                      ) : null}
                      {featuredTitle.year ? (
                        <p className={heroStyles.creditLine}><b>{featuredTitle.mediaType === "tv" ? "RELEASED" : "YEAR"}</b><span>{featuredTitle.year}</span></p>
                      ) : null}
                    </div>
                    </div>
                    <div className={heroStyles.heroActionArea}>
                    <div className={heroStyles.heroButtons} ref={heroButtonsRef}>
                      <Link href={watchHref(featuredTitle)} className={heroStyles.playButton} aria-label={`Play ${featuredTitle.title}`}>
                        <span aria-hidden="true">▶</span>
                        Play
                      </Link>
                      {wishlistMovie ? (
                        <WishlistButton
                          movie={wishlistMovie}
                          className={heroStyles.myListButton}
                          icon="plus"
                          label="My List"
                        />
                      ) : null}
                      {featuredTitle.mediaType === "tv" ? (
                        <button
                          type="button"
                          className={heroStyles.episodesButton}
                          aria-controls="account-series-episodes"
                          onClick={() => {
                            clearHeroIdleTimer();
                            setHeroCompact(false);
                            episodeSectionRef.current?.scrollIntoView({
                              behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                              block: "start",
                            });
                          }}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14M5 12h14M5 19h14M2 5h.01M2 12h.01M2 19h.01" /></svg>
                          <span>Episodes</span>
                        </button>
                      ) : null}
                    </div>
                    </div>
                  </section>
                </div>
              </div>

              {featuredTitle.mediaType === "tv" ? (
                <section
                  id="account-series-episodes"
                  ref={episodeSectionRef}
                  className={styles.episodesSection}
                  aria-labelledby="account-series-episodes-title"
                >
                  <header className={styles.episodesHeader}>
                    <div>
                      <span className={styles.episodesEyebrow}>Continue watching</span>
                      <h2 id="account-series-episodes-title">Episodes</h2>
                    </div>
                    {featuredTitle.seasons?.length ? (
                      <label className={styles.episodesSeason}>
                        <span>Season</span>
                        <select
                          aria-label="Choose season"
                          value={episodeSeason ?? featuredTitle.seasons[0].seasonNumber}
                          onChange={(event) => setEpisodeSeason(Number(event.target.value))}
                        >
                          {featuredTitle.seasons.map((season) => (
                            <option value={season.seasonNumber} key={season.id}>{season.name}</option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </header>
                  <div className={styles.episodesList} aria-live="polite">
                    {loadingEpisodes ? <p className={styles.episodesMessage}>Loading episodes…</p> : null}
                    {!loadingEpisodes && episodeError ? <p className={styles.episodesMessage}>{episodeError}</p> : null}
                    {!loadingEpisodes && !episodeError && episodes.length === 0 ? <p className={styles.episodesMessage}>No episodes are available for this season.</p> : null}
                    {!loadingEpisodes && !episodeError ? episodes.map((episode) => (
                      <Link
                        className={styles.episodeCard}
                        href={watchHref(featuredTitle, episodeSeason ?? 1, episode.episodeNumber)}
                        key={episode.id}
                        aria-label={`Play season ${episodeSeason ?? 1}, episode ${episode.episodeNumber}: ${episode.name}`}
                      >
                        {episode.stillUrl ? (
                          <img className={styles.episodeStill} src={episode.stillUrl} alt="" loading="lazy" />
                        ) : (
                          <span className={styles.episodeStillFallback}>E{String(episode.episodeNumber).padStart(2, "0")}</span>
                        )}
                        <span className={styles.episodeDetails}>
                          <span className={styles.episodeMeta}>S{String(episodeSeason ?? 1).padStart(2, "0")} · E{String(episode.episodeNumber).padStart(2, "0")}{episode.airDate ? ` · ${episode.airDate}` : ""}</span>
                          <strong>{episode.name}</strong>
                          {episode.overview ? <span className={styles.episodeOverview}>{episode.overview}</span> : null}
                        </span>
                        <span className={styles.episodePlay} aria-hidden="true">▶</span>
                      </Link>
                    )) : null}
                  </div>
                </section>
              ) : null}

              {featuredTitle.cast.length ? (
                <div className={`inner-page-content ${styles.accountCredits}`}>
                  <Credits
                    cast={featuredTitle.cast.map((person) => ({
                      id: person.id,
                      name: person.name,
                      profile_path: null,
                      profile_url: person.imageUrl,
                      character: person.character,
                    }))}
                    directors={[]}
                    variant="shahflix"
                  />
                </div>
              ) : null}
            </div>
          ) : selectedGenre ? (
            <div className={styles.loadingPanel} aria-live="polite">
              <div className={styles.loadingMark} />
              <p>{loadingTitle ? "Finding your title…" : error || "Loading your title…"}</p>
              {!loadingTitle && error && selectedGenre.preview ? (
                <button type="button" onClick={() => void openCatalogTitle(selectedGenre.preview!, selectedGenre)}>Try again</button>
              ) : null}
            </div>
          ) : (
            <section className={styles.catalogHome} aria-label="Browse movies and series">
              {activeSection === "home" ? (
                <>
                  <section className={styles.genreShowcase} aria-label="Genre categories">
                    <div className={styles.genrePanelGrid}>
                      {genreSpotlights.map(({ genre, title: matchingTitle }, index) => {
                        const cover = matchingTitle?.backdropUrl ?? null;
                        const card = matchingTitle ? {
                          ...genre,
                          artworkUrl: matchingTitle.backdropUrl ?? matchingTitle.posterUrl,
                          previewTitle: matchingTitle.title,
                          preview: matchingTitle,
                        } : null;
                        return (
                          <button
                            type="button"
                            className={styles.genrePanel}
                            key={genre.id}
                            disabled={!matchingTitle}
                            onClick={() => card && matchingTitle && void openCatalogTitle(matchingTitle, card)}
                            aria-label={matchingTitle ? `Open ${matchingTitle.title} from ${genre.label}` : `Loading ${genre.label} pick`}
                          >
                            {cover ? (
                              <img
                                className={styles.genrePanelImage}
                                src={cover}
                                alt=""
                                loading="eager"
                                decoding="async"
                                fetchPriority={index < 2 ? "high" : "auto"}
                              />
                            ) : null}
                            <span className={styles.genrePanelIndex}>{String(index + 1).padStart(2, "0")}</span>
                            <span className={styles.genrePanelLabel}>{genre.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  <section className={styles.topTenSection} aria-labelledby="top-ten-title">
                    <header className={styles.accountTopTenHeading}>
                      <span className={styles.accountTopTenAccent} aria-hidden="true" />
                      <div>
                        <div className={styles.accountTopTenTitleRow}>
                          <h2 id="top-ten-title">Top 10 on</h2>
                          <img src="/account/midsnack-logo.png" alt="MidSnack" />
                        </div>
                        <p>The most watched titles right now</p>
                      </div>
                    </header>
                    <div className={styles.accountTopTenRail}>
                      {topMovies.map((title, index) => (
                        <article className={`${styles.accountTopTenCard} ${index === 0 ? styles.accountTopTenFeatured : ""}`} key={`${title.mediaType}:${title.id}`}>
                          <button
                            type="button"
                            className={styles.accountTopTenArtwork}
                            onClick={() => void openCatalogTitle(title, cardGenre({ ...ACCOUNT_GENRES[0], artworkUrl: null, previewTitle: title.title, preview: title }))}
                            aria-label={`Top ${index + 1}: ${title.title}`}
                          >
                            <span className={styles.accountTopTenBadge}><small>TOP</small><b>{String(index + 1).padStart(2, "0")}</b></span>
                            {index === 0 && title.backdropUrl ? (
                              <img src={title.backdropUrl} alt="" loading="eager" />
                            ) : title.posterUrl ? (
                              <img src={title.posterUrl} alt="" loading={index < 4 ? "eager" : "lazy"} />
                            ) : (
                              <span className={styles.posterFallback}>{title.title}</span>
                            )}
                            {index === 0 ? (
                              <span className={styles.accountTopTenFeatureCopy}>
                                <b>{title.title}</b>
                                <span>{title.overview}</span>
                              </span>
                            ) : null}
                            <span className={styles.accountTopTenShade} aria-hidden="true" />
                          </button>
                          <div className={styles.accountTopTenMeta}>
                            <b>{title.title}</b>
                            <span>{title.year || "—"}<i>★ {title.rating.toFixed(1)}</i></span>
                          </div>
                        </article>
                      ))}
                      {loadingTopMovies ? Array.from({ length: 5 }, (_, index) => <span className={styles.posterSkeleton} key={index} />) : null}
                    </div>
                  </section>
                  {continueWatching.length ? (
                    <section className={styles.afterTopTenShelf} aria-labelledby="account-continue-title">
                      <div className={styles.accountShelfHeading}>
                        <div>
                          <span>Pick up where you left off</span>
                          <h2 id="account-continue-title">Continue Watching</h2>
                        </div>
                        <span className={styles.shelfNote}>{continueWatching.length} IN PROGRESS</span>
                      </div>
                      <div className={styles.continueRail}>
                        {continueWatching.map((item) => {
                          const poster = posterSource(item.poster_path);
                          const progress = Math.min(100, Math.max(2, item.watchedSeconds / Math.max(1, item.estimatedDurationSeconds) * 100));
                          const title = item.media_type === "tv" ? item.title.replace(/\s·\sS\d{2}\sE\d{2}$/, "") : item.title;
                          return (
                            <Link className={styles.continueCard} href={continueHref(item)} key={`${item.media_type ?? "movie"}:${String(item.id)}`} aria-label={`Continue ${title}`}>
                              <span className={styles.continueArtwork}>
                                {poster ? <img src={poster} alt="" loading="lazy" /> : <span className={styles.posterFallback}>{title}</span>}
                                <span className={styles.continueShade} aria-hidden="true" />
                                <span className={styles.continueResume}>RESUME <b>▶</b></span>
                                <span className={styles.continueProgress} aria-label={`${Math.round(progress)} percent watched`}><i style={{ width: `${progress}%` }} /></span>
                              </span>
                              <span className={styles.continueCaption}>
                                <b>{title}</b>
                                <span>{item.media_type === "tv" ? `S${String(item.season_number ?? 1).padStart(2, "0")} · E${String(item.episode_number ?? 1).padStart(2, "0")}` : "Continue your film"}</span>
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </section>
                  ) : (
                    <section className={styles.afterTopTenShelf} aria-labelledby="account-new-title">
                      <div className={styles.accountShelfHeading}>
                        <div>
                          <span>Fresh picks for your next night in</span>
                          <h2 id="account-new-title">New Releases</h2>
                        </div>
                        <span className={styles.shelfNote}>NOW PLAYING</span>
                      </div>
                      <div className={styles.posterRail}>
                        {newReleases.map((title) => (
                          <button type="button" className={styles.posterCard} key={`${title.mediaType}:${title.id}`} onClick={() => void openCatalogTitle(title, cardGenre({ ...ACCOUNT_GENRES[0], artworkUrl: null, previewTitle: title.title, preview: title }))}>
                            <span className={styles.posterFrame}>
                              {title.posterUrl ? <img src={title.posterUrl} alt="" loading="lazy" /> : <span className={styles.posterFallback}>{title.title}</span>}
                              <span className={styles.posterOverlay}><b>{title.title}</b><span>{title.year} <i>★ {title.rating.toFixed(1)}</i></span></span>
                            </span>
                            <span className={styles.posterCaption}><b>{title.title}</b><span>{title.mediaType === "tv" ? "SERIES" : "FILM"} · {title.year}</span></span>
                          </button>
                        ))}
                        {!newReleases.length ? Array.from({ length: 5 }, (_, index) => <span className={styles.posterSkeleton} key={index} />) : null}
                      </div>
                    </section>
                  )}
                </>
              ) : (
                <div className={styles.catalogPageHeading}>
                  <p className={styles.catalogEyebrow}>{activeSection === "latest" ? "FRESHLY ADDED" : "CURATED FOR YOUR NEXT NIGHT IN"}</p>
                  <h1>{activeSection === "tv" || (activeSection === "search" && mediaFilter === "tv") ? "Series to stay up for" : activeSection === "movies" || (activeSection === "search" && mediaFilter === "movie") ? "Films worth the evening" : activeSection === "search" ? "Find your next favorite" : "Latest releases"}</h1>
                  <p>{activeSection === "tv" || (activeSection === "search" && mediaFilter === "tv") ? "Eight acclaimed series in every genre." : activeSection === "movies" || (activeSection === "search" && mediaFilter === "movie") ? "Eight standout films in every genre." : activeSection === "search" ? "Search across the account catalog." : "Newly released movies and series, chosen by genre."}</p>
                </div>
              )}
              {error && !loadingCatalog ? <p className={styles.catalogError} role="alert">{error}</p> : null}
              {visibleShelves.map((shelf) => (
                <section className={styles.genreShelf} key={shelf.genre.id} aria-labelledby={`genre-${shelf.genre.id}`}>
                  <div className={styles.shelfHeading}>
                    <div>
                      <span>{shelf.genre.eyebrow}</span>
                      <h2 id={`genre-${shelf.genre.id}`}>{shelf.genre.label}</h2>
                    </div>
                    <span className={styles.shelfNote}>{shelf.titles.length ? `${shelf.titles.length} SELECTED` : "CURATING"}</span>
                  </div>
                  <div className={styles.posterRail}>
                    {shelf.titles.map((title) => (
                      <button type="button" className={styles.posterCard} key={title.mediaType + title.id} onClick={() => void openCatalogTitle(title, cardGenre({ ...shelf.genre, artworkUrl: null, previewTitle: title.title, preview: title }))}>
                        <span className={styles.posterFrame}>
                          {title.posterUrl ? <img src={title.posterUrl} alt="" loading="lazy" /> : <span className={styles.posterFallback}>{title.title}</span>}
                          <span className={styles.posterOverlay}><b>{title.title}</b><span>{title.year} <i>★ {title.rating.toFixed(1)}</i></span></span>
                        </span>
                        <span className={styles.posterCaption}><b>{title.title}</b><span>{title.mediaType === "tv" ? "SERIES" : "FILM"} · {title.year}</span></span>
                      </button>
                    ))}
                    {loadingCatalog && shelf.titles.length === 0 ? Array.from({ length: 4 }, (_, index) => <span className={styles.posterSkeleton} key={index} />) : null}
                    {!shelf.titles.length && !loadingCatalog ? <p className={styles.shelfEmpty}>More picks are on the way.</p> : null}
                  </div>
                </section>
              ))}
              {!visibleShelves.length && !loadingCatalog ? <p className={styles.catalogError}>No titles match that search.</p> : null}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
