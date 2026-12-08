"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AccountExperience from "./AccountExperience";
import styles from "./AccountRoute.module.css";

export default function AccountPage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let active = true;

    fetch("/api/account", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) {
          router.replace("/");
          return;
        }
        if (active) setAuthorized(true);
      })
      .catch(() => {
        router.replace("/");
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  if (checkingSession) {
    return (
      <main className={styles.accountLoading} aria-live="polite">
        <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
        <span className={styles.loadingSpinner} aria-hidden="true" />
        <p className={styles.loadingText}>OPENING YOUR ACCOUNT</p>
      </main>
    );
  }

  if (!authorized) return null;

  return <AccountExperience />;
}
