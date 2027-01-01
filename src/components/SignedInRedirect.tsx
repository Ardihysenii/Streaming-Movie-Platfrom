"use client";

import { EntryPicker } from "./EntryPicker";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

const BYPASS_PREFIXES = ["/account", "/sign-in", "/login", "/register", "/forgot-password", "/reset-password", "/welcome"];

/**
 * Sends signed-in users to the account experience from the homepage on every
 * device, including mobile public routes.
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

    if (isHomePage) {
      try { setGuest(sessionStorage.getItem("midsnack:guest") === "1"); } catch { /* Use in-memory choice. */ }
    }
    let active = true;
    const sessionChanged = (event: StorageEvent) => {
      if (event.key === "midsnack:session-change") window.location.reload();
    };
    window.addEventListener("storage", sessionChanged);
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
      window.removeEventListener("storage", sessionChanged);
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
        <div style={{ textAlign: "center", padding: 20 }}>
          <h1 style={{ margin: 0 }}>
            <img src="/account/midsnack-logo.png" alt="MidSnack" style={{ height: "auto", maxWidth: "42vw", width: 164 }} />
          </h1>
          <p style={{ color: "#ccc", fontSize: 15 }}>Discover movies, TV shows and anime.</p>
        </div>
      </div>
    );
  }

  if (isHomePage && !guest) {
    return <EntryPicker onGuest={continueAsGuest} />;
  }
  if (pathname === "/sign-in" || pathname === "/sign-in/") return children;
  return <>{header}{children}{footer}</>;
}
