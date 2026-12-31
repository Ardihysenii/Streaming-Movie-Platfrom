"use client";

import { useEffect, useState } from "react";
import { discoverMovies } from "@/lib/tmdb";
import styles from "@/app/sign-in/SignInPage.module.css";

export function PosterWall({ desktopOnly = false }: { desktopOnly?: boolean }) {
  const [artwork, setArtwork] = useState<string[]>([]);
  useEffect(() => {
    if (desktopOnly && window.matchMedia("(max-width: 600px)").matches) return;
    const controller = new AbortController();
    discoverMovies(1, undefined, "popularity.desc", controller.signal).then(({ results }) => {
      if (!controller.signal.aborted) setArtwork(results.flatMap(({ poster_path: path }) =>
        path ? [path.startsWith("/") ? "https://image.tmdb.org/t/p/w342" + path : path] : []));
    }).catch(() => {});
    return () => controller.abort();
  }, [desktopOnly]);
  return (
      <div className={styles.wall} aria-hidden="true">
        {artwork.length > 0 && Array.from({ length: 45 }, (_, index) =>
          <img decoding="async" onError={event => { event.currentTarget.style.visibility = "hidden"; }} key={index} src={artwork[index % artwork.length]} alt="" />)}
      </div>
  );
}
