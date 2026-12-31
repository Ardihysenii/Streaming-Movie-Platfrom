"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AccountExperience from "./AccountExperience";
import styles from "./AccountRoute.module.css";

const SESSION_CHECK_ATTEMPTS = 3;

export default function AccountPage() {
  const router = useRouter();
  const [introDone, setIntroDone] = useState(false);
  const [fading, setFading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    const controller = new AbortController();

    const checkSession = async (attempt: number) => {
      try {
        const response = await fetch("/api/account", { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          router.replace("/");
          return;
        }
        if (!response.ok) throw new Error(`Session check failed (${response.status}).`);
        if (active) {
          setAuthorized(true);
          setSessionCheckFailed(false);
          setCheckingSession(false);
        }
      } catch {
        if (!active || controller.signal.aborted) return;
        if (attempt + 1 < SESSION_CHECK_ATTEMPTS) {
          retryTimer = window.setTimeout(() => void checkSession(attempt + 1), 350 * (attempt + 1));
          return;
        }
        setSessionCheckFailed(true);
        setCheckingSession(false);
      }
    };

    setCheckingSession(true);
    setSessionCheckFailed(false);
    void checkSession(0);

    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [router, sessionCheckAttempt]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduced";
    const timer = window.setTimeout(() => setIntroDone(true), reduced ? 0 : 2800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!introDone || checkingSession || !authorized) return;
    const timer = window.setTimeout(() => setFading(true), 320);
    return () => window.clearTimeout(timer);
  }, [introDone, checkingSession, authorized]);

  if (sessionCheckFailed) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <Image unoptimized width={768} height={191} className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
        <p className={styles.sessionError}>We couldn’t verify your session. Check your connection and try again.</p>
        <button className={styles.sessionRetry} type="button" onClick={() => setSessionCheckAttempt((attempt) => attempt + 1)}>Try again</button>
      </main>
    );
  }

  return <>
    {!fading && (
      <div className={styles.intro} data-leaving={introDone && authorized}
        role="status" aria-label="Opening MidSnack">
        <div className={styles.monogram} aria-hidden="true">
          <i /><i /><i /><i />
        </div>
        <div className={styles.beams} aria-hidden="true">
          {Array.from({ length: 84 }, (_, i) => (
            <i key={i} style={{
              left: (i * 100 / 84) + "%",
              width: (0.12 + (i * 7 % 13) / 10) + "%",
              animationDelay: (1.32 + (i * 13 % 19) / 100) + "s",
              backgroundColor: `hsl(${i < 42 ? (350 + i * 11 % 46) : (188 + i * 23 % 155)} 100% ${39 + i * 17 % 45}%)`,
            }} />
          ))}
        </div>
        <div className={styles.wordmark}>
          <Image priority unoptimized src="/account/midsnack-logo.png" width={768} height={191} alt="MidSnack" />
        </div>
        {!introDone && <button type="button" onClick={() => setIntroDone(true)}>Skip intro</button>}
      </div>
    )}
    {authorized && <AccountExperience />}
  </>;
}
