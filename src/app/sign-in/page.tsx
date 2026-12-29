"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import styles from "./SignInPage.module.css";

type Mode = "login" | "register";

export default function SignInPage() {
  const router = useRouter();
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
      .then((response) => { if (response.ok && active) router.replace("/account/"); })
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
        body: JSON.stringify({ action: mode, email, password }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.error || "Account request failed.");
      if (mode === "register") {
        setMode("login");
        setPassword("");
        setConfirmation("");
        setNotice(payload.message || "Your signup request was sent for owner approval.");
      } else {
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
      <a className={styles.brand} href="/" aria-label="MidSnack home">MID<span>SNACK</span></a>
      <section className={styles.card} aria-busy={checking}>
        <p className={styles.eyebrow}>YOUR CINEMA, YOUR WAY</p>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className={styles.intro}>{mode === "login" ? "Sign in to sync your watch progress and My List." : "Request an account to keep your streaming experience in sync."}</p>
        <form onSubmit={submit}>
          <label htmlFor="signin-email">Email</label>
          <input id="signin-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="signin-password">Password</label>
          <input id="signin-password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 12 : 1} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} />
          {mode === "register" ? <>
            <small className={styles.hint}>Use at least 12 characters.</small>
            <label htmlFor="signin-confirm">Confirm password</label>
            <input id="signin-confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
          <button className={styles.submit} type="submit" disabled={busy || checking}>{busy ? "Please wait…" : mode === "register" ? "Request account" : "Sign in"}</button>
        </form>
        <button className={styles.switch} type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setNotice(""); }}>
          {mode === "login" ? "New to MidSnack? Create an account" : "Already have an account? Sign in"}
        </button>
        {mode === "register" ? <p className={styles.hint}>Signup requests are reviewed by the platform owner. You can sign in after approval.</p> : null}
      </section>
    </main>
  );
}
