"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { Credits } from "@/components/Credits";
import { WishlistButton } from "@/components/MovieCard";
import { useNovaSettings } from "@/components/Providers";
import type { Movie } from "@/lib/types";
import styles from "./AccountExperience.module.css";
import heroStyles from "./AccountDetailsHero.module.css";
import {
  ACCOUNT_GENRES,
  loadGenreShelves,
  loadTitleDetails,
  loadTopMovies,
  type AccountGenreCard,
  type AccountGenreShelf,
  type AccountMediaFilter,
  type AccountSortMode,
  type AccountTitle,
} from "./accountCatalog";

function watchHref(title: AccountTitle) {
  const id = encodeURIComponent(String(title.id));
  return title.mediaType === "tv"
    ? `/watch/?id=${id}&type=tv&season=1&episode=1`
    : `/watch/?id=${id}`;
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
  const [genreShelves, setGenreShelves] = useState<AccountGenreShelf[]>([]);
  const [loadingTopMovies, setLoadingTopMovies] = useState(true);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingTitle, setLoadingTitle] = useState(false);
  const [error, setError] = useState("");
  const [trailerStarted, setTrailerStarted] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const featureRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    document.body.dataset.accountHome = "true";
    return () => {
      delete document.body.dataset.accountHome;
      featureRequest.current?.abort();
    };
  }, []);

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

  const handleStillPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const horizontal = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
    const vertical = (event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2);
    event.currentTarget.querySelectorAll<HTMLElement>("[data-gallery-depth]").forEach((tile) => {
      const depth = Number(tile.dataset.galleryDepth) || 1;
      tile.style.setProperty("--parallax-x", `${(-horizontal * 9 * depth).toFixed(2)}px`);
      tile.style.setProperty("--parallax-y", `${(-vertical * 7 * depth).toFixed(2)}px`);
    });
  };

  const handleStillPointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.querySelectorAll<HTMLElement>("[data-gallery-depth]").forEach((tile) => {
      tile.style.setProperty("--parallax-x", "0px");
      tile.style.setProperty("--parallax-y", "0px");
    });
  };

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
                  <section className={heroStyles.movieCopy} aria-label={`${featuredTitle.title} details`}>
                    <div className={heroStyles.titleLockup}>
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
                    <div className={heroStyles.heroButtons}>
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
                    </div>
                  </section>
                </div>
              </div>

              {featuredTitle.gallery.length ? (
                <div
                  className={styles.stillGrid}
                  aria-label={`Gallery of scenes from ${featuredTitle.title}`}
                  onPointerMove={handleStillPointerMove}
                  onPointerLeave={handleStillPointerLeave}
                >
                  <h2 className={styles.galleryTitle}>Gallery</h2>
                  {featuredTitle.gallery.slice(0, 6).map((src, index) => (
                    <figure
                      className={styles.still}
                      data-gallery-depth={0.5 + (index % 4) * 0.18}
                      key={src}
                    >
                      <img src={src} alt={`${featuredTitle.title} scene ${index + 1}`} loading="lazy" />
                    </figure>
                  ))}
                </div>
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
                  <div className={styles.catalogHeading}>
                    <div>
                      <p className={styles.catalogEyebrow}>THE MIDNIGHT EDIT</p>
                      <h1 id="top-ten-title">Top 10 movies</h1>
                      <p>Highest-rated films worth your time</p>
                    </div>
                    <span className={styles.catalogCount}>TMDB TOP RATED</span>
                  </div>
                  <div className={styles.topTenRail}>
                    {topMovies.map((title, index) => (
                      <button type="button" className={styles.topTenCard} key={title.id} onClick={() => void openCatalogTitle(title, cardGenre({ ...ACCOUNT_GENRES[0], artworkUrl: null, previewTitle: title.title, preview: title }))}>
                        <span className={styles.topTenRank}>{String(index + 1).padStart(2, "0")}</span>
                        <span className={styles.posterFrame}>
                          {title.posterUrl ? <img src={title.posterUrl} alt="" loading={index > 3 ? "lazy" : "eager"} /> : <span className={styles.posterFallback}>{title.title}</span>}
                          <span className={styles.posterOverlay}><b>{title.title}</b><span>{title.year} <i>★ {title.rating.toFixed(1)}</i></span></span>
                        </span>
                      </button>
                    ))}
                    {loadingTopMovies ? Array.from({ length: 5 }, (_, index) => <span className={styles.posterSkeleton} key={index} />) : null}
                  </div>
                  </section>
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
