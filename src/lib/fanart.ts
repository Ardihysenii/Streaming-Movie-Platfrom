import type { Movie } from "./types";

type FanartLogo = {
  id: string;
  url: string;
  lang: string;
  likes: string;
  width?: string;
  height?: string;
};

type FanartMovieImages = {
  hdmovielogo?: FanartLogo[];
  movielogo?: FanartLogo[];
};

type FanartSeriesImages = {
  hdtvlogo?: FanartLogo[];
  tvlogo?: FanartLogo[];
  clearlogo?: FanartLogo[];
};

export const hasFanartKey = process.env.CATALOG_FANART === "true";

function logoScore(logo: FanartLogo) {
  const languageScore = logo.lang === "en" ? 1_000_000 : logo.lang === "00" ? 500_000 : 0;
  return languageScore + Number(logo.likes || 0) * 1_000 + Number(logo.width || 0);
}

export async function withFanartLogo<T extends Movie>(movie: T, signal?: AbortSignal): Promise<T> {
  if (!hasFanartKey) return movie;

  try {
    const collection = movie.media_type === "tv" ? "tv" : "movies";
    const url = "/api/catalog/fanart/" + collection + "/" + movie.id + "/";
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal,
    });

    if (response.status === 404) return movie;
    if (!response.ok) throw new Error(`Fanart.tv request failed (${response.status})`);

    const images = (await response.json()) as FanartMovieImages & FanartSeriesImages;
    const logo = [
      ...(images.hdmovielogo ?? []),
      ...(images.movielogo ?? []),
      ...(images.hdtvlogo ?? []),
      ...(images.tvlogo ?? []),
      ...(images.clearlogo ?? []),
    ]
      .filter((asset) => asset.url)
      .sort((a, b) => logoScore(b) - logoScore(a))[0];

    if (!logo) return movie;
    return {
      ...movie,
      logo_url: logo.url.replace(/^http:/, "https:"),
      logo_width: Number(logo.width) || 800,
      logo_height: Number(logo.height) || 310,
    } as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return movie;
  }
}
