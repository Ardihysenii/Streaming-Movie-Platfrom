"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AccountExperience from "../AccountExperience";
import styles from "../AccountRoute.module.css";

const SESSION_CHECK_ATTEMPTS = 3;

export default function AccountMySpacePage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;
    const controller = new AbortController();

    const checkSession = async (tries: number) => {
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
        }
      } catch {
        if (!active || controller.signal.aborted) return;
        if (tries + 1 < SESSION_CHECK_ATTEMPTS) {
          retryTimer = window.setTimeout(() => void checkSession(tries + 1), 350 * (tries + 1));
          return;
        }
        setSessionCheckFailed(true);
      }
    };

    void checkSession(0);
    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [router, attempt]);

  if (sessionCheckFailed) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
        <p className={styles.sessionError}>We couldn’t verify your session. Check your connection and try again.</p>
        <button className={styles.sessionRetry} type="button" onClick={() => { setSessionCheckFailed(false); setAttempt((value) => value + 1); }}>Try again</button>
      </main>
    );
  }

  if (!authorized) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
      </main>
    );
  }

  return <AccountExperience initialSection="my-space" />;
}
