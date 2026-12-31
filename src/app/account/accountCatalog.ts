export type AccountGenre = {
  id: string;
  label: string;
  eyebrow: string;
  movieGenres: number[];
  tvGenres: number[];
  animeOnly?: boolean;
};

export type AccountMediaFilter = "all" | "movie" | "tv";
export type AccountSortMode = "popular" | "latest";

export type AccountGenreCard = AccountGenre & {
  artworkUrl: string | null;
  previewTitle: string | null;
  preview: AccountTitle | null;
};

export type AccountCastMember = {
  id: number;
  name: string;
  character: string;
  imageUrl: string | null;
};

export type AccountSeason = {
  id: number;
  seasonNumber: number;
  name: string;
  episodeCount: number;
};

export type AccountEpisode = {
  id: number;
  episodeNumber: number;
  runtime: number | null;
  name: string;
  overview: string;
  airDate: string;
  stillUrl: string | null;
};

export type AccountTitle = {
  id: number;
  mediaType: "movie" | "tv";
  title: string;
  tagline: string | null;
  overview: string;
  releaseDate: string;
  year: string;
  rating: number;
  contentRating?: string | null;
  popularity: number;
  runtimeMinutes: number | null;
  trailerKey: string | null;
  titleLogoUrl: string | null;
  backdropUrl: string | null;
  posterUrl: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  genres: string[];
  director: string | null;
  studios: Array<{ name: string; logoUrl: string | null }>;
  seasons?: AccountSeason[];
  gallery: string[];
  cast: AccountCastMember[];
};

const TMDB_BASE = "https://api.themoviedb.org/3";
const IMAGE_BASE = "https://image.tmdb.org/t/p";
const TMDB_KEY = process.env.NEXT_PUBLIC_TMDB_API_KEY?.trim();

export const ACCOUNT_GENRES: AccountGenre[] = [
  { id: "action", label: "Action & Adventure", eyebrow: "High stakes", movieGenres: [28, 12], tvGenres: [10759] },
  { id: "anime", label: "Anime", eyebrow: "Worlds beyond", movieGenres: [16], tvGenres: [16], animeOnly: true },
  { id: "thriller", label: "Thriller", eyebrow: "Keep guessing", movieGenres: [53], tvGenres: [9648] },
  { id: "fantasy", label: "Sci-Fi & Fantasy", eyebrow: "Beyond the ordinary", movieGenres: [878, 14], tvGenres: [10765] },
  { id: "drama", label: "Drama", eyebrow: "Stories that stay", movieGenres: [18], tvGenres: [18] },
  { id: "crime", label: "Crime", eyebrow: "Under the surface", movieGenres: [80], tvGenres: [80] },
  { id: "horror", label: "Horror", eyebrow: "After dark", movieGenres: [27], tvGenres: [9648] },
  { id: "history", label: "History", eyebrow: "Across time", movieGenres: [36], tvGenres: [10768] },
];

const ACCOUNT_GENRE_SPOTLIGHTS: Record<string, { home: "movie" | "tv"; movie: number; tv: number }> = {
  action: { home: "movie", movie: 70160, tv: 108978 }, // The Hunger Games / Reacher
  anime: { home: "tv", movie: 129, tv: 1429 }, // Spirited Away / Attack on Titan
  thriller: { home: "tv", movie: 27205, tv: 5920 }, // Inception / The Mentalist
  fantasy: { home: "movie", movie: 157336, tv: 66732 }, // Interstellar / Stranger Things
  drama: { home: "movie", movie: 37799, tv: 1405 }, // The Social Network / Dexter
  crime: { home: "tv", movie: 238, tv: 247718 }, // The Godfather / MobLand
  horror: { home: "tv", movie: 694, tv: 1402 }, // The Shining / The Walking Dead
  history: { home: "tv", movie: 424, tv: 44217 }, // Schindler's List / Vikings
};

type TmdbListItem = {
  id: number;
  media_type?: "movie" | "tv" | "person";
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  popularity?: number;
  vote_count?: number;
  genre_ids?: number[];
  original_language?: string;
  adult?: boolean;
};

type TmdbPage = { results?: TmdbListItem[] };

type TmdbImage = {
  file_path: string;
  width?: number;
  height?: number;
  vote_average?: number;
  vote_count?: number;
  aspect_ratio?: number;
  iso_639_1?: string | null;
};

type TmdbDetails = TmdbListItem & {
  genres?: Array<{ id: number; name: string }>;
  tagline?: string;
  production_companies?: Array<{ id: number; name: string; logo_path?: string | null }>;
  created_by?: Array<{ name: string }>;
  runtime?: number;
  episode_run_time?: number[];
  seasons?: Array<{ id: number; season_number: number; name?: string; episode_count?: number }>;
  videos?: { results?: Array<{ key: string; site: string; type: string; official?: boolean }> };
  credits?: {
    cast?: Array<{ id: number; name: string; character?: string; profile_path?: string | null }>;
    crew?: Array<{ name: string; job?: string }>;
  };
  images?: { backdrops?: TmdbImage[]; logos?: TmdbImage[] };
  content_ratings?: { results?: Array<{ iso_3166_1?: string; rating?: string }> };
  release_dates?: { results?: Array<{ iso_3166_1?: string; release_dates?: Array<{ certification?: string }> }> };
};

type TmdbSeasonDetails = {
  episodes?: Array<{
    id: number;
    episode_number: number;
    runtime?: number | null;
    name?: string;
    overview?: string;
    air_date?: string;
    still_path?: string | null;
  }>;
};

function image(path: string | null | undefined, size: string) {
  if (!path || typeof path !== "string" || !path.startsWith("/") || path.includes("..") || /[\s\\]/.test(path)) return null;
  if (!/^[a-zA-Z0-9_]+$/.test(size)) return null;
  return IMAGE_BASE + "/" + size + path;
}

const TRAILER_KEY_RE = /^[A-Za-z0-9_-]{6,20}$/;
function safeTrailerKey(key: string | null | undefined): string | null {
  return key && TRAILER_KEY_RE.test(key) ? key : null;
}

function cleanBackdropPath(details: TmdbDetails) {
  return [...(details.images?.backdrops ?? [])]
    .filter((entry) =>
      entry.file_path
      && !entry.iso_639_1
      && (entry.width ?? 0) >= 780
      && (entry.aspect_ratio ?? ((entry.width ?? 0) / Math.max(entry.height ?? 1, 1))) >= 1.6,
    )
    .sort((a, b) =>
      (b.vote_average ?? 0) - (a.vote_average ?? 0)
      || (b.vote_count ?? 0) - (a.vote_count ?? 0)
      || (b.width ?? 0) - (a.width ?? 0),
    )[0]?.file_path ?? details.backdrop_path ?? null;
}

function currentDate() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

const TMDB_CACHE_PREFIX = "nightowl:tmdb:v1:";
const TMDB_DEFAULT_TTL_MS = 10 * 60 * 1000;
const TMDB_SEARCH_TTL_MS = 2 * 60 * 1000;
const TMDB_TIMEOUT_MS = 10000;
const TMDB_MAX_MEMORY_ENTRIES = 160;
const tmdbMemoryCache = new Map<string, { expiresAt: number; data: unknown }>();
const tmdbInflight = new Map<string, Promise<unknown>>();

function readTmdbCache<T>(key: string): T | null {
  const now = Date.now();
  const mem = tmdbMemoryCache.get(key);
  if (mem) {
    if (mem.expiresAt > now) return mem.data as T;
    tmdbMemoryCache.delete(key);
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TMDB_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expiresAt: number; data: T };
    if (parsed && parsed.expiresAt > now) {
      tmdbMemoryCache.set(key, parsed);
      return parsed.data;
    }
    window.sessionStorage.removeItem(TMDB_CACHE_PREFIX + key);
  } catch {
    /* ignore storage errors */
  }
  return null;
}

function writeTmdbCache<T>(key: string, data: T, ttlMs: number) {
  const entry = { expiresAt: Date.now() + ttlMs, data };
  if (tmdbMemoryCache.size >= TMDB_MAX_MEMORY_ENTRIES) {
    const oldestKey = tmdbMemoryCache.keys().next().value;
    if (oldestKey !== undefined) tmdbMemoryCache.delete(oldestKey);
  }
  tmdbMemoryCache.set(key, entry);
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length < 180000) {
      window.sessionStorage.setItem(TMDB_CACHE_PREFIX + key, serialized);
    }
  } catch {
    /* ignore quota errors */
  }
}

async function fetchWithTimeout(url: string, callerSignal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TMDB_TIMEOUT_MS);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      clearTimeout(timeout);
      throw new DOMException("Request aborted", "AbortError");
    }
    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    if (callerSignal) callerSignal.removeEventListener("abort", onCallerAbort);
  }
}

async function tmdb<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  if (!TMDB_KEY) throw new Error("TMDB is not configured for the account experience.");
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
    throw new Error("Invalid catalog path.");
  }
  const url = new URL(TMDB_BASE + path);
  url.searchParams.set("api_key", TMDB_KEY);
  url.searchParams.set("language", "en-US");
  const sortedEntries = Object.entries(params).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, value] of sortedEntries) url.searchParams.set(key, value);

  const cacheKey = path + "?" + sortedEntries.map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
  const cached = readTmdbCache<T>(cacheKey);
  if (cached !== null) return cached;

  const isSearch = path.startsWith("/search/");
  const ttlMs = isSearch ? TMDB_SEARCH_TTL_MS : TMDB_DEFAULT_TTL_MS;

  const inflight = tmdbInflight.get(cacheKey);
  if (inflight && !signal) return inflight as Promise<T>;

  const requestUrl = url.toString();
  const task = (async () => {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetchWithTimeout(requestUrl, signal);
        if (!response.ok) {
          if (response.status >= 500 && attempt === 0 && !signal?.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 260));
            continue;
          }
          throw new Error("Could not load this title from TMDB.");
        }
        const json = (await response.json()) as T;
        writeTmdbCache(cacheKey, json, ttlMs);
        return json;
      } catch (error) {
        if (signal?.aborted) throw error;
        lastError = error;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 260));
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Could not load this title from TMDB.");
  })();

  if (!signal) {
    tmdbInflight.set(cacheKey, task);
    task.finally(() => tmdbInflight.delete(cacheKey));
  }
  return task;
}

function isReleased(item: TmdbListItem, mediaType: "movie" | "tv") {
  const release = mediaType === "tv" ? item.first_air_date : item.release_date;
  return !item.adult && Boolean(item.backdrop_path || item.poster_path) && Boolean(release) && release! <= currentDate();
}

function displayTitle(item: TmdbListItem) {
  return item.title?.trim() || item.name?.trim() || "Untitled";
}

async function discoverGenre(
  mediaType: "movie" | "tv",
  genre: AccountGenre,
  signal?: AbortSignal,
  sortMode: AccountSortMode = "popular",
) {
  const genreIds = mediaType === "movie" ? genre.movieGenres : genre.tvGenres;
  if (!genreIds.length) return [] as TmdbListItem[];
  const params: Record<string, string> = {
    include_adult: "false",
    sort_by: sortMode === "latest" ? (mediaType === "movie" ? "primary_release_date.desc" : "first_air_date.desc") : "popularity.desc",
    "vote_count.gte": "40",
    with_genres: genreIds.join("|"),
    page: "1",
  };
  if (mediaType === "movie") params["release_date.lte"] = currentDate();
  else params["first_air_date.lte"] = currentDate();
  if (genre.animeOnly) params.with_original_language = "ja";
  const result = await tmdb<TmdbPage>("/discover/" + mediaType, params, signal);
  return (result.results ?? []).filter((item) => isReleased(item, mediaType));
}

export type AccountGenreShelf = {
  genre: AccountGenre;
  titles: AccountTitle[];
  spotlight: AccountTitle | null;
  spotlights: Record<"movie" | "tv", AccountTitle | null>;
};

function rankTitles(items: TmdbListItem[], mediaType: "movie" | "tv", sortMode: AccountSortMode) {
  return items
    .filter((item) => isReleased(item, mediaType))
    .sort((a, b) => {
      if (sortMode === "latest") {
        const releaseA = mediaType === "tv" ? a.first_air_date ?? "" : a.release_date ?? "";
        const releaseB = mediaType === "tv" ? b.first_air_date ?? "" : b.release_date ?? "";
        return releaseB.localeCompare(releaseA) || (b.vote_count ?? 0) - (a.vote_count ?? 0);
      }
      return (b.vote_average ?? 0) - (a.vote_average ?? 0)
        || (b.vote_count ?? 0) - (a.vote_count ?? 0)
        || (b.popularity ?? 0) - (a.popularity ?? 0);
    });
}

async function resolveGenreSpotlight(
  mediaType: "movie" | "tv",
  id: number,
  items: TmdbListItem[],
  signal: AbortSignal,
): Promise<AccountTitle | null> {
  const matchingItem = items.find((item) => item.id === id);
  if (matchingItem) {
    const title = toAccountTitle(matchingItem, mediaType);
    return {
      ...title,
      backdropUrl: image(title.backdropPath, "w780") ?? image(title.posterPath, "w780") ?? title.backdropUrl,
    };
  }
  try {
    const details = await tmdb<TmdbDetails>(`/${mediaType}/${id}`, { append_to_response: "images" }, signal);
    const title = toAccountTitle(details, mediaType);
    const backdropPath = cleanBackdropPath(details);
    return {
      ...title,
      backdropPath,
      backdropUrl: image(backdropPath, "w780") ?? title.backdropUrl,
    };
  } catch (error) {
    if (signal.aborted) throw error;
    const fallback = items[0];
    if (!fallback) return null;
    const title = toAccountTitle(fallback, mediaType);
    return {
      ...title,
      backdropUrl: image(title.backdropPath, "w780") ?? image(title.posterPath, "w780") ?? title.backdropUrl,
    };
  }
}

export async function loadTopMovies(signal?: AbortSignal, mediaFilter: AccountMediaFilter = "all"): Promise<AccountTitle[]> {
  const mediaTypes: Array<"movie" | "tv"> = mediaFilter === "all" ? ["movie", "tv"] : [mediaFilter];
  const pages = await Promise.all(mediaTypes.map((mediaType) => tmdb<TmdbPage>(`/trending/${mediaType}/week`, {
    include_adult: "false",
    page: "1",
  }, signal)));
  const titles = pages.flatMap((page, index) => {
    const mediaType = mediaTypes[index];
    return (page.results ?? [])
      .filter((item) => isReleased(item, mediaType)
        && Boolean(item.poster_path)
        && !(item.genre_ids ?? []).includes(16))
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
      .slice(0, 20)
      .map((item) => toAccountTitle(item, mediaType));
  });
  return mediaFilter === "all" ? titles.sort((a, b) => b.popularity - a.popularity) : titles;
}

export async function searchAccountTitles(query: string, signal?: AbortSignal): Promise<AccountTitle[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const [movies, series] = await Promise.all([
    tmdb<TmdbPage>("/search/movie", { query: cleanQuery, page: "1", include_adult: "false" }, signal),
    tmdb<TmdbPage>("/search/tv", { query: cleanQuery, page: "1", include_adult: "false" }, signal),
  ]);
  return [
    ...(movies.results ?? []).filter((item) => !item.adult && item.poster_path).map((item) => toAccountTitle(item, "movie")),
    ...(series.results ?? []).filter((item) => !item.adult && item.poster_path).map((item) => toAccountTitle(item, "tv")),
  ]
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 40);
}

export async function loadTrendingToday(signal?: AbortSignal): Promise<AccountTitle[]> {
  const pages = await Promise.all([1, 2].map((page) => tmdb<TmdbPage>("/trending/all/day", { include_adult: "false", page: String(page) }, signal)));
  return pages.flatMap((page) => page.results ?? [])
    .filter((item): item is TmdbListItem & { media_type: "movie" | "tv" } => item.media_type === "movie" || item.media_type === "tv")
    .filter((item) => isReleased(item, item.media_type) && Boolean(item.poster_path))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, 40)
    .map((item) => toAccountTitle(item, item.media_type));
}

export async function loadCurrentUpcomingSeries(signal?: AbortSignal): Promise<AccountTitle[]> {
  const [onAirPage, upcomingPage] = await Promise.all([
    tmdb<TmdbPage>("/tv/on_the_air", { page: "1" }, signal),
    tmdb<TmdbPage>("/discover/tv", {
      include_adult: "false",
      sort_by: "first_air_date.asc",
      "vote_count.gte": "10",
      "first_air_date.gte": currentDate(),
      "first_air_date.lte": `${new Date().getFullYear() + 1}-12-31`,
      page: "1",
    }, signal),
  ]);
  const unique = new Map<number, TmdbListItem>();
  for (const item of [...(onAirPage.results ?? []), ...(upcomingPage.results ?? [])]) {
    if (!item.adult && item.poster_path && item.first_air_date) unique.set(item.id, item);
  }
  return Array.from(unique.values())
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .map((item) => toAccountTitle(item, "tv"));
}

export async function loadNetflixSeries(signal?: AbortSignal): Promise<AccountTitle[]> {
  const page = await tmdb<TmdbPage>("/discover/tv", {
    include_adult: "false",
    sort_by: "popularity.desc",
    "vote_count.gte": "50",
    "first_air_date.lte": currentDate(),
    with_watch_providers: "8",
    watch_region: "US",
    with_watch_monetization_types: "flatrate|free|ads",
    page: "1",
  }, signal);
  return rankTitles(page.results ?? [], "tv", "popular")
    .slice(0, 20)
    .map((item) => toAccountTitle(item, "tv"));
}

export async function loadHolidayMovies(signal: AbortSignal): Promise<AccountTitle[]> {
  const results = await Promise.allSettled(["New Year's Eve", "Home Alone", "Christmas"].map(query =>
    tmdb<TmdbPage>("/search/movie", { query, page: "1", include_adult: "false" }, signal)
  ));
  const picks = results.flatMap((result, index) => {
    if (result.status !== "fulfilled") return [];
    return (result.value.results ?? [])
      .filter(item => !item.adult && item.poster_path && item.release_date && item.release_date <= currentDate())
      .sort((a,b) => (b.popularity ?? 0) - (a.popularity ?? 0))
      .slice(0, [1, 2, 9][index]);
  });
  return Array.from(new Map(picks.map(item => [item.id, toAccountTitle(item, "movie")])).values());
}

export async function loadHomepageComfortTitles(signal: AbortSignal): Promise<{ comedy: AccountTitle[]; family: AccountTitle[] }> {
  const comedyGenre: AccountGenre = { id: "homepage-comedy", label: "Comedy", eyebrow: "", movieGenres: [35], tvGenres: [35] };
  const familyGenre: AccountGenre = { id: "homepage-family", label: "Family", eyebrow: "", movieGenres: [10751], tvGenres: [10751] };
  const [comedyMovies, comedySeries, familyMovies, familySeries] = await Promise.all([
    discoverBestGenre("movie", comedyGenre, signal, "popular"),
    discoverBestGenre("tv", comedyGenre, signal, "popular"),
    discoverBestGenre("movie", familyGenre, signal, "popular"),
    discoverBestGenre("tv", familyGenre, signal, "popular"),
  ]);
  return {
    comedy: [...comedyMovies.map((item) => toAccountTitle(item, "movie")), ...comedySeries.map((item) => toAccountTitle(item, "tv"))],
    family: [...familyMovies.map((item) => toAccountTitle(item, "movie")), ...familySeries.map((item) => toAccountTitle(item, "tv"))],
  };
}

export async function loadTitleByImdbId(imdbId: string, signal?: AbortSignal): Promise<AccountTitle | null> {
  const results = await tmdb<{ movie_results?: TmdbListItem[] }>(
    "/find/" + encodeURIComponent(imdbId),
    { external_source: "imdb_id" },
    signal,
  );
  const movie = results.movie_results?.[0];
  return movie ? loadTitleDetails(toAccountTitle(movie, "movie"), signal) : null;
}

export async function loadNewReleases(signal?: AbortSignal): Promise<AccountTitle[]> {
  const [moviePage, seriesPage] = await Promise.all([
    tmdb<TmdbPage>("/movie/now_playing", { page: "1", region: "US" }, signal),
    tmdb<TmdbPage>("/tv/on_the_air", { page: "1" }, signal),
  ]);
  return [
    ...(moviePage.results ?? []).map((item) => ({ item, type: "movie" as const })),
    ...(seriesPage.results ?? []).map((item) => ({ item, type: "tv" as const })),
  ]
    .filter(({ item, type }) => isReleased(item, type) && Boolean(item.poster_path) && !(item.genre_ids ?? []).includes(16))
    .sort((a, b) => {
      const dateA = a.type === "tv" ? a.item.first_air_date ?? "" : a.item.release_date ?? "";
      const dateB = b.type === "tv" ? b.item.first_air_date ?? "" : b.item.release_date ?? "";
      return dateB.localeCompare(dateA) || (b.item.popularity ?? 0) - (a.item.popularity ?? 0);
    })
    .map(({ item, type }) => toAccountTitle(item, type));
}

async function discoverBestGenre(
  mediaType: "movie" | "tv",
  genre: AccountGenre,
  signal: AbortSignal,
  sortMode: AccountSortMode,
  pageCount = 1,
) {
  const genreIds = mediaType === "movie" ? genre.movieGenres : genre.tvGenres;
  if (!genreIds.length) return [] as TmdbListItem[];
  const params: Record<string, string> = {
    include_adult: "false",
    sort_by: sortMode === "latest"
      ? (mediaType === "movie" ? "primary_release_date.desc" : "first_air_date.desc")
      : "vote_average.desc",
    "vote_count.gte": mediaType === "movie" ? "150" : "100",
    with_genres: genreIds.join("|"),
  };
  if (mediaType === "movie") params["release_date.lte"] = currentDate();
  else params["first_air_date.lte"] = currentDate();
  if (genre.animeOnly) params.with_original_language = "ja";
  const pages = await Promise.all(Array.from({ length: pageCount }, (_, index) =>
    tmdb<TmdbPage>("/discover/" + mediaType, { ...params, page: String(index + 1) }, signal),
  ));
  return rankTitles(pages.flatMap((page) => page.results ?? []), mediaType, sortMode);
}

export async function loadGenreShelves(sortMode: AccountSortMode, signal: AbortSignal): Promise<AccountGenreShelf[]> {
  return Promise.all(ACCOUNT_GENRES.map(async (genre) => {
    const config = ACCOUNT_GENRE_SPOTLIGHTS[genre.id];
    const [movieItems, tvItems] = await Promise.all([
      discoverBestGenre("movie", genre, signal, sortMode, genre.animeOnly ? 8 : 2),
      discoverBestGenre("tv", genre, signal, sortMode, genre.animeOnly ? 8 : 2),
    ]);
    const [movieSpotlight, tvSpotlight] = await Promise.all([
      resolveGenreSpotlight("movie", config.movie, movieItems, signal),
      resolveGenreSpotlight("tv", config.tv, tvItems, signal),
    ]);
    const spotlights = { movie: movieSpotlight, tv: tvSpotlight };
    return {
      genre,
      titles: [
        ...movieItems.map((item) => toAccountTitle(item, "movie")),
        ...tvItems.map((item) => toAccountTitle(item, "tv")),
      ],
      spotlight: spotlights[config.home],
      spotlights,
    };
  }));
}

export async function loadGenreCards(signal?: AbortSignal): Promise<AccountGenreCard[]> {
  return Promise.all(ACCOUNT_GENRES.map(async (genre) => {
    try {
      const movies = await discoverGenre("movie", genre, signal);
      const preferred = movies.find((item) => item.backdrop_path) ?? movies[0];
      return {
        ...genre,
        artworkUrl: image(preferred?.backdrop_path ?? preferred?.poster_path, "w780"),
        previewTitle: preferred ? displayTitle(preferred) : null,
        preview: preferred ? toAccountTitle(preferred, "movie") : null,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ...genre, artworkUrl: null, previewTitle: null, preview: null };
    }
  }));
}

function toAccountTitle(item: TmdbListItem, mediaType: "movie" | "tv"): AccountTitle {
  const releaseDate = mediaType === "tv" ? item.first_air_date ?? "" : item.release_date ?? "";
  return {
    id: item.id,
    mediaType,
    title: displayTitle(item),
    tagline: null,
    overview: item.overview?.trim() || "Discover this story.",
    releaseDate,
    year: releaseDate.slice(0, 4),
    rating: Number(item.vote_average) || 0,
    popularity: Number(item.popularity) || 0,
    runtimeMinutes: null,
    trailerKey: null,
    titleLogoUrl: null,
    backdropUrl: image(item.backdrop_path, "original"),
    posterUrl: image(item.poster_path, "w500"),
    posterPath: item.poster_path ?? null,
    backdropPath: item.backdrop_path ?? null,
    genres: [],
    director: null,
    studios: [],
    gallery: [],
    cast: [],
  };
}

export async function loadGenreTitle(
  genre: AccountGenre,
  signal?: AbortSignal,
  mediaFilter: AccountMediaFilter = "all",
  sortMode: AccountSortMode = "popular",
): Promise<AccountTitle> {
  const requests: Array<Promise<AccountTitle[]>> = [];
  if (mediaFilter !== "tv") requests.push(discoverGenre("movie", genre, signal, sortMode).then((items) => items.map((item) => toAccountTitle(item, "movie"))));
  if (mediaFilter !== "movie") requests.push(discoverGenre("tv", genre, signal, sortMode).then((items) => items.map((item) => toAccountTitle(item, "tv"))));
  const results = await Promise.allSettled(requests);
  if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");
  const candidates = results
    .flatMap((result) => result.status === "fulfilled" ? result.value : [])
    .sort((a, b) => b.popularity - a.popularity);
  const candidate = candidates[0];
  if (!candidate) throw new Error("No released titles were found for this genre.");
  return loadTitleDetails(candidate, signal);
}

export function loadPreviewDetails(id: number, type: "movie" | "tv", signal: AbortSignal) {
  return loadTitleDetails(toAccountTitle({ id }, type), signal);
}

export async function loadTitleDetails(title: AccountTitle, signal?: AbortSignal): Promise<AccountTitle> {
  const details = await tmdb<TmdbDetails>(
    "/" + title.mediaType + "/" + title.id,
    {
      append_to_response: title.mediaType === "tv"
        ? "credits,images,videos,content_ratings"
        : "credits,images,videos,release_dates",
      include_image_language: "en,null,ja",
    },
    signal,
  );
  const contentRating = title.mediaType === "tv"
    ? details.content_ratings?.results?.find((entry) => entry.iso_3166_1 === "US" && entry.rating?.trim())?.rating
      ?? details.content_ratings?.results?.find((entry) => entry.rating?.trim())?.rating
      ?? null
    : details.release_dates?.results?.find((entry) => entry.iso_3166_1 === "US")?.release_dates
      ?.find((entry) => entry.certification?.trim())?.certification
      ?? null;
  const videos = (details.videos?.results ?? []).filter((video) => video.site === "YouTube" && (video.type === "Trailer" || video.type === "Teaser"));
  const preferredTrailer = videos.find((video) => video.type === "Trailer" && video.official)
    ?? videos.find((video) => video.type === "Trailer")
    ?? videos.find((video) => video.official)
    ?? videos[0];
  const logos = [...(details.images?.logos ?? [])]
    .filter((entry) => entry.file_path && (!entry.iso_639_1 || entry.iso_639_1 === "en"))
    .sort((a, b) => {
      const languageRank = (language: string | null | undefined) => language === "en" ? 0 : 1;
      return languageRank(a.iso_639_1) - languageRank(b.iso_639_1)
        || (b.vote_average ?? 0) - (a.vote_average ?? 0)
        || (b.vote_count ?? 0) - (a.vote_count ?? 0)
        || (b.width ?? 0) - (a.width ?? 0);
    });
  const preferredLogo = logos[0];
  const backdrops = [...(details.images?.backdrops ?? [])]
    .filter((entry) =>
      entry.file_path
      && (entry.width ?? 0) >= 1200
      && (entry.aspect_ratio ?? ((entry.width ?? 0) / Math.max(entry.height ?? 1, 1))) >= 1.6
      && !entry.iso_639_1,
    )
    .sort((a, b) =>
      (b.vote_average ?? 0) - (a.vote_average ?? 0)
      || (b.vote_count ?? 0) - (a.vote_count ?? 0)
      || (b.width ?? 0) - (a.width ?? 0),
    );
  const heroBackdrop = backdrops[0];
  const galleryBackdrops = backdrops.slice(0, 16)
    .map((entry) => image(entry.file_path, "w1280"))
    .filter((entry): entry is string => Boolean(entry));
  return {
    ...title,
    title: displayTitle(details),
    tagline: details.tagline?.trim() || null,
    overview: details.overview?.trim() || title.overview,
    releaseDate: title.mediaType === "tv" ? details.first_air_date ?? title.releaseDate : details.release_date ?? title.releaseDate,
    year: (title.mediaType === "tv" ? details.first_air_date ?? title.releaseDate : details.release_date ?? title.releaseDate).slice(0, 4),
    rating: Number(details.vote_average) || title.rating,
    contentRating,
    popularity: Number(details.popularity) || title.popularity,
    runtimeMinutes: title.mediaType === "tv" ? details.episode_run_time?.[0] ?? null : details.runtime ?? null,
    trailerKey: safeTrailerKey(preferredTrailer?.key),
    titleLogoUrl: image(preferredLogo?.file_path, "w780"),
    backdropUrl: image(heroBackdrop?.file_path, "original") ?? image(details.backdrop_path, "original") ?? title.backdropUrl,
    posterUrl: image(details.poster_path, "w500") ?? title.posterUrl,
    posterPath: details.poster_path ?? title.posterPath,
    backdropPath: details.backdrop_path ?? title.backdropPath,
    genres: (details.genres ?? []).map((entry) => entry.name),
    director: title.mediaType === "tv"
      ? (details.created_by ?? []).map((person) => person.name).filter(Boolean).slice(0, 1).join(", ") || null
      : (details.credits?.crew ?? []).find((person) => person.job === "Director")?.name ?? null,
    studios: (details.production_companies ?? [])
      .filter((company) => company.name.trim())
      .slice(0, 2)
      .map((company) => ({ name: company.name, logoUrl: image(company.logo_path, "w185") })),
    seasons: title.mediaType === "tv"
      ? (details.seasons ?? [])
        .filter((season) => season.season_number > 0 && (season.episode_count ?? 0) > 0)
        .map((season) => ({
          id: season.id,
          seasonNumber: season.season_number,
          name: season.name?.trim() || `Season ${season.season_number}`,
          episodeCount: season.episode_count ?? 0,
        }))
      : undefined,
    gallery: galleryBackdrops,
    cast: (details.credits?.cast ?? [])
      .filter((person) => person.profile_path)
      .slice(0, 16)
      .map((person) => ({
        id: person.id,
        name: person.name,
        character: person.character?.trim() || "Cast",
        imageUrl: image(person.profile_path, "w342"),
      })),
  };
}

export async function loadRelatedAccountTitles(title: AccountTitle, signal?: AbortSignal): Promise<AccountTitle[]> {
  const path = `/${title.mediaType}/${title.id}`;
  const fetchPage = (kind: "recommendations" | "similar") => tmdb<TmdbPage>(`${path}/${kind}`, { page: "1" }, signal)
    .catch((error) => {
      if (signal?.aborted) throw error;
      return { results: [] };
    });
  const [recommended, similar] = await Promise.all([
    fetchPage("recommendations"),
    fetchPage("similar"),
  ]);
  if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");

  const seen = new Set<number>([title.id]);
  return [...(recommended.results ?? []), ...(similar.results ?? [])]
    .filter((item) => {
      if (!item.id || item.adult || !item.poster_path || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .map((item) => toAccountTitle(item, title.mediaType))
    .slice(0, 14);
}

export async function loadSeriesEpisodes(
  seriesId: number,
  seasonNumber: number,
  signal?: AbortSignal,
): Promise<AccountEpisode[]> {
  const season = await tmdb<TmdbSeasonDetails>(`/tv/${seriesId}/season/${seasonNumber}`, {}, signal);
  return (season.episodes ?? []).map((episode) => ({
    id: episode.id,
    episodeNumber: episode.episode_number,
    runtime: episode.runtime ?? null,
    name: episode.name?.trim() || `Episode ${episode.episode_number}`,
    overview: episode.overview?.trim() || "",
    airDate: episode.air_date ?? "",
    stillUrl: image(episode.still_path, "w300"),
  }));
}
