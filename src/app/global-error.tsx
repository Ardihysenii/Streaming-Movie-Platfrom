"use client";

import { useEffect } from "react";

type GlobalErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("NightOwl global error", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={styles.body}>
        <main style={styles.page} aria-live="assertive">
          <section style={styles.card}>
            <span style={styles.kicker}>NIGHTOWL</span>
            <h1 style={styles.title}>The cinema needs a moment.</h1>
            <p style={styles.copy}>We kept this as a recovery screen instead of forcing a browser reload.</p>
            <button type="button" onClick={reset} style={styles.button}>Reconnect</button>
          </section>
        </main>
      </body>
    </html>
  );
}

const styles = {
  body: { margin: 0 },
  page: { alignItems: "center", background: "#070809", color: "#f7f4ed", display: "flex", fontFamily: "Arial, sans-serif", minHeight: "100vh", justifyContent: "center", padding: "24px" },
  card: { background: "#141716", border: "1px solid rgba(255,255,255,.12)", borderRadius: "18px", boxShadow: "0 24px 70px rgba(0,0,0,.45)", maxWidth: "440px", padding: "30px", textAlign: "center" as const, width: "100%" },
  kicker: { color: "#ee554a", fontSize: "11px", fontWeight: 800, letterSpacing: ".2em" },
  title: { fontSize: "24px", letterSpacing: "-.04em", lineHeight: 1.05, margin: "13px 0 10px" },
  copy: { color: "#9ca19b", fontSize: "14px", lineHeight: 1.55, margin: "0 auto 22px", maxWidth: "330px" },
  button: { background: "#e74d43", border: 0, borderRadius: "10px", color: "#fff", cursor: "pointer", fontSize: "13px", fontWeight: 800, padding: "12px 17px" },
} as const;
