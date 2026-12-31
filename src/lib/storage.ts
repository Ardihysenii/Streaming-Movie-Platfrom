import { isBlockedTitle } from "./catalogPolicy";
import type { ContinueWatchingItem, Movie, NovaSettings, WishlistItem } from "./types";

const SETTINGS_KEY = "nova:settings:v1";
const AUTOPLAY_DEFAULT_MIGRATION_KEY = "nova:autoplay-player-default:v1";
const CONTINUE_KEY = "nova:continue-watching:v1";
const LAST_WATCHED_KEY = "nova:last-watched:v1";
const WISHLIST_KEY = "nova:wishlist:v1";

// Account data is hydrated only after authentication. Never import a shared
// guest browser library into a signed-in profile.
const memory = new Map<string, string>();
const accountStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
};
function storage() {
  return /^\/account(?:\/|$)/.test(location.pathname) ? accountStorage : window.localStorage;
}

export function hydrateProfile(library: Partial<AccountLibrary>) {
  memory.clear();
  memory.set(AUTOPLAY_DEFAULT_MIGRATION_KEY, "true");
  writeAccountLibrary(library);
}

export const DEFAULT_SETTINGS: NovaSettings = {
  accent: "signal",
  density: "cinematic",
  heroInterval: 8,
  autoplayHero: true,
  autoplayPlayer: true,
  subtitleLanguage: "en",
  reduceMotion: false,
  showFilmGrain: true,
};

function canUseStorage() {
  return typeof window !== "undefined";
}

export function readSettings(): NovaSettings {
  if (!canUseStorage()) return DEFAULT_SETTINGS;
  try {
    const saved = storage().getItem(SETTINGS_KEY);
    if (!saved) return DEFAULT_SETTINGS;
    const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    if (!storage().getItem(AUTOPLAY_DEFAULT_MIGRATION_KEY)) {
      parsed.autoplayPlayer = true;
      storage().setItem(AUTOPLAY_DEFAULT_MIGRATION_KEY, "true");
    }
    return parsed;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeSettings(settings: NovaSettings) {
  if (!canUseStorage()) return;
  storage().setItem(SETTINGS_KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent("nova:settings-updated"));
}

export function readContinueWatching(): ContinueWatchingItem[] {
  if (!canUseStorage()) return [];
  try {
    const saved = storage().getItem(CONTINUE_KEY);
    const parsed = saved ? (JSON.parse(saved) as ContinueWatchingItem[]) : [];
    return parsed.filter((item) => !isBlockedTitle(item)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
  } catch {
    return [];
  }
}

// A single recommendation seed, independent of the removable Continue Watching list.
export function readLastWatched(): ContinueWatchingItem | null {
  if (!canUseStorage()) return null;
  try {
    const saved = storage().getItem(LAST_WATCHED_KEY);
    if (saved) {
      const item = JSON.parse(saved);
      if (item && !isBlockedTitle(item) && !Array.isArray(item) && (typeof item.id === "string" || typeof item.id === "number") && item.watchedSeconds > 0 && !String(item.id).startsWith("ia:")) return item;
    }
    // Preserve existing devices' latest title before Continue Watching is cleared.
    const latest = readContinueWatching().find((item) => item.watchedSeconds > 0 && !String(item.id).startsWith("ia:")) ?? null;
    if (latest) storage().setItem(LAST_WATCHED_KEY, JSON.stringify(latest));
    return latest;
  } catch {
    return null;
  }
}

export function saveWatchProgress(
  movie: Movie,
  watchedSeconds: number,
  estimatedDurationSeconds = 7200,
) {
  if (!canUseStorage() || isBlockedTitle(movie)) return;
  const items = readContinueWatching().filter((item) => String(item.id) !== String(movie.id));
  const nextItem: ContinueWatchingItem = {
    ...movie,
    watchedSeconds: Math.max(1, Math.round(watchedSeconds)),
    estimatedDurationSeconds,
    updatedAt: Date.now(),
  };
  if (watchedSeconds > 0 && !String(movie.id).startsWith("ia:")) {
    storage().setItem(LAST_WATCHED_KEY, JSON.stringify(nextItem));
  }
  storage().setItem(CONTINUE_KEY, JSON.stringify([nextItem, ...items].slice(0, 12)));
  window.dispatchEvent(new CustomEvent("nova:continue-updated"));
}

export function removeContinueWatching(id: string | number) {
  if (!canUseStorage()) return;
  readLastWatched();
  const items = readContinueWatching().filter((item) => item.id !== id);
  storage().setItem(CONTINUE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent("nova:continue-updated"));
}

export function clearContinueWatching() {
  if (!canUseStorage()) return;
  readLastWatched();
  storage().removeItem(CONTINUE_KEY);
  window.dispatchEvent(new CustomEvent("nova:continue-updated"));
}

export function getSavedProgress(id: string | number) {
  // Movie IDs are stored as numbers from TMDB but arrive from the watch URL
  // as strings. Compare their normalized values so movie resumes work just
  // like the namespaced series episode keys.
  const normalizedId = String(id);
  return readContinueWatching().find((item) => String(item.id) === normalizedId)?.watchedSeconds ?? 0;
}

function wishlistIdentity(movie: Pick<Movie, "id" | "tmdb_id" | "media_type">) {
  return `${movie.media_type ?? "movie"}:${movie.tmdb_id ?? movie.id}`;
}

export function readWishlist(): WishlistItem[] {
  if (!canUseStorage()) return [];
  try {
    const saved = storage().getItem(WISHLIST_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed
      .filter((item): item is WishlistItem => item && typeof item === "object" && (typeof item.id === "string" || typeof item.id === "number"))
      .filter((item) => !isBlockedTitle(item))
      .map((item) => ({ ...item, addedAt: Number(item.addedAt) || 0 }))
      .sort((a, b) => b.addedAt - a.addedAt)
      .filter((item) => {
        const identity = wishlistIdentity(item);
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      });
  } catch {
    return [];
  }
}

export function isInWishlist(movie: Pick<Movie, "id" | "tmdb_id" | "media_type">) {
  const identity = wishlistIdentity(movie);
  return readWishlist().some((item) => wishlistIdentity(item) === identity);
}

export function toggleWishlist(movie: Movie) {
  if (!canUseStorage() || isBlockedTitle(movie)) return false;
  const identity = wishlistIdentity(movie);
  const items = readWishlist();
  const exists = items.some((item) => wishlistIdentity(item) === identity);
  const nextItems = exists
    ? items.filter((item) => wishlistIdentity(item) !== identity)
    : [{ ...movie, addedAt: Date.now() }, ...items];
  storage().setItem(WISHLIST_KEY, JSON.stringify(nextItems));
  window.dispatchEvent(new CustomEvent("nova:wishlist-updated"));
  return !exists;
}

export function removeWishlist(movie: Pick<Movie, "id" | "tmdb_id" | "media_type">) {
  if (!canUseStorage()) return;
  const identity = wishlistIdentity(movie);
  const nextItems = readWishlist().filter((item) => wishlistIdentity(item) !== identity);
  storage().setItem(WISHLIST_KEY, JSON.stringify(nextItems));
  window.dispatchEvent(new CustomEvent("nova:wishlist-updated"));
}

export function clearWishlist() {
  if (!canUseStorage()) return;
  storage().removeItem(WISHLIST_KEY);
  window.dispatchEvent(new CustomEvent("nova:wishlist-updated"));
}


export type AccountLibrary = {
  continueWatching: ContinueWatchingItem[];
  wishlist: WishlistItem[];
  settings: NovaSettings;
  hasLocalSettings?: boolean;
};

export function readAccountLibrary(): AccountLibrary {
  return {
    continueWatching: readContinueWatching(),
    wishlist: readWishlist(),
    settings: readSettings(),
    hasLocalSettings: canUseStorage() && storage().getItem(SETTINGS_KEY) !== null,
  };
}

export function writeAccountLibrary(library: Partial<AccountLibrary>) {
  if (!canUseStorage()) return;
  const continueWatching = (Array.isArray(library.continueWatching) ? library.continueWatching : [])
    .filter((item) => item && (typeof item.id === "string" || typeof item.id === "number") && !isBlockedTitle(item))
    .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))
    .slice(0, 12);
  const wishlist = (Array.isArray(library.wishlist) ? library.wishlist : [])
    .filter((item) => item && (typeof item.id === "string" || typeof item.id === "number") && !isBlockedTitle(item))
    .sort((a, b) => Number(b.addedAt) - Number(a.addedAt));
  storage().setItem(CONTINUE_KEY, JSON.stringify(continueWatching));
  storage().setItem(WISHLIST_KEY, JSON.stringify(wishlist));
  const lastWatched = continueWatching.find((item) => item.watchedSeconds > 0 && !String(item.id).startsWith("ia:"));
  if (lastWatched) storage().setItem(LAST_WATCHED_KEY, JSON.stringify(lastWatched));
  else storage().removeItem(LAST_WATCHED_KEY);
  writeSettings({ ...DEFAULT_SETTINGS, ...(library.settings || {}) });
  window.dispatchEvent(new CustomEvent("nova:continue-updated"));
  window.dispatchEvent(new CustomEvent("nova:wishlist-updated"));
}
