"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import styles from "./AccountExperience.module.css";
import {
  ACCOUNT_GENRES,
  loadGenreCards,
  loadGenreTitle,
  type AccountGenre,
  type AccountGenreCard,
  type AccountTitle,
} from "./accountCatalog";

function watchHref(title: AccountTitle) {
  const id = encodeURIComponent(String(title.id));
  return title.mediaType === "tv"
    ? `/watch/?id=${id}&type=tv&season=1&episode=1`
    : `/watch/?id=${id}`;
}

function detailsHref(title: AccountTitle) {
  const id = encodeURIComponent(String(title.id));
  return title.mediaType === "tv" ? `/series/details/?id=${id}` : `/movie/?id=${id}`;
}

function titleForGenre(genre: AccountGenre, cards: AccountGenreCard[]) {
  return cards.find((card) => card.id === genre.id);
}

export default function AccountExperience() {
  const [genres, setGenres] = useState<AccountGenreCard[]>([]);
  const [hoveredGenre, setHoveredGenre] = useState<string | null>(null);
  const [selectedGenre, setSelectedGenre] = useState<AccountGenre | null>(null);
  const [featuredTitle, setFeaturedTitle] = useState<AccountTitle | null>(null);
  const [loadingGenres, setLoadingGenres] = useState(true);
  const [loadingTitle, setLoadingTitle] = useState(false);
  const [error, setError] = useState("");
  const featureRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    document.body.dataset.accountHome = "true";
    return () => {
      delete document.body.dataset.accountHome;
      featureRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadGenreCards(controller.signal)
      .then(setGenres)
      .catch(() => {
        if (!controller.signal.aborted) setError("Genres could not be loaded right now.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingGenres(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedGenre) return;
    window.requestAnimationFrame(() => {
      document.getElementById("account-feature")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [selectedGenre]);

  const chooseGenre = useCallback(async (genre: AccountGenre) => {
    featureRequest.current?.abort();
    const controller = new AbortController();
    featureRequest.current = controller;
    setSelectedGenre(genre);
    setFeaturedTitle(null);
    setLoadingTitle(true);
    setError("");
    try {
      const title = await loadGenreTitle(genre, controller.signal);
      if (!controller.signal.aborted) setFeaturedTitle(title);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not load a title for this genre.");
      }
    } finally {
      if (!controller.signal.aborted) setLoadingTitle(false);
    }
  }, []);

  const returnToGenres = () => {
    featureRequest.current?.abort();
    setSelectedGenre(null);
    setFeaturedTitle(null);
    setLoadingTitle(false);
    setError("");
    window.requestAnimationFrame(() => {
      document.getElementById("account-genres")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  return (
    <main className={`home-page ${styles.accountHome}`}>
      <section id="account-genres" className={styles.genreSection} aria-label="Browse by genre">
        <div className={styles.genreHeading}>
          <p className={styles.kicker}>NIGHTOWL • YOUR ACCOUNT</p>
          <h1>Choose your world.</h1>
          <p>Explore a genre. Find the story that pulls you in.</p>
        </div>

        <div
          className={styles.genreStrip}
          onMouseLeave={() => setHoveredGenre(null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHoveredGenre(null);
          }}
        >
          {(genres.length ? genres : ACCOUNT_GENRES.map((genre) => ({ ...genre, artworkUrl: null }))).map((genre) => {
            const expanded = hoveredGenre === genre.id;
            const selected = selectedGenre?.id === genre.id;
            const background: CSSProperties = genre.artworkUrl
              ? { backgroundImage: `linear-gradient(180deg, rgba(7, 8, 10, .08), rgba(7, 8, 10, .88)), url("${genre.artworkUrl}")` }
              : {};
            return (
              <button
                type="button"
                key={genre.id}
                className={`${styles.genreCard} ${expanded ? styles.genreCardExpanded : ""} ${selected ? styles.genreCardSelected : ""}`}
                style={background}
                aria-pressed={selected}
                aria-label={`Explore ${genre.label}`}
                onMouseEnter={() => setHoveredGenre(genre.id)}
                onFocus={() => setHoveredGenre(genre.id)}
                onClick={() => void chooseGenre(genre)}
              >
                <span className={styles.genreCardShade} />
                <span className={styles.genreCardCopy}>
                  <span className={styles.genreCardEyebrow}>{genre.eyebrow}</span>
                  <span className={styles.genreCardTitle}>{genre.label}</span>
                  <span className={styles.genreCardHint}>
                    {selected ? "Now exploring" : expanded ? "Open this world" : titleForGenre(genre, genres)?.label ?? "Explore"}
                  </span>
                </span>
                <span className={styles.genreCardArrow} aria-hidden="true">↗</span>
              </button>
            );
          })}
        </div>

        {loadingGenres ? <p className={styles.loadingNote}>Finding your genres…</p> : null}
      </section>

      {selectedGenre ? (
        <section id="account-feature" className={styles.featureSection} aria-live="polite">
          <button type="button" className={styles.backButton} onClick={returnToGenres}>
            <span aria-hidden="true">←</span> All genres
          </button>

          {loadingTitle ? (
            <div className={`${styles.featureVisual} ${styles.featureLoading}`}>
              <span className={styles.loadingPulse} />
              <p>Finding a story in {selectedGenre.label}…</p>
            </div>
          ) : null}

          {!loadingTitle && error ? (
            <div className={styles.featureEmpty}>
              <p className={styles.kicker}>{selectedGenre.label}</p>
              <h2>That story couldn’t load.</h2>
              <p>{error}</p>
              <button type="button" className={styles.secondaryAction} onClick={() => void chooseGenre(selectedGenre)}>Try again</button>
            </div>
          ) : null}

          {!loadingTitle && featuredTitle ? (
            <>
              <div
                className={styles.featureVisual}
                style={featuredTitle.backdropUrl ? { backgroundImage: `linear-gradient(90deg, rgba(4,5,7,.92) 0%, rgba(4,5,7,.62) 42%, rgba(4,5,7,.12) 100%), linear-gradient(0deg, rgba(4,5,7,.86), transparent 46%), url("${featuredTitle.backdropUrl}")` } : undefined}
              >
                <div className={styles.featureCopy}>
                  <p className={styles.kicker}>{selectedGenre.eyebrow} <span>·</span> {selectedGenre.label}</p>
                  <h2>{featuredTitle.title}</h2>
                  <div className={styles.featureMeta}>
                    {featuredTitle.year ? <span>{featuredTitle.year}</span> : null}
                    <span>{featuredTitle.mediaType === "tv" ? "Series" : "Movie"}</span>
                    {featuredTitle.rating > 0 ? <span className={styles.rating}>★ {featuredTitle.rating.toFixed(1)}</span> : null}
                    {featuredTitle.genres.slice(0, 3).map((name) => <span key={name}>{name}</span>)}
                  </div>
                  <p className={styles.overview}>{featuredTitle.overview}</p>
                  <div className={styles.featureActions}>
                    <Link className={styles.primaryAction} href={watchHref(featuredTitle)}>▶ <span>Watch now</span></Link>
                    <Link className={styles.secondaryAction} href={detailsHref(featuredTitle)}>Explore title</Link>
                  </div>
                </div>
                <span className={styles.featureScrim} />
              </div>

              {featuredTitle.gallery.length ? (
                <div className={styles.stillGrid} aria-label={`Scenes from ${featuredTitle.title}`}>
                  {featuredTitle.gallery.slice(0, 8).map((src, index) => (
                    <figure className={styles.still} key={src}>
                      {/* TMDB scene still */}
                      <img src={src} alt={`${featuredTitle.title} scene ${index + 1}`} loading="lazy" />
                    </figure>
                  ))}
                </div>
              ) : null}

              {featuredTitle.cast.length ? (
                <section className={styles.castSection} aria-labelledby="account-cast-title">
                  <div className={styles.castHeading}>
                    <p className={styles.kicker}>THE PEOPLE BEHIND IT</p>
                    <h2 id="account-cast-title">Cast</h2>
                  </div>
                  <div className={styles.castStrip}>
                    {featuredTitle.cast.map((person) => (
                      <article className={styles.castCard} key={person.id}>
                        <img src={person.imageUrl ?? ""} alt={person.name} loading="lazy" />
                        <div>
                          <h3>{person.name}</h3>
                          <p>{person.character}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
