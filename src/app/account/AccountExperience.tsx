"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { Credits } from "@/components/Credits";
import { useNovaSettings } from "@/components/Providers";
import styles from "./AccountExperience.module.css";
import heroStyles from "./AccountDetailsHero.module.css";
import {
  ACCOUNT_GENRES,
  loadGenreCards,
  loadGenreTitle,
  loadTitleDetails,
  type AccountGenreCard,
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
  const [genres, setGenres] = useState<AccountGenreCard[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<AccountGenreCard | null>(null);
  const [featuredTitle, setFeaturedTitle] = useState<AccountTitle | null>(null);
  const [mediaFilter, setMediaFilter] = useState<AccountMediaFilter>("all");
  const [sortMode, setSortMode] = useState<AccountSortMode>("popular");
  const [activeSection, setActiveSection] = useState("home");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [email, setEmail] = useState("");
  const [loadingGenres, setLoadingGenres] = useState(true);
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
    loadGenreCards(controller.signal)
      .then((cards) => {
        setGenres(cards);
        if (!cards.some((genre) => genre.artworkUrl)) {
          setError("TMDB artwork did not load. Check the TMDB API key in Vercel and redeploy.");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("TMDB genres could not be loaded. Check the TMDB API key in Vercel and redeploy.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingGenres(false);
      });
    return () => controller.abort();
  }, []);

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

  const chooseGenre = useCallback(async (genre: AccountGenreCard) => {
    featureRequest.current?.abort();
    setTrailerStarted(false);
    setTrailerVisible(false);
    const controller = new AbortController();
    featureRequest.current = controller;
    setSelectedGenre(genre);
    setFeaturedTitle(null);
    setLoadingTitle(true);
    setError("");
    try {
      const title = genre.preview
        ? await loadTitleDetails(genre.preview, controller.signal)
        : await loadGenreTitle(genre, controller.signal, mediaFilter, sortMode);
      if (!controller.signal.aborted) setFeaturedTitle(title);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not load a title for this genre.");
      }
    } finally {
      if (!controller.signal.aborted) setLoadingTitle(false);
    }
  }, [mediaFilter, sortMode]);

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

  const visibleGenres = (genres.length ? genres : ACCOUNT_GENRES.map((genre) => ({
    ...genre,
    artworkUrl: null,
    previewTitle: null,
    preview: null,
  }))).filter((genre) => genre.label.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  const ambientImage = featuredTitle?.backdropUrl ?? genres.find((genre) => genre.artworkUrl)?.artworkUrl ?? null;
  const ambientStyle: CSSProperties = ambientImage
    ? { backgroundImage: `linear-gradient(rgba(5,6,8,.78), rgba(5,6,8,.88)), url("${ambientImage}")` }
    : {};
  const runtimeLabel = featuredTitle?.runtimeMinutes
    ? featuredTitle.runtimeMinutes >= 60
      ? `${Math.floor(featuredTitle.runtimeMinutes / 60)}H ${featuredTitle.runtimeMinutes % 60}MIN`
      : `${featuredTitle.runtimeMinutes} MIN`
    : null;

  return (
    <main className={styles.accountBackdrop} style={ambientStyle}>
      <div className={`${styles.appFrame} ${selectedGenre ? styles.appFrameSelected : ""}`}>
        <aside className={styles.sidebar} aria-label="Account navigation">
          <div className={styles.sidebarSearch}>
            <button
              type="button"
              className={`${styles.searchToggle} ${activeSection === "search" ? styles.navActive : ""}`}
              aria-label={searchOpen ? "Close genre search" : "Search genres"}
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
                placeholder="Find a genre"
                aria-label="Find a genre"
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
                      <h1 className={featuredTitle.titleLogoUrl ? heroStyles.srOnly : heroStyles.movieTitle}>{featuredTitle.title}</h1>
                      {featuredTitle.titleLogoUrl ? <img className={heroStyles.movieTitleLogo} src={featuredTitle.titleLogoUrl} alt="" /> : null}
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
                  </section>
                  <aside className={heroStyles.heroSide} aria-label="Title summary and watch action">
                    <p className={heroStyles.overview}>{featuredTitle.overview}</p>
                    <div className={heroStyles.heroActions}>
                      <Link href={watchHref(featuredTitle)} className={heroStyles.watchButton} aria-label={`Watch ${featuredTitle.title}`}>
                        {runtimeLabel ? <span className={heroStyles.runtimeLabel}>{runtimeLabel}</span> : null}
                        <span className={heroStyles.watchButtonIcon} aria-hidden="true">▶</span>
                        <span className={heroStyles.watchButtonText}>WATCH</span>
                      </Link>
                    </div>
                  </aside>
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
              {!loadingTitle && error ? <button type="button" onClick={() => void chooseGenre(selectedGenre)}>Try again</button> : null}
            </div>
          ) : (
            <section className={styles.genreScreen} aria-label="Choose a genre">
              <div className={styles.genreStrip}>
                {visibleGenres.map((genre) => (
                  <button type="button" key={genre.id} className={styles.genreCard} style={genre.artworkUrl ? { backgroundImage: `url("${genre.artworkUrl}")` } : undefined} onClick={() => void chooseGenre(genre)} aria-label={`Explore ${genre.label}`}>
                    <span className={styles.genreShade} />
                    <span className={styles.genreName}>{genre.label}</span>
                    {genre.previewTitle ? <span className={styles.previewTitle}>{genre.previewTitle}</span> : null}
                  </button>
                ))}
                {!visibleGenres.length ? <p className={styles.noGenres}>No genres match that search.</p> : null}
                {!loadingGenres && error && !selectedGenre ? <p className={styles.loadError} role="alert">{error}</p> : null}
                {loadingGenres ? <span className={styles.loadingNote}>LOADING</span> : null}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
