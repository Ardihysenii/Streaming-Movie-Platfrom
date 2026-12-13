"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AccountExperience from "../AccountExperience";
import styles from "../AccountRoute.module.css";

const SESSION_CHECK_ATTEMPTS = 3;

export default function AccountSearchExperience() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialSearch = searchParams.get("q")?.trim() ?? "";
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

  if (checkingSession) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
      </main>
    );
  }

  if (sessionCheckFailed) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
        <p className={styles.sessionError}>We couldn’t verify your session. Check your connection and try again.</p>
        <button className={styles.sessionRetry} type="button" onClick={() => setSessionCheckAttempt((attempt) => attempt + 1)}>Try again</button>
      </main>
    );
  }

  if (!authorized) return null;

  return <AccountExperience initialSearch={initialSearch} />;
}
