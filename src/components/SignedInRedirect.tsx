"use client";

import { PosterWall } from "./PosterWall";
import Link from "next/link";
import styles from "@/app/sign-in/SignInPage.module.css";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

const BYPASS_PREFIXES = ["/account", "/sign-in", "/login", "/register", "/forgot-password", "/reset-password", "/welcome"];

/**
 * Sends signed-in users to the account experience from the homepage on every
 * device, and from other public routes on desktop.
 */
export function SignedInRedirect({ header, children, footer }: {
  header: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  const [guest, setGuest] = useState(false);
  function continueAsGuest() {
    try { sessionStorage.setItem("midsnack:guest", "1"); } catch { /* Storage is optional. */ }
    setGuest(true);
  }
  const pathname = usePathname();
  const router = useRouter();
  const isHomePage = pathname === "/";
  const [homeSessionCheckedPath, setHomeSessionCheckedPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isHomePage) setHomeSessionCheckedPath(null);
    if (BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
    const shouldCheckSession = isHomePage || !window.matchMedia("(max-width: 720px)").matches;
    if (!shouldCheckSession) return;
    if (isHomePage) {
      try { setGuest(sessionStorage.getItem("midsnack:guest") === "1"); } catch { /* Use in-memory choice. */ }
    }
    let active = true;
    fetch("/api/account", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!active) return;
        if (payload?.user) {
          router.replace("/account/");
          return;
        }
        if (isHomePage) setHomeSessionCheckedPath(pathname);
      })
      .catch(() => {
        if (active && isHomePage) setHomeSessionCheckedPath(pathname);
      });
    return () => {
      active = false;
    };
  }, [isHomePage, pathname, router]);

  if (isHomePage && homeSessionCheckedPath !== pathname) {
    return (
      <div
        role="status"
        aria-label="Checking your account"
        style={{
          alignItems: "center",
          background: "#070809",
          display: "grid",
          inset: 0,
          justifyItems: "center",
          position: "fixed",
          zIndex: 10000,
        }}
      >
        <img src="/account/midsnack-logo.png" alt="MidSnack" style={{ height: "auto", maxWidth: "42vw", width: 164 }} />
      </div>
    );
  }

  if (isHomePage && !guest) {
    return (
      <main className={styles.picker}>
        <PosterWall />
        <img className={styles.logo} src="/account/midsnack-logo.png" alt="MidSnack" />
        <section>
          <h1>Who’s watching?</h1>
          <div className={styles.profiles}>
            <button type="button" onClick={continueAsGuest}>
              <span className={styles.avatar}>
                <svg viewBox="0 0 100 100" aria-hidden="true" fill="white">
                  <circle cx="27" cy="36" r="4"/><circle cx="73" cy="36" r="4"/>
                  <path d="M29 61Q50 79 78 57" fill="none" stroke="white" strokeWidth="5" strokeLinecap="round"/>
                </svg>
              </span>
              Guest
            </button>
            <Link href="/sign-in/">
              <span className={styles.member}>
                <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden="true">
                  <circle cx="50" cy="38" r="13"/><path d="M24 76c0-27 52-27 52 0"/>
                </svg>
              </span>
              Sign In
            </Link>
          </div>
        </section>
      </main>
    );
  }
  if (pathname === "/sign-in" || pathname === "/sign-in/") return children;
  return <>{header}{children}{footer}</>;
}
