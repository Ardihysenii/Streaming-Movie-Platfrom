"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const BYPASS_PREFIXES = ["/account", "/login", "/register", "/forgot-password", "/reset-password", "/welcome"];

/**
 * Keeps signed-in users inside the account experience on desktop:
 * any public route is redirected to /account/ when a session exists.
 */
export function SignedInRedirect() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) return;
    if (BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
    let active = true;
    fetch("/api/account", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active && payload?.user) router.replace("/account/");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pathname, router]);

  return null;
}
