"use client";

import Link from "next/link";
import { PosterWall } from "@/components/PosterWall";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import styles from "./SignInPage.module.css";

type Mode = "login" | "register";

export default function SignInPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/account", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(payload => { if (active && payload?.user) router.replace("/account/"); })
      .catch(() => undefined)
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (mode === "register" && password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, email: email.trim(), password }),
      });
      const payload = await response.json().catch(() => ({})) as { user?: unknown; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.error || "Account request failed.");
      if (mode === "register") {
        setMode("login");
        setPassword("");
        setConfirmation("");
        setNotice(payload.message || "Your signup request was sent for owner approval.");
      } else {
        if (!payload.user) throw new Error("Unable to sign in. Please try again.");
        try {
          sessionStorage.removeItem("midsnack:guest");
          sessionStorage.removeItem("midsnack:selected-profile");
          localStorage.setItem("midsnack:session-change", String(Date.now()));
        } catch { /* Session cookies still work without browser storage. */ }
        router.replace("/account/");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.page}>
      <PosterWall />
      <Link className={styles.logo} href="/" aria-label="MidSnack home"><img src="/account/midsnack-logo.png" alt="MidSnack" /></Link>
      <section className={styles.card} aria-busy={checking || busy}>
        <h1>{mode === "login" ? "Sign In" : "Create an account"}</h1>
        <p className={styles.intro}>{mode === "login" ? "Pick up where you left off and access My List." : "Your account needs approval before you can sign in."}</p>
        <form onSubmit={submit}>
          <label htmlFor="signin-email">Email</label>
          <input id="signin-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="signin-password">Password</label>
          <input id="signin-password" type={showPassword ? "text" : "password"} autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 12 : 1} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} />
          {mode === "register" ? <>
            <small className={styles.hint}>Use at least 12 characters.</small>
            <label htmlFor="signin-confirm">Confirm password</label>
            <input id="signin-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={12} maxLength={256} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </> : null}
          <label className={styles.reveal}><input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} /> Show password</label>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
          <button className={styles.submit} type="submit" disabled={busy || checking}>{busy ? "Please wait…" : mode === "register" ? "Request account" : "Sign in"}</button>
        </form>
        <button className={styles.switch} disabled={busy} type="button" onClick={() => { setShowPassword(false); setPassword(""); setConfirmation(""); setMode(mode === "login" ? "register" : "login"); setError(""); setNotice(""); }}>
          {mode === "login" ? "New to MidSnack? Create an account" : "Already have an account? Sign in"}
        </button>
        <Link className={styles.guest} href="/" onClick={() => {
          try { sessionStorage.setItem("midsnack:guest", "1"); } catch { /* The picker remains available. */ }
        }}>Continue as guest</Link>
      </section>
    </main>
  );
}
