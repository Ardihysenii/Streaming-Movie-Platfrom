"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const BYPASS_PREFIXES = ["/account", "/login", "/register", "/forgot-password", "/reset-password", "/welcome"];

/**
 * Sends signed-in users to the account experience from the homepage on every
 * device, and from other public routes on desktop.
 */
export function SignedInRedirect() {
  const pathname = usePathname();
  const router = useRouter();
  const isHomePage = pathname === "/";
  const [homeSessionCheckedPath, setHomeSessionCheckedPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isHomePage) setHomeSessionCheckedPath(null);
    if (BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
    const shouldCheckSession = isHomePage || !window.matchMedia("(max-width: 720px)").matches;
    if (!shouldCheckSession) return;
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

  return null;
}
