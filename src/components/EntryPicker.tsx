"use client";

import { canFeature } from "@/lib/featuredEligibility";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FALLBACK_MOVIES } from "@/lib/fallback";
import { loadTopMovies, loadTitleDetails, type AccountTitle } from "@/app/account/accountCatalog";
import styles from "./EntryPicker.module.css";

type Slide = { title: string; copy: string; art: string; logo?: string | null };
const backup: Slide[] = FALLBACK_MOVIES.slice(0, 10).map((film, i) => ({
  title: film.title, copy: film.overview, art: `/cinema/scene-${i}.jpg`,
}));

function preload(src: string) {
  const img = new Image();
  img.src = src;
  return img.decode();
}

export function EntryPicker({ onGuest }: { onGuest: () => void }) {
  const [slide, setSlide] = useState(backup[0]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const cache = new Map<number, Promise<Slide>>();
    let titles: AccountTitle[] = [];
    let index = 0;
    let timer: number;
    function prepare(n: number) {
      const item = titles[n];
      if (!item) return Promise.resolve(backup[n]);
      const cached = cache.get(n);
      if (cached) return cached;
      const request = loadTitleDetails(item, signal).catch(() => item).then(async title => {
        const art = (title.backdropUrl || item.backdropUrl)!.replace("/original/", "/w1280/");
        const logo = title.titleLogoUrl;
        const [, validLogo] = await Promise.all([preload(art), logo && preload(logo).then(() => logo).catch(() => null)]);
        return { title: title.title, copy: title.overview || item.overview, logo: validLogo, art };
      }).catch(() => backup[n]);
      cache.set(n, request);
      return request;
    }
    function show(n: number) {
      index = n;
      void prepare(n).then(next => {
        if (!signal.aborted && index === n) setSlide(next);
      });
      void prepare((n + 1) % 10);
    }
    void loadTopMovies(signal).then(items => {
      if (signal.aborted) return;
      titles = items.filter(item => canFeature(item) && item.backdropUrl && item.overview).slice(0, 10);
      show(index);
    }).catch(() => {});
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      timer = window.setInterval(() => {
        if (!document.hidden) show((index + 1) % 10);
      }, 7000);
    }
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);

  return (
    <main className={styles.entry} style={{ "--scene": `url("${slide.art}")` } as React.CSSProperties}>
      <img className={styles.scene} key={slide.art} src={slide.art} alt="" />
      <div className={styles.tint} key={`reflection-${slide.art}`} aria-hidden="true" />
      <img className={styles.brand} src="/account/midsnack-logo.png" alt="MidSnack" />
      <section>
        <div className={styles.feature} key={slide.title}>
          {slide.logo ? <img src={slide.logo} alt={slide.title} /> : <strong>{slide.title}</strong>}
          <p>{slide.copy}</p>
        </div>
        <h1>Choose one to enter</h1>
        <div className={styles.actions}>
          <button type="button" onClick={onGuest}>
            <span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="6" r="5"/><path d="M3 21v-2a7 7 0 0 1 7-7h4a7 7 0 0 1 7 7v2q0 2-2 2H5q-2 0-2-2Z"/></svg></span>
            Guest
          </button>
          <Link href="/sign-in/">
            <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/></svg></span>
            Log In
          </Link>
        </div>
      </section>
    </main>
  );
}
