"use client";

import { useCallback, useEffect, useState } from "react";
import { Hero } from "@/components/Hero";
import { PageLoader } from "@/components/Loading";
import { ContinueRail, ForYouRail, GenreRail, MarvelStudioRail, MoodRail, MovieRail, TopTenRail } from "@/components/MovieRail";
import { readContinueWatching, readLastWatched } from "@/lib/storage";
import { discoverAnime, discoverSeries, getComingSoon, getHomeData, getMovie, getSeries, getNetflixSeries, isReleased, OVERFLOW_ANIME_TMDB_ID } from "@/lib/tmdb";
import type { ContinueWatchingItem, HomeData } from "@/lib/types";

import { selectWeeklyFeatured } from "@/lib/homeFeatured";
import { famousPicksForWeek, isFamousFeatured } from "@/lib/famousFeatured";

type HomeFilter = "all" | "movies" | "series" | "anime";

function filterForHome(movies: HomeData["trending"], filter: HomeFilter) {
  if (filter === "movies") return movies.filter((movie) => movie.media_type !== "tv" && !movie.genre_ids.includes(16));
  if (filter === "series") return movies.filter((movie) => movie.media_type === "tv" && !movie.genre_ids.includes(16));
  if (filter === "anime") return movies.filter((movie) => movie.genre_ids.includes(16));
  return movies;
}

function homeFilterFromValue(value: string | null): HomeFilter {
  return value === "movies" || value === "series" || value === "anime" ? value : "all";
}

function uniqueMovies(...groups: HomeData["trending"][]) {
  const seen = new Set<string>();
  return groups.flat().filter((movie) => {
    const key = `${movie.media_type ?? "movie"}:${movie.tmdb_id ?? movie.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function movieIdentity(movie: HomeData["trending"][number]) {
  return `${movie.media_type ?? "movie"}:${movie.tmdb_id ?? movie.id}`;
}

function excludeMovies(movies: HomeData["trending"], excluded: HomeData["trending"]) {
  const blocked = new Set(excluded.map(movieIdentity));
  return movies.filter((movie) => !blocked.has(movieIdentity(movie)));
}

function releasedHomePool(data: HomeData) {
  return uniqueMovies(
    data.trending,
    data.nowPlaying,
    data.topRated,
    data.action,
    data.trendingSeries,
    data.airingSeries,
    data.topRatedSeries,
  ).filter(isReleased);
}

export default function HomePage() {
  const [dailyDate, setDailyDate] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  const [data, setData] = useState<HomeData | null>(null);
  const [famousFeatured, setFamousFeatured] = useState<{ key: string; items: HomeData["trending"] }>({ key: "", items: [] });
  const [comingSoon, setComingSoon] = useState<HomeData["trending"]>([]);
  const [netflixSeries, setNetflixSeries] = useState<HomeData["trending"]>([]);
  const [lastWatched, setLastWatched] = useState<ContinueWatchingItem | null>(null);
  const [continueWatching, setContinueWatching] = useState<ContinueWatchingItem[]>([]);
  const [homeFilter, setHomeFilter] = useState<HomeFilter>("all");
  const [animeItems, setAnimeItems] = useState<HomeData["trending"]>([]);
  const [animeLoading, setAnimeLoading] = useState(false);
  const [crimeSeriesItems, setCrimeSeriesItems] = useState<HomeData["trending"]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setDailyDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getComingSoon(controller.signal).then(setComingSoon).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const refreshContinue = useCallback(() => {
    const watched = readLastWatched();
    setLastWatched(watched && isReleased(watched) ? watched : null);
    setContinueWatching(
      readContinueWatching().filter((item) => !String(item.id).startsWith("ia:") && isReleased(item)),
    );
  }, []);

  useEffect(() => {
    const applyFilter = (value: unknown) => {
      if (value === "movies" || value === "series" || value === "anime") setHomeFilter(value);
      else setHomeFilter("all");
    };
    const readUrlFilter = () => {
      applyFilter(new URLSearchParams(window.location.search).get("type"));
    };
    readUrlFilter();
    const handleFilter = (event: Event) => applyFilter((event as CustomEvent).detail);
    window.addEventListener("nova:home-filter", handleFilter);
    window.addEventListener("popstate", readUrlFilter);
    return () => {
      window.removeEventListener("nova:home-filter", handleFilter);
      window.removeEventListener("popstate", readUrlFilter);
    };
  }, []);

  useEffect(() => {
    if (homeFilter !== "anime") {
      setAnimeItems([]);
      setAnimeLoading(false);
      return;
    }
    const controller = new AbortController();
    setAnimeLoading(true);
    discoverAnime(1, "popularity.desc", controller.signal)
      .then((result) => setAnimeItems(result.results))
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setAnimeLoading(false);
      });
    return () => controller.abort();
  }, [homeFilter]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getHomeData(controller.signal),
      getNetflixSeries(controller.signal),
      discoverSeries(1, 80, "popularity.desc", controller.signal).catch(() => ({ results: [] as HomeData["trending"] })),
    ])
      .then(([home, netflix, crime]) => {
        setData({
          ...home,
          trending: home.trending.filter(isReleased),
          nowPlaying: home.nowPlaying.filter(isReleased),
          topRated: home.topRated.filter(isReleased),
          action: home.action.filter(isReleased),
          trendingSeries: home.trendingSeries.filter(isReleased),
          airingSeries: home.airingSeries.filter(isReleased),
          topRatedSeries: home.topRatedSeries.filter(isReleased),
        });
        setNetflixSeries(netflix.filter(isReleased));
        setCrimeSeriesItems(crime.results.filter(isReleased));
      })
      .catch(() => undefined);
    refreshContinue();
    window.addEventListener("nova:continue-updated", refreshContinue);
    window.addEventListener("storage", refreshContinue);
    return () => {
      controller.abort();
      window.removeEventListener("nova:continue-updated", refreshContinue);
      window.removeEventListener("storage", refreshContinue);
    };
  }, [dailyDate, refreshContinue]);

  useEffect(() => {
    if (homeFilter === "anime") return;
    const controller = new AbortController();
    const key = dailyDate + ":" + homeFilter;
    const picks = famousPicksForWeek(dailyDate, homeFilter === "movies" ? "movie" : homeFilter === "series" ? "tv" : undefined);
    const load = async () => {
      const items: HomeData["trending"] = [];
      // Fetch only this week's selection; failed titles are replaced only by
      // another famous pick, never by an arbitrary catalog entry.
      for (let offset = 0; offset < picks.length && items.length < 10; offset += 4) {
        if (controller.signal.aborted) return;
        const batch = await Promise.allSettled(picks.slice(offset, offset + 4).map((pick) => (
          pick.type === "tv" ? getSeries(pick.imdbId, controller.signal) : getMovie(pick.imdbId, controller.signal)
        )));
        for (const result of batch) {
          if (result.status !== "fulfilled") continue;
          const item = result.value;
          if (isFamousFeatured(item) && isReleased(item) && !item.adult && !item.genre_ids.includes(16)
            && item.backdrop_path && item.poster_path) items.push(item);
        }
      }
      if (!controller.signal.aborted) setFamousFeatured({ key, items: items.slice(0, 10) });
    };
    void load();
    return () => controller.abort();
  }, [dailyDate, homeFilter]);

  if (!data) return <PageLoader label="Preparing tonight's selection" />;
  if (homeFilter === "anime" && animeLoading) return <PageLoader label="Preparing anime selection" />;

  const isFilteredHome = homeFilter !== "all";
  const allHomeMovies = uniqueMovies(
    data.trending,
    data.nowPlaying,
    data.topRated,
    data.action,
    data.trendingSeries,
    data.airingSeries,
    data.topRatedSeries,
  );
  const overflowAnimeItems = animeItems.filter(
    (movie) => String(movie.tmdb_id ?? movie.id) === String(OVERFLOW_ANIME_TMDB_ID),
  );
  const standardAnimeItems = animeItems.filter(
    (movie) => String(movie.tmdb_id ?? movie.id) !== String(OVERFLOW_ANIME_TMDB_ID),
  );
  const categoryPool = homeFilter === "anime"
    ? uniqueMovies(standardAnimeItems.filter(isReleased)).slice(0, 90)
    : filterForHome(allHomeMovies, homeFilter).slice(0, 90);
  const filteredSections = {
    hero: [] as HomeData["trending"],
    topTen: [] as HomeData["trending"],
    recommendations: [] as HomeData["trending"],
    current: [] as HomeData["trending"],
    firstEpisodes: [] as HomeData["trending"],
    crime: [] as HomeData["trending"],
    trending: [] as HomeData["trending"],
    mood: [] as HomeData["trending"],
    series: [] as HomeData["trending"],
    netflix: [] as HomeData["trending"],
    genres: [] as HomeData["trending"],
    newReleases: [] as HomeData["trending"],
    action: [] as HomeData["trending"],
    topRated: [] as HomeData["trending"],
    awardSeries: [] as HomeData["trending"],
  };
  if (isFilteredHome) {
    let cursor = 0;
    const take = (count: number) => {
      if (!categoryPool.length) return [];
      const result = Array.from({ length: count }, (_, index) => categoryPool[(cursor + index) % categoryPool.length]);
      cursor += count;
      return uniqueMovies(result);
    };
    filteredSections.hero = take(10);
    filteredSections.topTen = take(10);
    filteredSections.recommendations = take(14);
    filteredSections.current = take(14);
    filteredSections.firstEpisodes = take(14);
    filteredSections.crime = take(14);
    filteredSections.trending = take(14);
    filteredSections.mood = take(14);
    filteredSections.series = take(14);
    filteredSections.netflix = take(14);
    filteredSections.genres = take(14);
    filteredSections.newReleases = take(14);
    filteredSections.action = take(14);
    filteredSections.topRated = take(14);
    filteredSections.awardSeries = take(14);
  }
  const recentSeriesCutoff = new Date();
  recentSeriesCutoff.setMonth(recentSeriesCutoff.getMonth() - 15);
  const recentTrendingSeries = data.trendingSeries.filter((movie) => {
    const date = Date.parse(movie.release_date);
    return Number.isFinite(date) && date >= recentSeriesCutoff.getTime();
  });
  const currentSeriesPool = uniqueMovies(data.airingSeries, recentTrendingSeries);
  const releasedHomeItems = releasedHomePool(data);
  // Anime uses its dedicated Japanese-animation feed for the hero and rails.
  // Other homepage filters keep the same weekly featured selection.
  const featuredMovies = homeFilter === "anime"
    ? standardAnimeItems.filter(isReleased).slice(0, 10)
    : selectWeeklyFeatured(
        filterForHome(famousFeatured.key === dailyDate + ":" + homeFilter && famousFeatured.items.length
          ? famousFeatured.items
          : releasedHomeItems, homeFilter),
        dailyDate,
      );
  const topTenMovies = featuredMovies;
  const heroMovies = featuredMovies;
  const discoveryPool = isFilteredHome ? filteredSections.mood : allHomeMovies.slice(0, 50);
  const currentUpcomingSeries = isFilteredHome
    ? filteredSections.current
    : currentSeriesPool.slice(0, 14);
  const firstEpisodes = isFilteredHome
    ? homeFilter === "anime"
      ? uniqueMovies([...overflowAnimeItems, ...filteredSections.firstEpisodes])
      : filteredSections.firstEpisodes
    : excludeMovies(uniqueMovies(data.trendingSeries, data.airingSeries), currentUpcomingSeries).slice(0, 14);
  const crimeSeries = isFilteredHome
    ? filteredSections.crime
    : excludeMovies(
        uniqueMovies(
          crimeSeriesItems,
          data.trendingSeries,
          data.topRatedSeries,
          data.airingSeries,
        ).filter((movie) => movie.media_type === "tv" && movie.genre_ids.includes(80)),
        [...currentUpcomingSeries, ...firstEpisodes],
      ).slice(0, 14);
  const visibleNetflixSeries = isFilteredHome ? filteredSections.netflix : netflixSeries;
  const animeIdentities = new Set(animeItems.map(movieIdentity));
  const filteredContinue = isFilteredHome
    ? homeFilter === "anime"
      ? continueWatching.filter((item) => animeIdentities.has(movieIdentity(item)))
      : continueWatching.filter((item) => filterForHome([item], homeFilter).length > 0)
    : continueWatching;
  const visibleComingSoon = homeFilter === "anime"
    ? comingSoon.filter((movie) => animeIdentities.has(movieIdentity(movie)))
    : filterForHome(comingSoon, homeFilter);
  const forYouWatched = lastWatched && isReleased(lastWatched) && (
    homeFilter === "anime"
      ? animeIdentities.has(movieIdentity(lastWatched))
      : filterForHome([lastWatched], homeFilter).length > 0
  ) ? lastWatched : null;
  const categoryLabel = homeFilter === "series" ? "TV Shows" : homeFilter === "anime" ? "Anime" : "Movies";
  return (
    <main className="home-page">
      {heroMovies.length ? <Hero key={`${homeFilter}:${dailyDate}:${heroMovies[0] ? movieIdentity(heroMovies[0]) : "empty"}`} movies={heroMovies} /> : null}
      <div className="home-content">
        {topTenMovies.length ? <TopTenRail movies={topTenMovies} title={isFilteredHome ? `Top 10 ${categoryLabel} on` : "Top 10 on"} /> : null}
        {filteredContinue.length ? <ContinueRail items={filteredContinue} onChange={refreshContinue} /> : null}
        <ForYouRail watched={forYouWatched} />
        {visibleComingSoon.length ? (
          <MovieRail
            title="Coming Soon"
            eyebrow="The next big movies and shows"
            movies={visibleComingSoon}
            href=""
          />
        ) : null}
        {homeFilter !== "anime" ? <MarvelStudioRail mediaType={homeFilter === "movies" ? "movie" : homeFilter === "series" ? "tv" : undefined} /> : null}
        <MovieRail
          title={isFilteredHome && homeFilter !== "series" ? `More ${categoryLabel} To Watch` : "First Episodes You Can't Miss"}
          eyebrow="Start a new story tonight"
          movies={firstEpisodes}
          href="/series/?sort=popularity.desc"
        />
        {crimeSeries.length ? (
          <MovieRail
            title={isFilteredHome ? `${categoryLabel} Crime Picks` : "Crime Series"}
            eyebrow="Cases, crews, and consequences"
            movies={crimeSeries}
            href="/series/?genre=80&sort=popularity.desc"
          />
        ) : null}
        <MovieRail
          title={isFilteredHome ? `${categoryLabel} Trending Today` : "Trending Today"}
          eyebrow="What everyone is watching now"
          movies={isFilteredHome ? filteredSections.trending : data.trending.slice(0, 14)}
          href="/movies/?sort=popularity.desc"
        />
        <MoodRail movies={(isFilteredHome ? categoryPool : allHomeMovies).filter(isReleased)} />
        {visibleNetflixSeries.length ? (
          <MovieRail
            title={isFilteredHome ? `Featured ${categoryLabel}` : "Netflix"}
            eyebrow={isFilteredHome ? `More ${categoryLabel} picks` : "Binge-worthy series"}
            movies={visibleNetflixSeries}
            href={isFilteredHome ? homeFilter === "series" ? "/series/" : homeFilter === "anime" ? "/movies/?type=anime" : "/movies/" : "/series/?network=213&sort=popularity.desc"}
          />
        ) : null}
        <GenreRail movies={isFilteredHome ? filteredSections.genres : discoveryPool} />
        <MovieRail title={isFilteredHome ? `${categoryLabel} New Releases` : "New Releases"} eyebrow="Now playing" movies={isFilteredHome ? filteredSections.newReleases : data.nowPlaying.slice(0, 14)} href="/movies/?sort=primary_release_date.desc" />
        <MovieRail title={isFilteredHome ? `More ${categoryLabel}` : "High Velocity"} eyebrow={isFilteredHome ? `More ${categoryLabel.toLowerCase()} worth watching` : "Action selection"} movies={isFilteredHome ? filteredSections.action : data.action.slice(0, 14)} href="/movies/?genre=28&sort=popularity.desc" />
        <MovieRail
          title={isFilteredHome ? `Top Rated ${categoryLabel}` : "Award-Worthy Movies"}
          eyebrow="Highly rated films"
          movies={isFilteredHome ? filteredSections.topRated : data.topRated.slice(0, 14)}
          href="/movies/?sort=vote_average.desc"
        />
        <MovieRail
          title={isFilteredHome ? `More ${categoryLabel}` : "Award-Worthy TV Shows"}
          eyebrow={isFilteredHome ? `Top rated ${categoryLabel.toLowerCase()}` : "Top rated series"}
          movies={isFilteredHome ? filteredSections.awardSeries : data.topRatedSeries.slice(0, 14)}
          href="/series/?sort=vote_average.desc"
        />
      </div>
    </main>
  );
}
