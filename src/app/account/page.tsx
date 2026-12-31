"use client";

import { createPortal } from "react-dom";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RibbonIntro } from "./RibbonIntro";
import AccountExperience from "./AccountExperience";
import styles from "./AccountRoute.module.css";

const SESSION_CHECK_ATTEMPTS = 3;

export default function AccountPage() {
  const router = useRouter();
  const [introHost, setIntroHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setIntroHost(document.body); }, []);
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

  const finishIntro = useCallback(() => setIntroDone(true), []);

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
    {!introHost && <div className={styles.intro} />}
    {!fading && introHost && createPortal(
      <div className={styles.intro} data-leaving={introDone && authorized}
        role="status" aria-label="Opening MidSnack">
        {!introDone && <RibbonIntro onFinish={finishIntro} />}
        {introDone && checkingSession && <Image unoptimized width={768} height={191} className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />}
        {!introDone && <button type="button" onClick={() => setIntroDone(true)}>Skip intro</button>}
      </div>, introHost
    )}
    {authorized && <AccountExperience />}
  </>;
}
