"use client";

import { canFeature } from "@/lib/featuredEligibility";
import { Fragment, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Credits } from "@/components/Credits";
import { WishlistButton } from "@/components/MovieCard";
import { useNovaSettings } from "@/components/Providers";
import { AccountSettingsPanel } from "./AccountSettingsPanel";
import type { ContinueWatchingItem, Movie, WishlistItem } from "@/lib/types";
import { useProfile } from "./ProfileProvider";
import { readAccountLibrary, writeAccountLibrary } from "@/lib/storage";
import styles from "./AccountExperience.module.css";
import FriendsPanel from "./FriendsPanel";
import heroStyles from "./AccountDetailsHero.module.css";
import {
  ACCOUNT_GENRES,
  loadGenreShelves,
  loadNewReleases,
  loadCurrentUpcomingSeries,
  loadHomepageComfortTitles,
  loadHolidayMovies,
  loadNetflixSeries,
  loadTrendingToday,
  loadSeriesEpisodes,
  loadRelatedAccountTitles,
  searchAccountTitles,
  loadTitleByImdbId,
  loadTitleDetails,
  loadPreviewDetails,
  loadTopMovies,
  type AccountGenreCard,
  type AccountGenreShelf,
  type AccountEpisode,
  type AccountMediaFilter,
  type AccountSortMode,
  type AccountTitle,
} from "./accountCatalog";

type AccountYouTubePlayer = {
  destroy: () => void;
  mute: () => void;
  unMute: () => void;
  playVideo: () => void;
};

type AccountYouTubeApi = {
  PlayerState: { ENDED: number };
  Player: new (
    target: HTMLDivElement,
    options: {
      host: string;
      videoId: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: (event: { target: AccountYouTubePlayer }) => void;
        onStateChange: (event: { data: number }) => void;
        onError: () => void;
      };
    },
  ) => AccountYouTubePlayer;
};

function heroRgbFromHue(hue: number): string {
  const saturation = 0.72;
  const value = 0.66;
  const chroma = value * saturation;
  const section = hue / 60;
  const x = chroma * (1 - Math.abs((section % 2) - 1));
  const [red, green, blue] = section < 1 ? [chroma, x, 0]
    : section < 2 ? [x, chroma, 0]
      : section < 3 ? [0, chroma, x]
        : section < 4 ? [0, x, chroma]
          : section < 5 ? [x, 0, chroma]
            : [chroma, 0, x];
  const match = value - chroma;
  return [red, green, blue].map((channel) => Math.round((channel + match) * 255)).join(", ");
}

function heroHueForTitle(titleKey: string): number {
  let hash = 2166136261;
  for (let index = 0; index < titleKey.length; index += 1) {
    hash ^= titleKey.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 360;
}

function keepHeroHueDistinct(hue: number, previousHue: number | null): number {
  if (previousHue === null) return hue;
  const distance = (candidate: number) => {
    const delta = Math.abs(candidate - previousHue);
    return Math.min(delta, 360 - delta);
  };
  if (distance(hue) >= 54) return hue;
  const shifted = (hue + 137.5) % 360;
  return distance(shifted) >= 54 ? shifted : (previousHue + 72) % 360;
}

declare global {
  interface Window {
    YT?: AccountYouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let accountYouTubeApiPromise: Promise<AccountYouTubeApi> | null = null;

function loadAccountYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (accountYouTubeApiPromise) return accountYouTubeApiPromise;

  accountYouTubeApiPromise = new Promise<AccountYouTubeApi>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error("The YouTube player could not be initialized."));
    };
    const existingScript = document.querySelector<HTMLScriptElement>('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.dataset.accountYoutubeApi = "true";
      script.onerror = () => reject(new Error("The YouTube player could not be loaded."));
      document.head.appendChild(script);
    }
  }).catch((error) => {
    accountYouTubeApiPromise = null;
    throw error;
  });

  return accountYouTubeApiPromise;
}

function watchHref(title: AccountTitle, seasonNumber = 1, episodeNumber = 1) {
  const id = encodeURIComponent(String(title.id));
  return title.mediaType === "tv"
    ? `/account/watch/?id=${id}&type=tv&season=${seasonNumber}&episode=${episodeNumber}`
    : `/account/watch/?id=${id}`;
}

// A title whose release date is still in the future cannot be played yet.
function isUpcoming(title: { releaseDate?: string | null } | null | undefined) {
  const value = title?.releaseDate;
  if (!value) return false;
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!parts) return false;
  const release = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return release.getTime() > today.getTime();
}

function libraryPoster(item: Movie) {
  const path = item.poster_path;
  if (!path) return null;
  return path.startsWith("http") ? path : `https://image.tmdb.org/t/p/w342${path}`;
}

function libraryWatchHref(item: Movie) {
  if (item.media_type === "tv") {
    const id = encodeURIComponent(String(item.series_id ?? item.tmdb_id ?? item.id));
    return `/account/watch/?id=${id}&type=tv&season=${item.season_number ?? 1}&episode=${item.episode_number ?? 1}`;
  }
  return `/account/watch/?id=${encodeURIComponent(String(item.tmdb_id ?? item.id))}`;
}

const TRAILER_KEY_RE = /^[A-Za-z0-9_-]{6,20}$/;

function safeMediaUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function ResumeCountdown({ onExpire }: { onExpire: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onExpire, 10000);
    return () => window.clearTimeout(timer);
  }, [onExpire]);
  return <span className={styles.resumeCountdown} aria-hidden="true" />;
}

function ResumeTitle({ item }: { item: ContinueWatchingItem }) {
  const [logo, setLogo] = useState(item.logo_url);
  const id = Number(item.tmdb_id ?? item.series_id ?? item.id);
  useEffect(() => {
    if (item.logo_url || !id) return;
    const controller = new AbortController();
    loadPreviewDetails(id, item.media_type === "tv" ? "tv" : "movie", controller.signal)
      .then(details => { if (!controller.signal.aborted) setLogo(details.titleLogoUrl); })
      .catch(() => { /* Keep the readable title when artwork is unavailable. */ });
    return () => controller.abort();
  }, [id, item.media_type, item.logo_url]);
  const name = item.title.replace(/ · S\d+ E\d+$/, "");
  return logo ? <img src={logo} alt={name} onError={() => setLogo(null)} /> : <strong>{name}</strong>;
}

function SmartPoster({
  primaryUrl,
  fallbackUrl,
  title,
  priority = false,
}: {
  primaryUrl: string | null | undefined;
  fallbackUrl?: string | null | undefined;
  title: string;
  priority?: boolean;
}) {
  const candidates = useMemo(() => {
    const list: string[] = [];
    const safePrimary = safeMediaUrl(primaryUrl);
    if (safePrimary) {
      list.push(safePrimary);
      if (safePrimary.includes("image.tmdb.org/t/p/w500/")) {
        list.push(safePrimary.replace("/w500/", "/w342/"));
      }
    }
    const safeFallback = safeMediaUrl(fallbackUrl);
    if (safeFallback && !list.includes(safeFallback)) list.push(safeFallback);
    return list;
  }, [primaryUrl, fallbackUrl]);

  // Reset failed attempts synchronously when a card gets different artwork.
  return <PosterImage key={JSON.stringify(candidates)} candidates={candidates} title={title} priority={priority} />;
}

function PosterImage({ candidates, title, priority }: { candidates: string[]; title: string; priority: boolean }) {
  const [attemptIndex, setAttemptIndex] = useState(0);
  const activeSrc = candidates[attemptIndex];

  if (!activeSrc) {
    return <span className={styles.posterFallback}>{title}</span>;
  }

  return (
    <img
      key={activeSrc}
      src={activeSrc}
      alt=""
      loading="eager"
      decoding={priority ? "sync" : "async"}
      fetchPriority={priority ? "high" : "auto"}
      onError={() => setAttemptIndex(attemptIndex + 1)}
    />
  );
}

function asMovie(title: AccountTitle): Movie {
  return ({
    id: title.id,
    tmdb_id: title.id,
    media_type: title.mediaType,
    title: title.title,
    overview: title.overview,
    poster_path: title.posterPath,
    backdrop_path: title.backdropPath,
    release_date: title.releaseDate,
    vote_average: title.rating,
    genre_ids: [],
  });
}

function HoverTrailer({ video }: { video: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    let disposed = false;
    let reveal: number | undefined;
    let player: AccountYouTubePlayer | undefined;
    const container = host.current!;
    loadAccountYouTubeApi().then(api => {
      if (disposed) return;
      const mount = document.createElement("div");
      container.appendChild(mount);
      player = new api.Player(mount, {
        host: "https://www.youtube-nocookie.com",
        videoId: video,
        playerVars: { autoplay: 1, mute: 1, controls: 0, playsinline: 1, disablekb: 1, rel: 0, origin: location.origin },
        events: {
          onReady: ({target}) => { if (!disposed) { target.mute(); target.playVideo(); } },
          onStateChange: ({data}) => {
            if (disposed) return;
            window.clearTimeout(reveal);
            if (data === 1) {
              // Let the embedded player's startup UI settle before fading from the poster.
              reveal = window.setTimeout(() => setPlaying(true), 3200);
            } else {
              setPlaying(false);
            }
          },
          onError: () => { window.clearTimeout(reveal); if (!disposed) setPlaying(false); },
        },
      });
    }).catch(() => { /* Keep the artwork visible when embedding is unavailable. */ });
    return () => {
      disposed = true;
      window.clearTimeout(reveal);
      try { player?.destroy(); } catch { /* The iframe may already be detached. */ }
      container.replaceChildren();
    };
  }, [video]);
  return <div ref={host} className={styles.hoverTrailer} data-playing={playing} aria-hidden="true" inert />;
}

type Preview = {
  key: string;
  source: HTMLElement;
  movie: Movie;
  bounds: DOMRect;
  details?: AccountTitle;
  library?: "continue" | "wishlist";
};

function useTitleHover() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<HTMLElement | null>(null);
  const cancel = useCallback(() => {
    window.clearTimeout(timer.current);
    pending.current = null;
  }, []);
  const dismiss = useCallback(() => { cancel(); setPreview(null); }, [cancel]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    window.addEventListener("keydown", escape);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      cancel();
      window.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [cancel, dismiss]);

  const source = preview?.source;
  const bounds = preview?.bounds;
  const currentMovie = preview?.movie;
  useLayoutEffect(() => {
    if (!source || !bounds || !source.isConnected) return;
    const slot = source.parentElement!;
    slot.style.setProperty("height", bounds.height + "px");
    source.setAttribute("popover", "manual");
    source.showPopover?.();
    const width = Math.min(460, Math.max(340, bounds.width * 1.65), window.innerHeight * .84);
    const height = width * 9 / 16 + 168;
    const left = Math.max(10, Math.min(bounds.left + (bounds.width - width) / 2, document.documentElement.clientWidth - width - 10));
    const top = Math.max(10, Math.min(bounds.top + (bounds.height - height) / 2, window.innerHeight - height - 10));
    Object.assign(source.style, { left: left+"px", top: top+"px", width: width+"px", height: height+"px" });
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && document.documentElement.dataset.motion !== "reduced") {
      const dx = bounds.left + bounds.width / 2 - left - width / 2;
      const dy = bounds.top + bounds.height / 2 - top - height / 2;
      source.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${bounds.width / width}, ${bounds.height / height})` },
        { transform: "none" },
      ], {duration: 390, easing: "cubic-bezier(.22,.72,.2,1)"});
    }
    return () => {
      if (source.isConnected) source.hidePopover?.();
      source.removeAttribute("popover");
      source.removeAttribute("style");
      slot.style.removeProperty("height");
    };
  }, [source, bounds]);

  useEffect(() => {
    if (!source || !currentMovie) return;
    const id = Number(currentMovie.series_id ?? currentMovie.tmdb_id ?? currentMovie.id);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const controller = new AbortController();
    loadPreviewDetails(id, currentMovie.media_type ?? "movie", controller.signal)
      .then(details => {
        if (!controller.signal.aborted) setPreview(prev => prev?.source === source ? {...prev, details} : prev);
      }).catch(() => { /* The original poster remains usable offline. */ });
    return () => controller.abort();
  }, [source, currentMovie]);

  function leave() {
    cancel();
    timer.current = window.setTimeout(() => { if (!source?.matches(":hover")) dismiss(); }, 100);
  }
  function bind(key: string, item: AccountTitle | Movie, library?: Preview["library"]) {
    return {
      onPointerMove(event: ReactPointerEvent<HTMLElement>) {
        if (preview?.source === event.currentTarget) { cancel(); return; }
        if (pending.current === event.currentTarget || event.buttons) return;
        if (event.pointerType !== "mouse" || !window.matchMedia("(hover:hover) and (min-width:769px) and (min-height:420px)").matches) return;
        const source = event.currentTarget;
        dismiss();
        pending.current = source;
        timer.current = window.setTimeout(() => {
          pending.current = null;
          if (!source.isConnected || !source.matches(":hover")) return;
          setPreview({ key, source, movie: "mediaType" in item ? asMovie(item) : item, library, bounds: source.getBoundingClientRect() });
        }, 320);
      },
      onPointerLeave: leave,
      onPointerEnter: () => { if (preview) cancel(); },
    };
  }

  function card(key: string, item: AccountTitle | Movie, child: ReactNode, expanded: ReactNode, library?: Preview["library"]) {
    return <div key={key} className={styles.hoverSlot}>
      <article className={styles.expandableCard} {...bind(key, item, library)}>{child}{preview?.key === key && expanded}</article>
    </div>;
  }
  return { card, preview, dismiss };
}

function MobileOverview({ text }: { text: string }) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const node = paragraph.current;
    if (!node || expanded) return;
    const measure = () => setTruncated(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, expanded]);
  return (
    <>
      <p ref={paragraph} className={heroStyles.movieOverview} data-expanded={expanded}>{text}</p>
      {truncated && <button type="button" className={heroStyles.readMore} aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? "Show less" : "Read more"}</button>}
    </>
  );
}

function AccountShelfRail({
  children,
  className,
  itemCount,
  label,
}: {
  children: ReactNode;
  className: string;
  itemCount: number;
  label: string;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateEdges = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const nextLeft = rail.scrollLeft > 4;
    const nextRight = rail.scrollLeft < maxScroll - 4;
    setCanScrollLeft((current) => current === nextLeft ? current : nextLeft);
    setCanScrollRight((current) => current === nextRight ? current : nextRight);
  }, []);

  const updateArrowHeight = useCallback(() => {
    const rail = railRef.current;
    const shell = rail?.parentElement;
    const artwork = rail?.querySelector<HTMLElement>(`.${styles.accountTopTenArtwork}, .${styles.posterFrame}, .${styles.youMayLikeFrame}, .credit-portrait`);
    if (shell && artwork) {
      // The opening transform scales client rects, but the arrow needs layout pixels.
      if (artwork.classList.contains("credit-portrait") && window.matchMedia("(min-width: 769px)").matches) {
        shell.style.setProperty("--account-rail-arrow-top", "0px");
        shell.style.setProperty("--account-rail-arrow-height", artwork.offsetHeight + "px");
        return;
      }
      const shellRect = shell.getBoundingClientRect();
      const artworkRect = artwork.getBoundingClientRect();
      if (artworkRect.height > 0) {
        shell.style.setProperty("--account-rail-arrow-top", `${Math.max(0, Math.round(artworkRect.top - shellRect.top))}px`);
        shell.style.setProperty("--account-rail-arrow-height", `${Math.round(artworkRect.height)}px`);
      }
    }
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const queueUpdate = () => {
      if (frameRef.current !== null) return;
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        updateEdges();
      });
    };
    queueUpdate();
    const handleResize = () => {
      updateArrowHeight();
      queueUpdate();
    };
    rail.addEventListener("scroll", queueUpdate, { passive: true });
    const observer = new ResizeObserver(handleResize);
    observer.observe(rail);
    const portrait = rail.querySelector(".credit-portrait");
    if (portrait) observer.observe(portrait);
    updateArrowHeight();
    window.addEventListener("resize", handleResize);
    return () => {
      rail.removeEventListener("scroll", queueUpdate);
      window.removeEventListener("resize", handleResize);
      observer.disconnect();
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [itemCount, updateArrowHeight, updateEdges]);

  const scrollRail = (direction: -1 | 1) => {
    const rail = railRef.current;
    if (!rail) return;
    const first = rail.children[0] as HTMLElement | undefined;
    const second = rail.children[1] as HTMLElement | undefined;
    if (!first || !second) return;
    const stride = second.offsetLeft - first.offsetLeft;
    if (stride <= 0) return;
    // Keep one familiar card in view and land on a card boundary.
    const count = Math.max(1, Math.floor((rail.clientWidth + stride - first.offsetWidth) / stride) - 1);
    const index = Math.round(rail.scrollLeft / stride) + direction * count;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduced";
    rail.scrollTo({
      left: Math.max(0, Math.min(index * stride, rail.scrollWidth - rail.clientWidth)),
      behavior: reducedMotion ? "instant" : "smooth",
    });
  };

  return (
    <div className={styles.accountRailShell}>
      <div className={className} ref={railRef} aria-label={label}>
        {children}
      </div>
      {canScrollLeft ? (
        <button type="button" className={`${styles.accountRailArrow} ${styles.accountRailArrowLeft}`} onClick={() => scrollRail(-1)} aria-label={`Scroll ${label} left`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7" /></svg>
        </button>
      ) : null}
      {canScrollRight ? (
        <button type="button" className={`${styles.accountRailArrow} ${styles.accountRailArrowRight}`} onClick={() => scrollRail(1)} aria-label={`Scroll ${label} right`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5 7 7-7 7" /></svg>
        </button>
      ) : null}
    </div>
  );
}

export default function AccountExperience({ initialSearch = "", initialSection, showResume = false }: { initialSearch?: string; initialSection?: string; showResume?: boolean }) {
  const { settings } = useNovaSettings();
  const [selectedGenre, setSelectedGenre] = useState<AccountGenreCard | null>(null);
  const [featuredTitle, setFeaturedTitle] = useState<AccountTitle | null>(null);
  const titleDialog = useRef<HTMLDialogElement>(null);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [allEpisodes, setAllEpisodes] = useState(false);
  const [titlePageClosing, setTitlePageClosing] = useState(false);
  const [youMayLike, setYouMayLike] = useState<AccountTitle[]>([]);
  const [mediaFilter, setMediaFilter] = useState<AccountMediaFilter>("all");
  const [sortMode, setSortMode] = useState<AccountSortMode>("popular");
  const [activeSection, setActiveSection] = useState(initialSection ?? (initialSearch ? "search" : "home"));
  const [mobileNavOpen, setMobileNavOpen] = useState(true);
  const browseSheet = useRef<HTMLDialogElement>(null);
  const [holidayMovies, setHolidayMovies] = useState<AccountTitle[]>([]);
  useEffect(() => {
    if (activeSection !== "home" || holidayMovies.length) return;
    const controller = new AbortController();
    void loadHolidayMovies(controller.signal).then(movies => {
      if (!controller.signal.aborted) setHolidayMovies(movies);
    });
    return () => controller.abort();
  }, [activeSection, holidayMovies.length]);

  const [mobileDockTab, setMobileDockTab] = useState<"home" | "browse" | "search">(initialSearch ? "search" : "home");
  const [searchOpen, setSearchOpen] = useState(Boolean(initialSearch));
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [library, setLibrary] = useState<{ continueWatching: ContinueWatchingItem[]; wishlist: WishlistItem[] }>({ continueWatching: [], wishlist: [] });
  const {user:viewer} = useProfile();
  const [accountHeaderScrolled, setAccountHeaderScrolled] = useState(false);
  const [accountHeaderPortalTarget, setAccountHeaderPortalTarget] = useState<HTMLElement | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [mobileHeroLeadReady, setMobileHeroLeadReady] = useState(false);
  const [topMovies, setTopMovies] = useState<AccountTitle[]>([]);
  const [mobileTopTenLead, setMobileTopTenLead] = useState<AccountTitle | null>(null);
  const [newReleases, setNewReleases] = useState<AccountTitle[]>([]);
  const [currentUpcomingSeries, setCurrentUpcomingSeries] = useState<AccountTitle[]>([]);
  const [trendingTodayTitles, setTrendingTodayTitles] = useState<AccountTitle[]>([]);
  const [netflixSeriesTitles, setNetflixSeriesTitles] = useState<AccountTitle[]>([]);
  const [homepageComfortTitles, setHomepageComfortTitles] = useState<{ comedy: AccountTitle[]; family: AccountTitle[] }>({ comedy: [], family: [] });
  const [loadingHomepageShelves, setLoadingHomepageShelves] = useState(true);
  const [homeHeroIndex, setHomeHeroIndex] = useState(0);
  const [homeHeroAmbientRgb, setHomeHeroAmbientRgb] = useState("35, 59, 93");
  const [homeHeroDetails, setHomeHeroDetails] = useState<Record<string, AccountTitle>>({});
  const [homeTrailerStarted, setHomeTrailerStarted] = useState(false);
  const [homeTrailerReady, setHomeTrailerReady] = useState(false);
  const [homeTrailerMuted, setHomeTrailerMuted] = useState(true);
  const [genreShelves, setGenreShelves] = useState<AccountGenreShelf[]>([]);
  const [accountSearchResults, setAccountSearchResults] = useState<AccountTitle[]>([]);
  const [accountSearchLoading, setAccountSearchLoading] = useState(false);
  const [accountSearchError, setAccountSearchError] = useState("");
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
  const desktopSearchExpanderRef = useRef<HTMLDivElement | null>(null);
  const headerSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileDockSearchFormRef = useRef<HTMLFormElement | null>(null);
  const mobileDockSearchInputRef = useRef<HTMLInputElement | null>(null);
  const accountSearchResultsRef = useRef<HTMLElement | null>(null);
  const featureRequest = useRef<AbortController | null>(null);
  const titlePageCloseTimer = useRef<number | null>(null);
  const detailsOpenRef = useRef(false);
  const titleOpener = useRef<HTMLElement | null>(null);
  const episodeRequest = useRef<AbortController | null>(null);
  const heroIdleTimer = useRef<number | null>(null);
  const titleLockupRef = useRef<HTMLDivElement | null>(null);
  const heroButtonsRef = useRef<HTMLDivElement | null>(null);
  const heroViewportRef = useRef<HTMLDivElement | null>(null);
  const trailerFrameRef = useRef<HTMLIFrameElement | null>(null);
  const homeTrailerHostRef = useRef<HTMLDivElement | null>(null);
  const homeTrailerPlayerRef = useRef<AccountYouTubePlayer | null>(null);
  const homeTrailerMutedRef = useRef(true);
  const homeHeroGenerationRef = useRef(0);
  const homeHeroInitialSelectionMadeRef = useRef(false);
  const homeHeroSkipPersistRef = useRef(false);
  const homeHeroInitialTitleKeyRef = useRef("");
  const homeHeroInitialColorReadyRef = useRef(false);
  const homeHeroAmbientHueRef = useRef<number | null>(null);
  const homeHeroPreviousHueRef = useRef<number | null>(null);
  const homeHeroAmbientTitleKeyRef = useRef("");
  const homeHeroTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const ignoreHomeHeroClickRef = useRef(false);
  const episodeSectionRef = useRef<HTMLElement>(null);
  const heroCompactRef = useRef(false);

  useEffect(() => {
    const refresh = () => setLibrary(readAccountLibrary());
    refresh();
    window.addEventListener("nova:continue-updated", refresh);
    window.addEventListener("nova:wishlist-updated", refresh);
    return () => {
      window.removeEventListener("nova:continue-updated", refresh);
      window.removeEventListener("nova:wishlist-updated", refresh);
    };
  }, []);

  const [desktopResume, setDesktopResume] = useState(false);
  useEffect(() => {
    if (!showResume) return;
    const desktop = window.matchMedia("(min-width: 901px) and (hover: hover) and (pointer: fine)");
    const update = () => setDesktopResume(desktop.matches);
    update();
    desktop.addEventListener("change", update);
    return () => desktop.removeEventListener("change", update);
  }, [showResume]);
  const [dismissedResume, setDismissedResume] = useState(false);
  const dismissResume = useCallback(() => setDismissedResume(true), []);
  const resume = library.continueWatching.find(item => item.watchedSeconds > 0 && item.watchedSeconds < item.estimatedDurationSeconds * .97);

  const removeLibraryEntry = (kind: "continue" | "wishlist", key: string) => {
    const next = {
      continueWatching: kind === "continue" ? library.continueWatching.filter((item) => String(item.id) !== key) : library.continueWatching,
      wishlist: kind === "wishlist" ? library.wishlist.filter((item) => `${item.media_type ?? "movie"}:${item.tmdb_id ?? item.id}` !== key) : library.wishlist,
    };
    setLibrary(next);
    writeAccountLibrary({...next,settings:readAccountLibrary().settings});
  };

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
    heroIdleTimer.current = window.setTimeout(() => setHeroCompact(true), 3000);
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
    document.documentElement.dataset.accountHome = "true";
    document.body.dataset.accountHome = "true";
    return () => {
      delete document.documentElement.dataset.accountHome;
      delete document.body.dataset.accountHome;
      if (titlePageCloseTimer.current !== null) {
        window.clearTimeout(titlePageCloseTimer.current);
        titlePageCloseTimer.current = null;
      }
      featureRequest.current?.abort();
      episodeRequest.current?.abort();
      clearHeroIdleTimer();
    };
  }, [clearHeroIdleTimer]);

  useEffect(() => {
    setAccountHeaderPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const closeSearchOnOutsideClick = (event: PointerEvent) => {
      if (desktopSearchExpanderRef.current?.contains(event.target as Node)) return;
      if (mobileDockSearchFormRef.current?.contains(event.target as Node)) return;
      if (accountSearchResultsRef.current?.contains(event.target as Node)) return;
      setSearchOpen(false);
      setSearchQuery("");
      setMobileDockTab("home");
      setActiveSection((section) => section === "search" ? "home" : section);
    };
    document.addEventListener("pointerdown", closeSearchOnOutsideClick, true);
    return () => document.removeEventListener("pointerdown", closeSearchOnOutsideClick, true);
  }, [searchOpen]);

  useEffect(() => {
    // freeze the header state while the details overlay is open: scrolling the
    // sheet must not change the page behind it
    if (selectedGenre) return;
    const updateHeaderScrollState = (event?: Event) => {
      const scrollTarget = event?.target;
      const elementScrollTop = scrollTarget instanceof HTMLElement ? scrollTarget.scrollTop : 0;
      const pageScrollTop = Math.max(window.scrollY, document.documentElement.scrollTop, document.body.scrollTop);
      setAccountHeaderScrolled(Math.max(pageScrollTop, elementScrollTop) > 40);
    };
    updateHeaderScrollState();
    window.addEventListener("scroll", updateHeaderScrollState, { passive: true });
    document.addEventListener("scroll", updateHeaderScrollState, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", updateHeaderScrollState);
      document.removeEventListener("scroll", updateHeaderScrollState, true);
    };
  }, [selectedGenre]);

  useEffect(() => {
    if (searchOpen) {
      if (window.matchMedia("(max-width: 768px)").matches) mobileDockSearchInputRef.current?.focus();
      else headerSearchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const updateKeyboardInset = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty("--account-dock-kb-inset", `${Math.round(inset)}px`);
    };
    updateKeyboardInset();
    vv.addEventListener("resize", updateKeyboardInset);
    vv.addEventListener("scroll", updateKeyboardInset);
    return () => {
      vv.removeEventListener("resize", updateKeyboardInset);
      vv.removeEventListener("scroll", updateKeyboardInset);
      root.style.removeProperty("--account-dock-kb-inset");
    };
  }, [searchOpen]);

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
    heroIdleTimer.current = window.setTimeout(() => setHeroCompact(true), 3000);
    return clearHeroIdleTimer;
  }, [clearHeroIdleTimer, featuredTitle?.id, setHeroCompact]);

  useEffect(() => {
    const hero = heroViewportRef.current;
    const trailer = trailerFrameRef.current;
    if (!hero || !trailer || !trailerStarted || !featuredTitle?.trailerKey) return;
    const observer = new IntersectionObserver(([entry]) => {
      const command = entry.intersectionRatio >= .45 ? "playVideo" : "pauseVideo";
      trailer.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: command, args: [] }),
        "https://www.youtube-nocookie.com",
      );
    }, { threshold: .45 });
    observer.observe(hero);
    return () => observer.disconnect();
  }, [featuredTitle?.id, featuredTitle?.trailerKey, trailerStarted]);

  useEffect(() => {
    setAllEpisodes(false);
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
    setTrailerMuted(true);
    if (!featuredTitle?.trailerKey || !settings.autoplayHero) return;
    const timer = window.setTimeout(() => setTrailerStarted(true), 2600);
    return () => window.clearTimeout(timer);
  }, [featuredTitle?.id, featuredTitle?.trailerKey, settings.autoplayHero]);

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

  const detailsOpen = Boolean(selectedGenre);
  useLayoutEffect(() => {
    detailsOpenRef.current = detailsOpen;
    if (!detailsOpen) {
      titleOpener.current?.focus({ preventScroll: true });
      titleOpener.current = null;
    }
  }, [detailsOpen]);

  useEffect(() => {
    if (!detailsOpen) return;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // pin the document scroll: nothing can move the page behind the overlay
    const pinScroll = () => window.scrollTo(scrollX, scrollY);
    window.addEventListener("scroll", pinScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", pinScroll);
      document.body.style.overflow = previousOverflow;
      window.scrollTo(scrollX, scrollY);
    };
  }, [detailsOpen]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingTopMovies(true);
    loadTopMovies(controller.signal, "all")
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
    const mobileQuery = window.matchMedia("(max-width: 768px)");
    let controller: AbortController | null = null;
    const syncViewportAndLead = () => {
      setIsMobileViewport(mobileQuery.matches);
      controller?.abort();
      controller = null;
      if (!mobileQuery.matches) {
        setMobileHeroLeadReady(true);
        return;
      }
      setMobileHeroLeadReady(false);
      const requestController = new AbortController();
      controller = requestController;
      loadTitleByImdbId("tt32558705", requestController.signal)
        .then((title) => {
          if (!requestController.signal.aborted) setMobileTopTenLead(title);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!requestController.signal.aborted) setMobileHeroLeadReady(true);
        });
    };
    syncViewportAndLead();
    mobileQuery.addEventListener("change", syncViewportAndLead);
    return () => {
      mobileQuery.removeEventListener("change", syncViewportAndLead);
      controller?.abort();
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
    setLoadingHomepageShelves(true);
    Promise.allSettled([
      loadCurrentUpcomingSeries(controller.signal),
      loadTrendingToday(controller.signal),
      loadNetflixSeries(controller.signal),
      loadHomepageComfortTitles(controller.signal),
    ]).then(([currentUpcoming, trending, netflix, comfort]) => {
      if (controller.signal.aborted) return;
      if (currentUpcoming.status === "fulfilled") setCurrentUpcomingSeries(currentUpcoming.value);
      if (trending.status === "fulfilled") setTrendingTodayTitles(trending.value);
      if (netflix.status === "fulfilled") setNetflixSeriesTitles(netflix.value);
      if (comfort.status === "fulfilled") setHomepageComfortTitles(comfort.value);
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingHomepageShelves(false);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingCatalog(true);
    setError("");
    loadGenreShelves(sortMode, controller.signal)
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
  }, [sortMode]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (activeSection !== "search" || !query) {
      setAccountSearchResults([]);
      setAccountSearchLoading(false);
      setAccountSearchError("");
      return;
    }

    const controller = new AbortController();
    setAccountSearchResults([]);
    setAccountSearchLoading(true);
    setAccountSearchError("");
    const timer = window.setTimeout(() => {
      searchAccountTitles(query, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) setAccountSearchResults(results);
        })
        .catch((reason) => {
          if (!controller.signal.aborted) {
            setAccountSearchResults([]);
            setAccountSearchError(reason instanceof Error ? reason.message : "Search is unavailable right now.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setAccountSearchLoading(false);
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeSection, searchQuery]);

  const clearFeature = useCallback(() => {
    if (titlePageCloseTimer.current !== null) {
      window.clearTimeout(titlePageCloseTimer.current);
      titlePageCloseTimer.current = null;
    }
    setTitlePageClosing(false);
    featureRequest.current?.abort();
    setTrailerStarted(false);
    setTrailerVisible(false);
    setSelectedGenre(null);
    setFeaturedTitle(null);
    setLoadingTitle(false);
    setError("");
  }, []);

  const closeTitlePage = useCallback(() => {
    if (titlePageCloseTimer.current !== null) return;
    setTitlePageClosing(true);
    titlePageCloseTimer.current = window.setTimeout(() => {
      titlePageCloseTimer.current = null;
      clearFeature();
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220);
  }, [clearFeature]);

  useLayoutEffect(() => {
    const dialog = titleDialog.current;
    if (!dialog || !featuredTitle || !selectedGenre) return;
    dialog.showModal();
    dialog.scrollTop = 0;
    return () => dialog.close();
  }, [featuredTitle, selectedGenre, accountHeaderPortalTarget]);

  const openCatalogTitle = useCallback(async (title: AccountTitle, genre: AccountGenreCard) => {
    // The catalog becomes inert before showModal(), so save its original trigger now.
    if (!detailsOpenRef.current && document.activeElement instanceof HTMLElement) {
      titleOpener.current = document.activeElement;
    }
    if (titlePageCloseTimer.current !== null) {
      window.clearTimeout(titlePageCloseTimer.current);
      titlePageCloseTimer.current = null;
    }
    setTitlePageClosing(false);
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
  }, [activeSection]);

  // Leaving a sub-route (My Space, Search) through the top nav should also
  // leave the URL behind, so a refresh doesn't jump you back into it.
  const syncAccountRoute = () => {
    if (typeof window === "undefined") return;
    const path = window.location.pathname;
    if (path.startsWith("/account/") && path !== "/account/" && !path.startsWith("/account/watch")) {
      window.history.replaceState(null, "", "/account/");
    }
  };

  const chooseMedia = (filter: AccountMediaFilter, section: string, nextSort: AccountSortMode = "popular") => {
    setMediaFilter(filter);
    setSortMode(nextSort);
    setActiveSection(section);
    setMobileDockTab(section === "home" ? "home" : "browse");
    clearFeature();
    setSearchOpen(false);
    syncAccountRoute();
  };

  const chooseAnime = () => {
    setMediaFilter("all");
    setSortMode("popular");
    setActiveSection("anime");
    setMobileDockTab("browse");
    clearFeature();
    setSearchOpen(false);
    syncAccountRoute();
  };

  const toggleAccountSearch = () => {
    const opening = !searchOpen;
    setSearchOpen(opening);
    setMobileDockTab(opening ? "search" : "home");
    setSearchQuery("");
  };

  useEffect(() => {
    if (!featuredTitle) {
      setYouMayLike([]);
      return;
    }
    const controller = new AbortController();
    setYouMayLike([]);
    loadRelatedAccountTitles(featuredTitle, controller.signal)
      .then((titles) => {
        if (!controller.signal.aborted) setYouMayLike(titles);
      })
      .catch(() => {
        if (!controller.signal.aborted) setYouMayLike([]);
      });
    return () => controller.abort();
  }, [featuredTitle]);

  const visibleNewReleases = useMemo(
    () => (mediaFilter === "all" ? newReleases : newReleases.filter((title) => title.mediaType === mediaFilter)).slice(0, 10),
    [mediaFilter, newReleases],
  );
  const visibleTopTitles = useMemo(
    () => (mediaFilter === "all" ? topMovies : topMovies.filter((title) => title.mediaType === mediaFilter)).slice(0, 10),
    [mediaFilter, topMovies],
  );
  const visibleMobileTopTitles = useMemo(() => {
    if (!mobileTopTenLead || mediaFilter === "tv" || activeSection === "anime") return visibleTopTitles;
    return [mobileTopTenLead, ...visibleTopTitles.filter((title) => title.id !== mobileTopTenLead.id || title.mediaType !== mobileTopTenLead.mediaType)].slice(0, 10);
  }, [activeSection, mediaFilter, mobileTopTenLead, visibleTopTitles]);
  const homeHeroTitles = useMemo(() => {
    if (activeSection === "anime") {
      return [...(genreShelves.find((shelf) => shelf.genre.id === "anime")?.titles ?? [])]
        .sort((a, b) => b.popularity - a.popularity)
        .slice(0, 20);
    }
    if (activeSection === "latest" && visibleNewReleases.length) return visibleNewReleases;
    return visibleTopTitles;
  }, [activeSection, genreShelves, visibleNewReleases, visibleTopTitles]);
  const homeHeroDisplayTitles = useMemo(() => {
    const eligible = homeHeroTitles.filter(canFeature);
    if (!isMobileViewport || !mobileTopTenLead || !canFeature(mobileTopTenLead) || mediaFilter === "tv" || activeSection === "anime" || activeSection === "latest" || activeSection === "search") return eligible;
    return [mobileTopTenLead, ...eligible.filter((title) => title.id !== mobileTopTenLead.id || title.mediaType !== mobileTopTenLead.mediaType)].slice(0, 10);
  }, [activeSection, homeHeroTitles, isMobileViewport, mediaFilter, mobileTopTenLead]);
  const homeHeroBaseTitle = homeHeroDisplayTitles[homeHeroIndex] ?? homeHeroDisplayTitles[0] ?? null;
  const homeHeroKey = homeHeroBaseTitle ? `${homeHeroBaseTitle.mediaType}:${homeHeroBaseTitle.id}` : "";
  const cachedHomeHeroTitle = homeHeroDetails[homeHeroKey];
  const homeHeroTitle = homeHeroBaseTitle ? cachedHomeHeroTitle ?? homeHeroBaseTitle : null;
  useEffect(() => {
    if (!mobileHeroLeadReady || loadingTopMovies || homeHeroDisplayTitles.length < 2 || homeHeroInitialSelectionMadeRef.current) return;
    homeHeroInitialSelectionMadeRef.current = true;
    const storageKey = "midsnack:home-hero-last-title";
    let previousTitleKey = "";
    try {
      previousTitleKey = window.localStorage.getItem(storageKey)
        || window.localStorage.getItem("midsnack:mobile-home-hero-last-title")
        || "";
    } catch {
      // Continue with a random starting title when browser storage is unavailable.
    }
    const candidates = homeHeroDisplayTitles
      .map((title, index) => ({ index, key: `${title.mediaType}:${title.id}` }))
      .filter((candidate) => candidate.key !== previousTitleKey);
    const choices = candidates.length ? candidates : homeHeroDisplayTitles.map((title, index) => ({ index, key: `${title.mediaType}:${title.id}` }));
    const selected = choices[Math.floor(Math.random() * choices.length)];
    homeHeroInitialTitleKeyRef.current = selected.key;
    homeHeroSkipPersistRef.current = true;
    setHomeHeroIndex(selected.index);
    try {
      window.localStorage.setItem(storageKey, selected.key);
    } catch {
      // The page still gets a randomized title if browser storage is unavailable.
    }
  }, [homeHeroDisplayTitles, isMobileViewport, loadingTopMovies, mobileHeroLeadReady]);

  useEffect(() => {
    if (homeHeroSkipPersistRef.current) {
      homeHeroSkipPersistRef.current = false;
      return;
    }
    if (!homeHeroInitialSelectionMadeRef.current || !homeHeroKey) return;
    try {
      window.localStorage.setItem("midsnack:home-hero-last-title", homeHeroKey);
    } catch {
      // Keep the hero functional when browser storage is unavailable.
    }
  }, [homeHeroKey]);

  useEffect(() => {
    // freeze the ambient glow while a details overlay is open: a color computed
    // during the session must never be applied afterwards (no repaint at close)
    if (selectedGenre) return;
    const artworkUrl = homeHeroTitle?.backdropUrl ?? homeHeroTitle?.posterUrl;
    if (!homeHeroKey) return;
    if (homeHeroInitialTitleKeyRef.current && !homeHeroInitialColorReadyRef.current) {
      if (homeHeroKey !== homeHeroInitialTitleKeyRef.current) return;
      homeHeroInitialColorReadyRef.current = true;
    }
    const titleChanged = homeHeroAmbientTitleKeyRef.current !== homeHeroKey;
    if (titleChanged) {
      let previousHue = homeHeroAmbientHueRef.current;
      if (previousHue === null) {
        try {
          const savedHueValue = window.localStorage.getItem("midsnack:home-hero-last-hue")
            ?? window.localStorage.getItem("midsnack:mobile-home-hero-last-hue");
          const savedHue = savedHueValue === null ? null : Number(savedHueValue);
          previousHue = savedHue !== null && Number.isFinite(savedHue) ? savedHue : null;
        } catch {
          previousHue = null;
        }
      }
      homeHeroPreviousHueRef.current = previousHue;
      homeHeroAmbientTitleKeyRef.current = homeHeroKey;
      const fallbackHue = keepHeroHueDistinct(heroHueForTitle(homeHeroKey), previousHue);
      homeHeroAmbientHueRef.current = fallbackHue;
      setHomeHeroAmbientRgb(heroRgbFromHue(fallbackHue));
      try {
        window.localStorage.setItem("midsnack:home-hero-last-hue", String(fallbackHue));
      } catch {
        // The title-based color still updates when browser storage is unavailable.
      }
    }
    if (!artworkUrl) return;
    const previousTitleHue = homeHeroPreviousHueRef.current;
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const hueBins = Array.from({ length: 12 }, () => ({ weight: 0, red: 0, green: 0, blue: 0 }));
        for (let offset = 0; offset < pixels.length; offset += 4) {
          const red = pixels[offset];
          const green = pixels[offset + 1];
          const blue = pixels[offset + 2];
          const high = Math.max(red, green, blue);
          const low = Math.min(red, green, blue);
          const saturation = high === 0 ? 0 : (high - low) / high;
          if (high < 42 || high > 225 || saturation < 0.28) continue;
          const delta = high - low;
          let hue = 0;
          if (delta > 0) {
            if (high === red) hue = ((green - blue) / delta) % 6;
            else if (high === green) hue = (blue - red) / delta + 2;
            else hue = (red - green) / delta + 4;
            hue = (hue * 60 + 360) % 360;
          }
          const bin = hueBins[Math.floor(hue / 30) % hueBins.length];
          const weight = saturation * (0.5 + high / 255);
          bin.weight += weight;
          bin.red += red * weight;
          bin.green += green * weight;
          bin.blue += blue * weight;
        }
        const orderedHues = hueBins
          .map((bin, index) => ({ bin, hue: index * 30 + 15 }))
          .sort((left, right) => right.bin.weight - left.bin.weight);
        const dominant = orderedHues.find((entry) => entry.bin.weight > 0 && (previousTitleHue === null || Math.min(Math.abs(entry.hue - previousTitleHue), 360 - Math.abs(entry.hue - previousTitleHue)) >= 54));
        if (!dominant) return;
        const sampledHue = keepHeroHueDistinct(dominant.hue, previousTitleHue);
        const sampledRgb = heroRgbFromHue(sampledHue);
        if (!cancelled) {
          homeHeroAmbientHueRef.current = sampledHue;
          setHomeHeroAmbientRgb(sampledRgb);
          try {
            window.localStorage.setItem("midsnack:home-hero-last-hue", String(sampledHue));
          } catch {
            // Keep the current artwork-matched color without persistent storage.
          }
        }
      } catch {
        // Some remote art hosts block canvas sampling; keep the last usable color.
      }
    };
    image.src = artworkUrl;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, [homeHeroKey, homeHeroTitle?.backdropUrl, homeHeroTitle?.posterUrl, isMobileViewport]);
  const homeHeroMetaItems = homeHeroTitle ? [
    ...(homeHeroTitle.genres.slice(0, 3).length ? homeHeroTitle.genres.slice(0, 3) : [homeHeroTitle.mediaType === "tv" ? "Series" : "Film"]),
    homeHeroTitle.year || "New",
    ...(homeHeroTitle.mediaType === "tv" && homeHeroTitle.seasons?.length
      ? [`${homeHeroTitle.seasons.length} ${homeHeroTitle.seasons.length === 1 ? "Season" : "Seasons"}`]
      : []),
  ] : [];
  const handleHomeHeroTouchStart = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    if (!isMobileViewport || event.touches.length !== 1) {
      homeHeroTouchStartRef.current = null;
      return;
    }
    homeHeroTouchStartRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }, [isMobileViewport]);
  const handleHomeHeroTouchEnd = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    const start = homeHeroTouchStartRef.current;
    homeHeroTouchStartRef.current = null;
    if (!isMobileViewport || !start || homeHeroDisplayTitles.length < 2) return;
    const end = event.changedTouches[0];
    if (!end) return;
    const deltaX = end.clientX - start.x;
    const deltaY = end.clientY - start.y;
    if (Math.abs(deltaX) < 44 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;

    ignoreHomeHeroClickRef.current = true;
    window.setTimeout(() => { ignoreHomeHeroClickRef.current = false; }, 700);
    homeHeroGenerationRef.current += 1;
    try {
      homeTrailerPlayerRef.current?.destroy();
    } catch {
      // A mobile swipe can race with trailer teardown after a viewport resize.
    }
    homeTrailerPlayerRef.current = null;
    setHomeTrailerStarted(false);
    setHomeTrailerReady(false);
    setHomeHeroIndex((index) => (index + (deltaX < 0 ? 1 : -1) + homeHeroDisplayTitles.length) % homeHeroDisplayTitles.length);
  }, [homeHeroDisplayTitles.length, isMobileViewport]);
  const handleHomeHeroTouchCancel = useCallback(() => { homeHeroTouchStartRef.current = null; }, []);
  const handleHomeHeroClickCapture = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (!ignoreHomeHeroClickRef.current) return;
    ignoreHomeHeroClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);
  const homepageShelves = useMemo(() => {
    const byGenre = new Map(genreShelves.map((shelf) => [shelf.genre.id, shelf.titles]));
    const uniqueTitles = (titles: AccountTitle[]) => Array.from(
      new Map(titles.map((title) => [`${title.mediaType}:${title.id}`, title])).values(),
    );
    const allTitles = uniqueTitles([
      ...topMovies,
      ...trendingTodayTitles,
      ...newReleases,
      ...currentUpcomingSeries,
      ...netflixSeriesTitles,
      ...homepageComfortTitles.comedy,
      ...homepageComfortTitles.family,
      ...genreShelves.flatMap((shelf) => shelf.titles),
    ]);
    const awardRank = (titles: AccountTitle[]) => [...titles]
      .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
    const currentAndUpcomingTv = currentUpcomingSeries.filter((title) => title.mediaType === "tv");
    const firstEpisodePicks = topMovies.filter((title) => title.mediaType === "tv");
    const familyAndComedy = uniqueTitles([...homepageComfortTitles.family, ...homepageComfortTitles.comedy]);
    return [
      { id: "current-upcoming-tv", heading: "Current & upcoming TV Shows", titles: currentAndUpcomingTv },
      { id: "first-episodes", heading: "First Episodes you can't miss", titles: firstEpisodePicks },
      { id: "top-ten", heading: "Top 10 on MidSnack", titles: visibleMobileTopTitles.slice(0, 10) },
      { id: "trending-today", heading: "Trending Today", titles: trendingTodayTitles },
      { id: "crime-series", heading: "Crime Series", titles: (byGenre.get("crime") ?? []).filter((title) => title.mediaType === "tv") },
      { id: "intense-thrills", heading: "Intense Thrills", titles: byGenre.get("thriller") ?? [] },
      { id: "chill-relax", heading: "Chill & Relax", titles: familyAndComedy },
      { id: "action-packed", heading: "Action Packed", titles: byGenre.get("action") ?? [] },
      { id: "heartwarming", heading: "Heartwarming", titles: homepageComfortTitles.family },
      { id: "netflix-series", heading: "Netflix Series", titles: netflixSeriesTitles },
      { id: "comedy", heading: "Comedy", titles: homepageComfortTitles.comedy },
      { id: "sci-fi", heading: "Sci-Fi", titles: byGenre.get("fantasy") ?? [] },
      { id: "drama", heading: "Drama", titles: byGenre.get("drama") ?? [] },
      { id: "animation", heading: "Animation", titles: byGenre.get("anime") ?? [] },
      { id: "award-movies", heading: "Award-Worthy Movies", titles: awardRank(allTitles.filter((title) => title.mediaType === "movie")) },
      { id: "award-tv", heading: "Award-Worthy TV Shows", titles: awardRank(allTitles.filter((title) => title.mediaType === "tv")) },
    ];
  }, [currentUpcomingSeries, genreShelves, homepageComfortTitles, netflixSeriesTitles, newReleases, topMovies, trendingTodayTitles, visibleMobileTopTitles]);

  const visibleHomepageShelves = useMemo(() => {
    const animeTitles = [...(genreShelves.find((shelf) => shelf.genre.id === "anime")?.titles ?? [])]
      .sort((a, b) => b.popularity - a.popularity);
    const animeKeys = new Set(animeTitles.map((title) => `${title.mediaType}:${title.id}`));
    const allCandidateTitles = Array.from(new Map(
      homepageShelves.flatMap((shelf) => shelf.titles).map((title) => [`${title.mediaType}:${title.id}`, title]),
    ).values());
    const popularityPool = [...allCandidateTitles].sort((a, b) => b.popularity - a.popularity);
    const popularKeys = new Set([
      ...trendingTodayTitles,
      ...newReleases,
      ...topMovies,
      ...currentUpcomingSeries,
    ].map((title) => `${title.mediaType}:${title.id}`));
    const requestedMediaType = activeSection === "tv" ? "tv" : activeSection === "movies" ? "movie" : null;
    const fallbackPool = activeSection === "anime"
      ? animeTitles
      : activeSection === "latest"
        ? popularityPool
        : allCandidateTitles.filter((title) => !requestedMediaType || title.mediaType === requestedMediaType);

    const seen = new Set<string>();
    const rows = homepageShelves
      .map((shelf) => {
        const titles: AccountTitle[] = [];
        const primaryTitles = activeSection === "anime" && (shelf.id === "top-ten" || shelf.id === "trending-today")
          ? animeTitles
          : activeSection === "latest"
            ? shelf.titles.filter((title) => popularKeys.has(`${title.mediaType}:${title.id}`))
            : shelf.titles;
        for (const title of [...primaryTitles, ...fallbackPool]) {
          if (titles.length >= 10) break;
          const key = `${title.mediaType}:${title.id}`;
          if (seen.has(key)) continue;
          if (requestedMediaType && title.mediaType !== requestedMediaType) continue;
          if (activeSection === "anime" && !animeKeys.has(key)) continue;
          seen.add(key);
          titles.push(title);
        }
        return { ...shelf, titles };
      });
    if (activeSection === "home" && holidayMovies.length) {
      rows.splice(Math.floor(rows.length / 2), 0, {
        id: "holiday", heading: "Countdown to Midnight", titles: holidayMovies,
      });
    }
    return rows;
  }, [activeSection, holidayMovies, currentUpcomingSeries, genreShelves, homepageShelves, newReleases, topMovies, trendingTodayTitles]);

  useEffect(() => {
    if (!genreShelves.length) return;
    const timer = window.setTimeout(() => {
      genreShelves.forEach((shelf) => {
        for (const mediaType of ["movie", "tv"] as const) {
          const url = shelf.spotlights[mediaType]?.backdropUrl;
          if (!url || url === shelf.spotlight?.backdropUrl) continue;
          const image = new Image();
          image.decoding = "async";
          image.fetchPriority = "low";
          image.src = url;
        }
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [genreShelves]);

  const cardGenre = (genre: AccountGenreCard) => genre;
  const ambientStyle = {
    "--home-hero-ambient-rgb": homeHeroAmbientRgb,
  } as CSSProperties;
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

  const homeHeroWishlistMovie = useMemo(() => homeHeroTitle ? asMovie(homeHeroTitle) : null, [homeHeroTitle]);
  const hover = useTitleHover();

  useEffect(() => {
    setHomeHeroIndex(0);
  }, [activeSection, mediaFilter]);

  useEffect(() => {
    setHomeTrailerStarted(false);
    setHomeTrailerReady(false);
    if (!homeHeroBaseTitle || activeSection === "search") return;
    const mobileHero = window.matchMedia("(max-width: 768px)").matches;

    let cancelled = false;
    let startTimer: number | null = null;
    if (cachedHomeHeroTitle) {
      if (settings.autoplayHero && cachedHomeHeroTitle.trailerKey && !mobileHero) {
        startTimer = window.setTimeout(() => {
          if (!cancelled) setHomeTrailerStarted(true);
        }, 2400);
      }
      return () => {
        cancelled = true;
        if (startTimer !== null) window.clearTimeout(startTimer);
      };
    }

    const controller = new AbortController();
    loadTitleDetails(homeHeroBaseTitle, controller.signal)
      .then((details) => {
        if (!controller.signal.aborted) setHomeHeroDetails((current) => ({ ...current, [homeHeroKey]: details }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      controller.abort();
      if (startTimer !== null) window.clearTimeout(startTimer);
    };
  }, [activeSection, cachedHomeHeroTitle, homeHeroBaseTitle, homeHeroKey, settings.autoplayHero]);

  useEffect(() => {
    const trailerKey = homeHeroTitle?.trailerKey;
    if (window.matchMedia("(max-width: 768px)").matches || !homeTrailerStarted || !trailerKey || !homeTrailerHostRef.current || activeSection === "search" || selectedGenre) return;
    let cancelled = false;
    const generation = homeHeroGenerationRef.current;
    loadAccountYouTubeApi()
      .then((youtube) => {
        const host = homeTrailerHostRef.current;
        if (cancelled || generation !== homeHeroGenerationRef.current || !host) return;
        const advance = () => {
          if (cancelled || generation !== homeHeroGenerationRef.current) return;
          if (detailsOpenRef.current) return;
          homeHeroGenerationRef.current += 1;
          setHomeHeroIndex((index) => (index + 1) % Math.max(1, homeHeroDisplayTitles.length));
        };
        try {
          const player = new youtube.Player(host, {
            host: "https://www.youtube-nocookie.com",
            videoId: trailerKey,
            playerVars: {
              autoplay: 1,
              controls: 0,
              disablekb: 1,
              enablejsapi: 1,
              iv_load_policy: 3,
              modestbranding: 1,
              mute: 1,
              origin: window.location.origin,
              playsinline: 1,
              rel: 0,
            },
            events: {
              onReady: (event) => {
                if (cancelled || generation !== homeHeroGenerationRef.current) return;
                if (homeTrailerMutedRef.current) event.target.mute();
                else event.target.unMute();
                event.target.playVideo();
                setHomeTrailerReady(true);
              },
              onStateChange: (event) => {
                if (event.data === youtube.PlayerState.ENDED) advance();
              },
              onError: advance,
            },
          });
          homeTrailerPlayerRef.current = player;
        } catch {
          setHomeTrailerReady(false);
        }
      })
      .catch(() => {
        if (!cancelled && generation === homeHeroGenerationRef.current) setHomeTrailerReady(false);
      });

    return () => {
      cancelled = true;
      try {
        homeTrailerPlayerRef.current?.destroy();
      } catch {
        // Ignore teardown errors from an iframe that has not finished initializing.
      }
      homeTrailerPlayerRef.current = null;
      setHomeTrailerReady(false);
    };
  }, [activeSection, homeHeroDisplayTitles.length, homeHeroIndex, homeHeroTitle?.trailerKey, homeTrailerStarted, selectedGenre]);

  useEffect(() => {
    const mobileHeroQuery = window.matchMedia("(max-width: 768px)");
    const stopMobileTrailer = () => {
      if (!mobileHeroQuery.matches) return;
      homeHeroGenerationRef.current += 1;
      try {
        homeTrailerPlayerRef.current?.destroy();
      } catch {
        // The trailer may already be tearing down during a viewport change.
      }
      homeTrailerPlayerRef.current = null;
      setHomeTrailerStarted(false);
      setHomeTrailerReady(false);
    };
    stopMobileTrailer();
    mobileHeroQuery.addEventListener("change", stopMobileTrailer);
    return () => mobileHeroQuery.removeEventListener("change", stopMobileTrailer);
  }, []);

  useEffect(() => {
    if (!isMobileViewport || activeSection === "search" || selectedGenre || homeHeroDisplayTitles.length < 2) return;
    const timer = window.setInterval(() => {
      setHomeHeroIndex((index) => (index + 1) % homeHeroDisplayTitles.length);
    }, settings.heroInterval * 1000);
    return () => window.clearInterval(timer);
  }, [activeSection, homeHeroDisplayTitles.length, homeHeroIndex, isMobileViewport, mediaFilter, selectedGenre, settings.heroInterval]);

  const preview = hover.preview;
  const movie = preview?.movie;
  const backdrop = preview?.details?.backdropPath ?? movie?.backdrop_path;
  const artwork = backdrop?.startsWith("/") ? `https://image.tmdb.org/t/p/w780${backdrop}` : backdrop;
  const openPreview = () => {
    hover.dismiss();
    preview?.source.querySelector<HTMLElement>("button, a")?.click();
  };
  const expanded = preview && movie ? (
        <>
          <div className={styles.previewArt}>
            {artwork && <SmartPoster primaryUrl={artwork} fallbackUrl={libraryPoster(movie)} title={movie.title} priority />}
            {settings.autoplayHero && preview.details?.trailerKey && <HoverTrailer video={preview.details.trailerKey} />}
            <strong>{preview.details?.titleLogoUrl
              ? <img className={styles.previewLogo} src={preview.details.titleLogoUrl} alt={movie.title} />
              : movie.title}</strong>
          </div>
          <div className={styles.previewBody}>
            <div className={styles.previewActions}>
              {isUpcoming({ releaseDate: preview.details?.releaseDate || movie.release_date }) ? <b>Coming soon</b> :
                <Link href={libraryWatchHref(movie)} aria-label={`Play ${movie.title}`} title="Play" onClick={hover.dismiss}>
                  <svg viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M6 3v18l15-9z" /></svg>
                </Link>}
              {!preview.library ? <WishlistButton movie={movie} className={styles.previewList} icon="plus" label="My List" /> : null}
              {preview.library ? <button type="button" title="Remove from row" aria-label={preview.library === "continue" ? "Remove from Continue Watching" : "Remove from My List"} onClick={() => {
                hover.dismiss();
                if (preview.library === "continue") removeLibraryEntry("continue", String(movie.id));
                else removeLibraryEntry("wishlist", `${movie.media_type ?? "movie"}:${movie.tmdb_id ?? movie.id}`);
              }}><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button> :
              <button type="button" title="More details" aria-label="More details" onClick={openPreview}>
                <svg viewBox="0 0 24 24"><path d="m5 9 7 7 7-7" /></svg>
              </button>}
            </div>
            <div className={styles.previewMeta}>
              {movie.vote_average > 0 && <b>★ {movie.vote_average.toFixed(1)}</b>}
              <span>{movie.release_date?.slice(0, 4)}</span>
              <span>{movie.media_type === "tv" ? "Series" : "Movie"}</span>
              {movie.season_number && <span>S{movie.season_number} E{movie.episode_number}</span>}
            </div>
            {!!preview.details?.genres.length && <p className={styles.previewGenres}>{preview.details.genres.join(" • ")}</p>}
            <p>{preview.details?.overview || movie.overview}</p>
          </div>
        </>) : null;


  return (
    <main className={`${styles.accountBackdrop} ${activeSection !== "search" ? styles.accountBackdropHome : ""} ${activeSection === "search" ? styles.accountBackdropSearch : ""}`} style={ambientStyle}>


      <div className={`${styles.appFrame} ${styles.accountLanding} ${activeSection !== "search" ? styles.appFrameHome : ""}`}>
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
            <Link href="/account/my-space/" className={styles.sideLink}>MY LIST</Link>
          </nav>
        </aside>

        <div className={`${styles.appMain} ${styles.appMainHome}`}>
          {accountHeaderPortalTarget ? createPortal(
            <div className={`${styles.accountHeaderPortalScope} ${styles.accountLanding} ${styles.appFrameHome}`}>
              <header className={`${styles.topbar} ${styles.homeTopbar} ${accountHeaderScrolled ? styles.homeTopbarScrolled : ""}`}>
                <button
                  type="button"
                  className={styles.mobileMenuButton}
                  aria-label={mobileNavOpen ? "Hide navigation" : "Show navigation"}
                  aria-expanded={mobileNavOpen}
                  aria-controls="account-mobile-navigation"
                  onClick={() => setMobileNavOpen((open) => !open)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
                </button>
                <Link href="/account/" className={`${styles.brand} ${styles.homeBrand}`} aria-label="MidSnack home" onClick={() => { clearFeature(); chooseMedia("all", "home"); }}>
                  <img src="/account/midsnack-logo.png" alt="MidSnack" />
                </Link>
                <nav className={styles.accountHeaderNav} aria-label="Main navigation">
                  <button type="button" className={activeSection === "home" ? styles.accountNavActive : ""} onClick={() => { chooseMedia("all", "home"); setSearchQuery(""); }}>Home</button>
                  <button type="button" className={activeSection === "tv" ? styles.accountNavActive : ""} onClick={() => chooseMedia("tv", "tv")}>Shows</button>
                  <button type="button" className={activeSection === "movies" ? styles.accountNavActive : ""} onClick={() => chooseMedia("movie", "movies")}>Movies</button>
                  <button type="button" className={activeSection === "anime" ? styles.accountNavActive : ""} onClick={chooseAnime}>Anime</button>
                  <button type="button" className={activeSection === "latest" ? styles.accountNavActive : ""} onClick={() => chooseMedia("all", "latest", "latest")}>New &amp; Popular</button>
                  <Link href="/account/my-space/" className={activeSection === "my-space" ? styles.accountNavActive : ""}>My Space</Link>
                </nav>
                <div className={styles.accountHeaderActions}>
                  <div
                    ref={desktopSearchExpanderRef}
                    className={`${styles.desktopSearchExpander} ${searchOpen ? styles.desktopSearchExpanderOpen : ""}`}
                    onBlurCapture={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                      if (accountSearchResultsRef.current?.contains(event.relatedTarget as Node | null)) return;
                      setSearchOpen(false);
                      setSearchQuery("");
                      setActiveSection((section) => section === "search" ? "home" : section);
                    }}
                  >
                    {searchOpen ? (
                      <form className={styles.headerSearchForm} action="/account/search/" method="get" role="search">
                        <input
                          className={styles.headerSearchInput}
                        ref={headerSearchInputRef}
                          name="q"
                          value={searchQuery}
                          onChange={(event) => setSearchQuery(event.target.value)}
                          placeholder="Search titles..."
                          aria-label="Search titles"
                        />
                      </form>
                    ) : null}
                    <button type="button" className={`${styles.headerIconButton} ${styles.desktopSearchItem}`} onClick={toggleAccountSearch} aria-label={searchOpen ? "Close search" : "Search"}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.1 4.1" /></svg>
                    </button>
                  </div>
                  <FriendsPanel />
                  <AccountSettingsPanel viewer={viewer} library={library} onLibraryChange={setLibrary} />
                </div>
              </header>
              <dialog ref={browseSheet} className={styles.browseSheet} aria-label="Browse"
                onClick={event => { if (event.target === browseSheet.current) browseSheet.current.close(); }}>
                <div>
                  <header><strong>Browse</strong><button type="button" aria-label="Close browse" onClick={() => browseSheet.current?.close()}>×</button></header>
                  {([
                    ["My List", "my-space", "my-space-list"],
                    ["Continue Watching", "my-space", "my-space-continue"],
                    ["Movies", "movies"], ["Shows", "tv"], ["Anime", "anime"], ["New & Popular", "latest"],
                  ] as const).map(([label, section, target]) => (
                    <button type="button" key={label} onClick={() => {
                      browseSheet.current?.close();
                      setSearchQuery("");
                      if (section === "anime") chooseAnime();
                      else chooseMedia(section === "movies" ? "movie" : section === "tv" ? "tv" : "all", section, section === "latest" ? "latest" : "popular");
                      window.requestAnimationFrame(() => {
                        if (target) document.getElementById(target)?.closest("section")?.scrollIntoView({ block: "start" });
                        else window.scrollTo(0, 0);
                      });
                    }}>{label}<span aria-hidden="true">›</span></button>
                  ))}
                </div>
              </dialog>
              <nav className={`${styles.mobileBottomDock} ${searchOpen ? styles.mobileBottomDockSearchOpen : ""}`} aria-label="Quick navigation">
                <button type="button" className={`${mobileDockTab === "home" ? styles.mobileDockActive : ""} ${searchOpen ? styles.mobileDockItemCollapsed : ""}`} onClick={() => {
                  chooseMedia("all", "home");
                  setSearchQuery("");
                  window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
                }} aria-label="Home" aria-current={mobileDockTab === "home" ? "page" : undefined} aria-hidden={searchOpen} tabIndex={searchOpen ? -1 : undefined}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z" /></svg>
                  <span>Home</span>
                </button>
                <button type="button" className={`${mobileDockTab === "browse" ? styles.mobileDockActive : ""} ${searchOpen ? styles.mobileDockItemCollapsed : ""}`} onClick={() => browseSheet.current?.showModal()} aria-label="Browse categories" aria-haspopup="dialog" aria-hidden={searchOpen} tabIndex={searchOpen ? -1 : undefined}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.4" /><rect x="14" y="3" width="7" height="7" rx="1.4" /><rect x="3" y="14" width="7" height="7" rx="1.4" /><rect x="14" y="14" width="7" height="7" rx="1.4" /></svg>
                  <span>Browse</span>
                </button>
                <button type="button" className={`${mobileDockTab === "search" ? styles.mobileDockActive : ""} ${searchOpen ? styles.mobileDockItemCollapsed : ""}`} onClick={() => toggleAccountSearch()} aria-label="Search" aria-current={mobileDockTab === "search" ? "page" : undefined} aria-hidden={searchOpen} tabIndex={searchOpen ? -1 : undefined}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.1 4.1" /></svg>
                  <span>Search</span>
                </button>
                <form ref={mobileDockSearchFormRef} className={`${styles.mobileDockSearchForm} ${searchOpen ? styles.mobileDockSearchFormOpen : ""}`} action="/account/search/" method="get" role="search" aria-hidden={!searchOpen}>
                  <button type="button" className={styles.mobileDockSearchBack} onClick={() => toggleAccountSearch()} aria-label="Close search" tabIndex={searchOpen ? undefined : -1}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                  <input
                    ref={mobileDockSearchInputRef}
                    name="q"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search titles..."
                    aria-label="Search titles"
                    tabIndex={searchOpen ? undefined : -1}
                  />
                  <button type="submit" className={styles.mobileDockSearchSubmit} aria-label="Submit search" tabIndex={searchOpen ? undefined : -1}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.1 4.1" /></svg>
                  </button>
                </form>
              </nav>
            </div>, accountHeaderPortalTarget
          ) : null}

          {!selectedGenre ? (
            <nav id="account-mobile-navigation" className={`${styles.mobileNav} ${mobileNavOpen ? styles.mobileNavOpen : ""}`} aria-label="Account sections">
              <button type="button" className={activeSection === "home" ? styles.mobileNavActive : ""} onClick={() => { chooseMedia("all", "home"); setSearchQuery(""); }}>Home</button>
              <button type="button" className={activeSection === "tv" ? styles.mobileNavActive : ""} onClick={() => chooseMedia("tv", "tv")}>Shows</button>
              <button type="button" className={activeSection === "movies" ? styles.mobileNavActive : ""} onClick={() => chooseMedia("movie", "movies")}>Movies</button>
              <button type="button" className={activeSection === "anime" ? styles.mobileNavActive : ""} onClick={chooseAnime}>Anime</button>
              <button type="button" className={activeSection === "latest" ? styles.mobileNavActive : ""} onClick={() => chooseMedia("all", "latest", "latest")}><span className={styles.mobileNavDesktopLabel}>New &amp; Popular</span><span className={styles.mobileNavCompactLabel}>New &amp; Hot</span></button>
              <Link href="/account/my-space/" className={styles.mobileNavLink}>My Space</Link>
            </nav>
          ) : null}

          {selectedGenre && featuredTitle && accountHeaderPortalTarget ? createPortal(
            <dialog ref={titleDialog} aria-label={featuredTitle.title}
              className={heroStyles.dialog} data-closing={titlePageClosing}
              onCancel={event => { event.preventDefault(); closeTitlePage(); }}
              onClick={event => { if (event.target === event.currentTarget) closeTitlePage(); }}>
            <div className={styles.titlePage}>
              <button
                type="button"
                className={styles.titleBackButton}
                aria-label="Back to browsing"
                onClick={closeTitlePage}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5 8 12l7.5 7.5" /></svg>
              </button>
              <div
                className={heroStyles.detailsShell}
                onPointerMove={handleHeroPointerMove}
                onFocusCapture={handleHeroFocus}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) scheduleHeroIdleTimer();
                }}
              >
              <div
                className={heroStyles.hero}
                ref={heroViewportRef}
                style={featuredTitle.backdropUrl ? { backgroundImage: `url("${featuredTitle.backdropUrl}")` } : undefined}
              >
                {featuredTitle.trailerKey && TRAILER_KEY_RE.test(featuredTitle.trailerKey) && trailerStarted ? (
                  <iframe
                    ref={trailerFrameRef}
                    className={`${heroStyles.trailerFrame} ${trailerVisible ? heroStyles.trailerVisible : ""}`}
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(featuredTitle.trailerKey)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(featuredTitle.trailerKey)}&playsinline=1&rel=0&modestbranding=1&showinfo=0&iv_load_policy=3&cc_load_policy=0&disablekb=1&enablejsapi=1`}
                    title={`${featuredTitle.title} trailer`}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    onLoad={event => {
                      const frame = event.currentTarget;
                      window.setTimeout(() => {
                        if (trailerFrameRef.current === frame) setTrailerVisible(true);
                      }, 1600);
                    }}
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
                <div className={heroStyles.heroContent}>
                  <section className={`${heroStyles.movieCopy} ${heroCompact ? heroStyles.compactCopy : ""}`} aria-label={`${featuredTitle.title} details`}>
                    <div className={heroStyles.heroMain}>
                    <div className={heroStyles.titleLockup} ref={titleLockupRef}>
                      {featuredTitle.titleLogoUrl ? <img className={heroStyles.movieTitleLogo} src={featuredTitle.titleLogoUrl} alt={featuredTitle.title} /> : <h1>{featuredTitle.title}</h1>}
                    </div>
                    <div className={heroStyles.titleRule} aria-hidden="true" />
                    </div>
                    <div className={heroStyles.heroActionArea}>
                    <div className={heroStyles.heroButtons} ref={heroButtonsRef}>
                      {isUpcoming(featuredTitle) ? (
                        <span className={`${heroStyles.playButton} ${heroStyles.comingSoonButton}`} aria-disabled="true" aria-label={`${featuredTitle.title} is coming soon`}>
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2v3M17 2v3M3.5 9h17M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                          Coming Soon
                        </span>
                      ) : (
                        <Link href={watchHref(featuredTitle)} className={heroStyles.playButton} aria-label={`Play ${featuredTitle.title}`}>
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4L19 12 7 4.8Z" /></svg>
                          Play
                        </Link>
                      )}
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
                          className={heroStyles.episodesButton} title="Episodes" aria-label="Episodes"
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
                      {featuredTitle.trailerKey && (
                        <button type="button" className={heroStyles.sound}
                          aria-label={!trailerStarted ? "Play trailer" : trailerMuted ? "Unmute trailer" : "Mute trailer"}
                          onClick={() => {
                            if (!trailerStarted) { setTrailerStarted(true); return; }
                            trailerFrameRef.current?.contentWindow?.postMessage(JSON.stringify({
                              event:"command", func:trailerMuted ? "unMute" : "mute", args:[]
                            }), "https://www.youtube-nocookie.com");
                            setTrailerMuted(!trailerMuted);
                          }}>
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d={!trailerStarted ? "M6 3v18l14-9z" : "M3 9h4l5-5v16l-5-5H3z"}/>
                            {trailerStarted && <path d={trailerMuted ? "m16 9 6 6m0-6-6 6" : "M16 8q4 4 0 8M19 5q7 7 0 14"}/>}
                          </svg>
                        </button>
                      )}
                    </div>
                    </div>
                  </section>
                </div>
              </div>

              <div className={heroStyles.synopsis}>
                <div className={heroStyles.movieSummary}>
                  <div className={heroStyles.movieMeta} aria-label="Title information">
                    {featuredTitle.year ? <span>{featuredTitle.year}</span> : null}
                    {featuredTitle.contentRating ? <span className={heroStyles.rating}>{featuredTitle.contentRating}</span> : null}
                    {featuredTitle.mediaType === "tv" && featuredTitle.seasons?.length ? (
                      <span>{featuredTitle.seasons.length} {featuredTitle.seasons.length === 1 ? "Season" : "Seasons"}</span>
                    ) : featuredTitle.runtimeMinutes ? (
                      <span>{Math.floor(featuredTitle.runtimeMinutes / 60)}h {String(featuredTitle.runtimeMinutes % 60).padStart(2, "0")}m</span>
                    ) : null}
                    {featuredTitle.rating > 0 && <span>★ {featuredTitle.rating.toFixed(1)}</span>}
                  </div>
                  {featuredTitle.overview ? isMobileViewport ? <MobileOverview key={featuredTitle.id} text={featuredTitle.overview} /> : <p className={heroStyles.movieOverview}>{featuredTitle.overview}</p> : null}
                </div>
                <div className={heroStyles.facts}>
                  {featuredTitle.cast.length > 0 && <p><span>Cast: </span>{featuredTitle.cast.slice(0,3).map(person=>person.name).join(", ")}
                    {featuredTitle.cast.length > 3 && <button onClick={()=>document.getElementById("title-cast")?.scrollIntoView({block:"start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"})}>, more</button>}</p>}
                  {!!featuredTitle.genres.length && <p><span>Genres: </span>{featuredTitle.genres.join(", ")}</p>}
                  {featuredTitle.director && <p><span>{featuredTitle.mediaType==="tv"?"Creators":"Director"}: </span>{featuredTitle.director}</p>}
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
                    <h2 id="account-series-episodes-title">Episodes</h2>
                    {featuredTitle.seasons?.length ? (
                      <details className={styles.episodesSeasonPicker}>
                        <summary aria-label="Choose season">
                          <span>{featuredTitle.seasons.find((season) => season.seasonNumber === episodeSeason)?.name ?? `Season ${episodeSeason ?? 1}`}</span>
                          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
                        </summary>
                        <div className={styles.episodesSeasonMenu}>
                          {featuredTitle.seasons.map((season) => (
                            <button
                              type="button"
                              className={season.seasonNumber === episodeSeason ? styles.episodesSeasonActive : ""}
                              aria-current={season.seasonNumber === episodeSeason ? "true" : undefined}
                              key={season.id}
                              onClick={(event) => {
                                setEpisodeSeason(season.seasonNumber);
                                const picker = event.currentTarget.closest("details");
                                if (picker) picker.open = false;
                              }}
                            >
                              {season.name}
                            </button>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </header>
                  <div className={styles.episodesList} aria-busy={loadingEpisodes}>
                    {loadingEpisodes ? <p className={styles.episodesMessage}>Loading episodes…</p> : null}
                    {!loadingEpisodes && episodeError ? <p className={styles.episodesMessage}>{episodeError}</p> : null}
                    {!loadingEpisodes && !episodeError && episodes.length === 0 ? <p className={styles.episodesMessage}>No episodes are available for this season.</p> : null}
                    {!loadingEpisodes && !episodeError ? episodes.slice(0, allEpisodes ? episodes.length : 10).map((episode) => (
                      <Link
                        className={styles.episodeCard}
                        href={watchHref(featuredTitle, episodeSeason ?? 1, episode.episodeNumber)}
                        key={episode.id}
                        aria-label={`Play season ${episodeSeason ?? 1}, episode ${episode.episodeNumber}: ${episode.name}`}
                      >
                        <span className={styles.episodeNumber}>{episode.episodeNumber}</span>
                        <span className={styles.episodeThumb}>
                          {episode.stillUrl ? (
                            <img className={styles.episodeStill} src={episode.stillUrl} alt="" loading="lazy" decoding="async" />
                          ) : (
                            <span className={styles.episodeStillFallback} />
                          )}
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7Z" /></svg>
                        </span>
                        <span className={styles.episodeDetails}>
                          <strong><span className={styles.mobileEpisodeNumber}>{episode.episodeNumber}. </span>{episode.name}</strong>
                          {!!episode.runtime && <span className={styles.episodeDuration}>{episode.runtime}m</span>}
                        </span>
                        {episode.overview && <span className={styles.episodeOverview}>{episode.overview}</span>}
                      </Link>
                    )) : null}
                  </div>
                  {!loadingEpisodes && episodes.length > 10 && <button className={heroStyles.more} aria-expanded={allEpisodes} onClick={()=>setAllEpisodes(!allEpisodes)}>
                    {allEpisodes ? "Show fewer episodes" : `Show all ${episodes.length} episodes`}
                  </button>}
                </section>
              ) : null}

              {youMayLike.length ? (
                <section className={`inner-page-content ${styles.youMayLikeSection}`} aria-labelledby="account-you-may-like-title">
                  <header className={styles.youMayLikeHeader}>
                    <h2 id="account-you-may-like-title">More Like This</h2>

                  </header>
                  <AccountShelfRail className={styles.youMayLikeRail} itemCount={youMayLike.length} label="You may like">
                    {youMayLike.map((title) => (
                      hover.card(`related:${title.mediaType}:${title.id}`, title, <button
                        type="button"
                        className={styles.youMayLikeCard}
                        aria-label={title.title}
                        onClick={() => void openCatalogTitle(title, cardGenre({
                          ...ACCOUNT_GENRES[0],
                          artworkUrl: title.backdropUrl ?? title.posterUrl,
                          previewTitle: title.title,
                          preview: title,
                        }))}
                      >
                        <span className={styles.youMayLikeFrame}>
                          <SmartPoster primaryUrl={title.posterUrl} fallbackUrl={title.backdropUrl} title={title.title} />
                        </span>
                        <span className={styles.youMayLikeCaption}>{title.title}</span>
                      </button>, expanded)
                    ))}
                  </AccountShelfRail>
                </section>
              ) : null}

              {featuredTitle.cast.length ? (
                <div id="title-cast" className={`inner-page-content ${styles.accountCredits}`}>
                  <Credits
                    CastRail={AccountShelfRail}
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
            </dialog>,
            accountHeaderPortalTarget
          ) : selectedGenre ? (
            <div className={styles.loadingPanel} aria-live="polite" data-loading={loadingTitle}>
              <button type="button" className={styles.titleBackButton} onClick={clearFeature} aria-label="Cancel and return to browsing">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5 8 12l7.5 7.5" /></svg>
              </button>
              {loadingTitle && <div className={styles.loadingMark} />}
              <p>{loadingTitle ? "Finding your title…" : error || "Loading your title…"}</p>
              {!loadingTitle && error && selectedGenre.preview ? (
                <button type="button" onClick={() => void openCatalogTitle(selectedGenre.preview!, selectedGenre)}>Try again</button>
              ) : null}
            </div>
          ) : null}
            <section className={styles.catalogHome} aria-label="Browse movies and series" aria-hidden={selectedGenre ? true : undefined} inert={selectedGenre ? true : undefined}>
              {activeSection !== "search" && activeSection !== "my-space" ? (
                <>
                  <section
                    className={styles.homeFeaturedHero}
                    aria-label={homeHeroTitle ? `Featured title: ${homeHeroTitle.title}` : "Featured titles"}
                    onTouchStart={handleHomeHeroTouchStart}
                    onTouchEnd={handleHomeHeroTouchEnd}
                    onTouchCancel={handleHomeHeroTouchCancel}
                    onClickCapture={handleHomeHeroClickCapture}
                  >
                    {homeHeroTitle?.backdropUrl || homeHeroTitle?.posterUrl ? (
                      <picture key={homeHeroKey} className={styles.homeHeroArtwork}>
                        {homeHeroTitle.backdropUrl || homeHeroTitle.posterUrl ? <source media="(max-width: 768px)" srcSet={homeHeroTitle.backdropUrl ?? homeHeroTitle.posterUrl!} /> : null}
                        <img
                          className={styles.homeHeroCover}
                          src={homeHeroTitle.backdropUrl ?? homeHeroTitle.posterUrl!}
                          alt=""
                          fetchPriority="high"
                          decoding="async"
                        />
                      </picture>
                    ) : null}
                    {homeTrailerStarted && homeHeroTitle?.trailerKey ? (
                      <div className={`${styles.homeHeroPlayer} ${homeTrailerReady ? styles.homeHeroPlayerReady : ""}`} aria-hidden="true">
                        <div key={`${homeHeroKey}:${homeHeroTitle.trailerKey}`} ref={homeTrailerHostRef} />
                      </div>
                    ) : null}
                    <div className={styles.homeHeroScrim} aria-hidden="true" />
                    <div className={styles.homeHeroBrand}><img src="/account/midsnack-logo.png" alt="MidSnack" /></div>
                    {homeHeroTitle ? (
                      <button
                        type="button"
                        className={styles.homeHeroOpenButton}
                        aria-label={`Open ${homeHeroTitle.title} details`}
                        onClick={() => void openCatalogTitle(homeHeroTitle, cardGenre({
                          ...ACCOUNT_GENRES[0],
                          artworkUrl: homeHeroTitle.backdropUrl ?? homeHeroTitle.posterUrl,
                          previewTitle: homeHeroTitle.title,
                          preview: homeHeroTitle,
                        }))}
                      />
                    ) : null}
                    {homeTrailerReady && homeHeroTitle?.trailerKey ? (
                      <button
                        type="button"
                        className={styles.homeHeroSound}
                        aria-label={homeTrailerMuted ? "Unmute trailer" : "Mute trailer"}
                        title={homeTrailerMuted ? "Unmute trailer" : "Mute trailer"}
                        onClick={() => {
                          const nextMuted = !homeTrailerMutedRef.current;
                          homeTrailerMutedRef.current = nextMuted;
                          setHomeTrailerMuted(nextMuted);
                          if (nextMuted) homeTrailerPlayerRef.current?.mute();
                          else homeTrailerPlayerRef.current?.unMute();
                        }}
                      >
                        {homeTrailerMuted ? (
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="m16 9 5 6m0-6-5 6" /></svg>
                        ) : (
                          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="M16 9a5 5 0 0 1 0 6m2-9a9 9 0 0 1 0 12" /></svg>
                        )}
                      </button>
                    ) : null}
                    <div className={styles.homeHeroCopy} key={`copy:${homeHeroKey}`}>
                      {homeHeroTitle?.titleLogoUrl ? (
                        <img className={styles.homeHeroTitleLogo} src={homeHeroTitle.titleLogoUrl} alt={homeHeroTitle.title} />
                      ) : homeHeroTitle && homeHeroDetails[homeHeroKey] ? <h1 className={styles.homeHeroMobileFallbackTitle}>{homeHeroTitle.title}</h1> : null}
                      {homeHeroTitle ? (
                        <>
                          <p className={styles.homeHeroMeta}>
                            {homeHeroMetaItems.map((item, index) => (
                              <Fragment key={`${homeHeroKey}:meta:${index}`}>
                                <span>{item}</span>
                                {index < homeHeroMetaItems.length - 1 ? <i aria-hidden="true">|</i> : null}
                              </Fragment>
                            ))}
                          </p>
                          {homeHeroTitle.overview ? <p className={styles.homeHeroOverview}>{homeHeroTitle.overview}</p> : null}
                          <div className={styles.homeHeroActions}>
                            {isUpcoming(homeHeroTitle) ? (
                              <span className={`${styles.homeHeroPlay} ${styles.homeHeroComingSoon}`} aria-disabled="true">
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2v3M17 2v3M3.5 9h17M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                                <span>Coming Soon</span>
                              </span>
                            ) : (
                              <Link className={styles.homeHeroPlay} href={watchHref(homeHeroTitle, homeHeroTitle.seasons?.[0]?.seasonNumber ?? 1, 1)}>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4L19 12 7 4.8Z" /></svg>
                                <span>Play</span>
                              </Link>
                            )}
                            {homeHeroWishlistMovie ? <WishlistButton movie={homeHeroWishlistMovie} className={styles.homeHeroMyList} icon="plus" label="My List" /> : null}
                          </div>
                        </>
                      ) : null}
                    </div>
                    {homeHeroDisplayTitles.length ? (
                      <nav className={styles.homeHeroIndicators} aria-label="Choose featured title">
                        {homeHeroDisplayTitles.slice(0, 10).map((title, index) => (
                          <button
                            key={`${title.mediaType}:${title.id}`}
                            type="button"
                            className={index === homeHeroIndex ? styles.homeHeroIndicatorActive : ""}
                            aria-label={`Show ${index + 1} of ${homeHeroDisplayTitles.length}: ${title.title}`}
                            aria-current={index === homeHeroIndex ? "true" : undefined}
                            onClick={() => {
                              if (index === homeHeroIndex) return;
                              homeHeroGenerationRef.current += 1;
                              try {
                                homeTrailerPlayerRef.current?.destroy();
                              } catch {
                                // The previous trailer may already be tearing down after a rapid selection.
                              }
                              homeTrailerPlayerRef.current = null;
                              setHomeTrailerStarted(false);
                              setHomeTrailerReady(false);
                              setHomeHeroIndex(index);
                                                      }}
                          />
                        ))}
                      </nav>
                    ) : loadingTopMovies ? <div className={styles.homeHeroLoading} aria-live="polite">Loading featured titles…</div> : null}
                  </section>
                  <div className={styles.homepageShelves}>
                    {desktopResume && activeSection === "home" && !searchOpen && resume && !dismissedResume && createPortal(
                      <aside className={styles.resumeNotice} aria-label="Continue Watching">
                        <Link href={libraryWatchHref(resume)} aria-label={`Resume ${resume.title}, ${Math.round(100 * resume.watchedSeconds / resume.estimatedDurationSeconds)}% watched`}>
                          <span className={styles.resumeArt}>
                            <SmartPoster primaryUrl={resume.backdrop_path?.startsWith("/") ? "https://image.tmdb.org/t/p/w780"+resume.backdrop_path : resume.backdrop_path} fallbackUrl={libraryPoster(resume)} title={resume.title}/>
                          </span>
                          <span className={styles.resumeCopy}>
                            <small>Continue Watching</small>
                            <ResumeTitle key={resume.id} item={resume} />
                            <span>
                              {resume.episode_number && <>S{resume.season_number ?? 1} E{resume.episode_number} · </>}
                              {Math.ceil((resume.estimatedDurationSeconds-resume.watchedSeconds)/60)} min left
                            </span>
                          </span>
                          <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
                            <circle cx="20" cy="20" r="20" fill="white"/>
                            <path d="M16 12v16l12-8z" fill="#111"/>
                          </svg>
                          <span className={styles.resumeTrack}><i style={{width:Math.max(1,100*resume.watchedSeconds/resume.estimatedDurationSeconds)+"%"}}/></span>
                        </Link>
                        <ResumeCountdown onExpire={dismissResume} />
                        <button type="button" aria-label="Dismiss Continue Watching" onClick={()=>setDismissedResume(true)}>×</button>
                      </aside>, document.body
                    )}
                    {visibleHomepageShelves.map((shelf) => (
                      <section className={`${styles.afterTopTenShelf} ${styles.homepageShelf} ${shelf.id === "holiday" ? styles.holiday : ""}`} key={shelf.id} aria-labelledby={`homepage-shelf-${shelf.id}`}>
                        <div className={styles.accountShelfHeading}>
                          <div>
                            {shelf.id === "holiday" && <span className={styles.holidayLabel}>✦ Christmas &amp; New Year</span>}
                            <h2 id={`homepage-shelf-${shelf.id}`}>{shelf.heading}</h2></div>
                        </div>
                        <AccountShelfRail className={styles.posterRail} itemCount={shelf.titles.length || 5} label={shelf.heading}>
                          {shelf.titles.map((title, index) => (
                            hover.card(`shelf:${shelf.id}:${title.mediaType}:${title.id}`, title, <button type="button" className={styles.posterCard}  onClick={() => void openCatalogTitle(title, cardGenre({ ...ACCOUNT_GENRES[0], artworkUrl: title.backdropUrl ?? title.posterUrl, previewTitle: title.title, preview: title }))} aria-label={shelf.id === "top-ten" ? `Top ${String(index + 1).padStart(2, "0")}: ${title.title}` : `Open ${title.title}`}>
                              <span className={`${styles.posterFrame} ${shelf.id === "top-ten" ? styles.homepageTopTenPoster : ""}`}>
                                <SmartPoster primaryUrl={title.posterUrl} fallbackUrl={title.backdropUrl} title={title.title} priority={index < 6} />
                                {shelf.id === "top-ten" ? <span className={styles.homepageTopTenBadge}>TOP {String(index + 1).padStart(2, "0")}</span> : null}
                                <span className={styles.posterOverlay}><b>{title.title}</b><span>{title.year} <i>★ {title.rating.toFixed(1)}</i></span></span>
                              </span>
                              <span className={styles.posterCaption}><b>{title.title}</b></span>
                            </button>, expanded)
                          ))}
                          {!shelf.titles.length && (loadingHomepageShelves || loadingCatalog || loadingTopMovies) ? Array.from({ length: 5 }, (_, index) => <span className={styles.posterSkeleton} key={`${shelf.id}:loading:${index}`} />) : null}
                        </AccountShelfRail>
                      </section>
                    ))}
                  </div>
                </>
              ) : null}
              {error && !loadingCatalog ? <p className={styles.catalogError} role="alert">{error}</p> : null}
              {activeSection === "my-space" ? (
                <section className={styles.mySpace} aria-label="My Space">
                  <header className={styles.catalogPageHeading}>
                    <p className={styles.catalogEyebrow}>Your library</p>
                    <h1>My Space</h1>
                    <p className={styles.shelfNote}>
                      {library.continueWatching.length + library.wishlist.length
                        ? `${library.continueWatching.length} in progress · ${library.wishlist.length} saved`
                        : "Everything you watch or save lands here."}
                    </p>
                  </header>
                  <div className={styles.homepageShelves}>

                    <section className={`${styles.afterTopTenShelf} ${styles.homepageShelf}`} aria-labelledby="my-space-continue">
                      <div className={styles.accountShelfHeading}>
                        <div><h2 id="my-space-continue">Continue Watching</h2></div>
                      </div>
                      {library.continueWatching.length ? (
                        <AccountShelfRail className={styles.posterRail} itemCount={library.continueWatching.length} label="Continue Watching">
                          {library.continueWatching.map((item) => {
                            const progress = item.estimatedDurationSeconds > 0
                              ? Math.min(100, Math.max(1, Math.round((item.watchedSeconds / item.estimatedDurationSeconds) * 100)))
                              : 0;
                            const poster = libraryPoster(item);
                            return (
                              <div key={`continue:${item.id}`} className={styles.libraryCard}>
                                {hover.card(`continue:${item.media_type}:${item.id}`, item, <Link className={styles.posterCard} href={libraryWatchHref(item)} aria-label={`Continue ${item.title}`}>
                                  <span className={styles.posterFrame}>
                                    <SmartPoster primaryUrl={poster} title={item.title} priority />
                                    <span className={styles.libraryProgress} aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
                                  </span>
                                  <span className={styles.posterCaption}>
                                    <b>{item.title}</b>
                                    <span>{item.media_type === "tv" && item.season_number ? `S${item.season_number} E${item.episode_number ?? 1} · ` : ""}{progress ? `${progress}% watched` : "Resume"}</span>
                                  </span>
                                </Link>, expanded, "continue")}
                                <button type="button" className={styles.libraryRemove} onClick={() => removeLibraryEntry("continue", String(item.id))} aria-label={`Remove ${item.title} from Continue Watching`}>
                                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                                </button>
                              </div>
                            );
                          })}
                        </AccountShelfRail>
                      ) : (
                        <p className={styles.shelfEmpty}>Nothing in Continue Watching yet - start a movie or an episode and it will show up here.</p>
                      )}
                    </section>
                    <section className={`${styles.afterTopTenShelf} ${styles.homepageShelf}`} aria-labelledby="my-space-list">
                      <div className={styles.accountShelfHeading}>
                        <div><h2 id="my-space-list">My List</h2></div>
                      </div>
                      {library.wishlist.length ? (
                        <AccountShelfRail className={styles.posterRail} itemCount={library.wishlist.length} label="My List">
                          {library.wishlist.map((item) => {
                            const poster = libraryPoster(item);
                            return (
                              <div key={`wishlist:${item.media_type ?? "movie"}:${item.tmdb_id ?? item.id}`} className={styles.libraryCard}>
                                {hover.card(`wishlist:${item.media_type}:${item.id}`, item, <Link className={styles.posterCard} href={libraryWatchHref(item)} aria-label={`Open ${item.title}`}>
                                  <span className={styles.posterFrame}>
                                    <SmartPoster primaryUrl={poster} title={item.title} />
                                  </span>
                                  <span className={styles.posterCaption}><b>{item.title}</b></span>
                                </Link>, expanded, "wishlist")}
                                <button type="button" className={styles.libraryRemove} onClick={() => removeLibraryEntry("wishlist", `${item.media_type ?? "movie"}:${item.tmdb_id ?? item.id}`)} aria-label={`Remove ${item.title} from My List`}>
                                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                                </button>
                              </div>
                            );
                          })}
                        </AccountShelfRail>
                      ) : (
                        <p className={styles.shelfEmpty}>Your list is empty - tap My List on any title and it will be saved here.</p>
                      )}
                    </section>
                  </div>
                </section>
              ) : null}
              {activeSection === "search" ? (
                <section ref={accountSearchResultsRef} className={styles.genreShelf} aria-label="Search results">
                  {accountSearchError ? <p className={styles.catalogError} role="alert">{accountSearchError}</p> : null}
                  {!searchQuery.trim() ? <p className={styles.shelfEmpty}>Type a movie, series, or anime title to search.</p> : null}
                  {accountSearchLoading ? <p className={styles.shelfEmpty} role="status">Searching titles…</p> : null}
                  {!accountSearchLoading && searchQuery.trim() && !accountSearchError && !accountSearchResults.length ? <p className={styles.shelfEmpty}>No titles found. Try another search.</p> : null}
                  {accountSearchResults.length ? (
                    <div className={styles.searchResultsGrid}>
                      {accountSearchResults.map((title) => (
                        hover.card(`search:${title.mediaType}:${title.id}`, title, <button type="button" className={styles.posterCard}  onClick={() => void openCatalogTitle(title, cardGenre({ ...ACCOUNT_GENRES[0], artworkUrl: title.backdropUrl ?? title.posterUrl, previewTitle: title.title, preview: title }))}>
                          <span className={styles.posterFrame}>
                            <SmartPoster primaryUrl={title.posterUrl} fallbackUrl={title.backdropUrl} title={title.title} />
                            <span className={styles.posterOverlay}><b>{title.title}</b><span>{title.year} <i>★ {title.rating.toFixed(1)}</i></span></span>
                          </span>
                          <span className={styles.posterCaption}><b>{title.title}</b></span>
                        </button>, expanded)
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}
            </section>
        </div>
      </div>
    </main>
  );
}
