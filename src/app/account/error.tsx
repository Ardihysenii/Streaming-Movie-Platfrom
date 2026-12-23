"use client";

import Image from "next/image";
import { useEffect } from "react";

type AccountErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function AccountError({ error, reset }: AccountErrorProps) {
  useEffect(() => {
    console.error("NightOwl account error", error);
  }, [error]);

  return (
    <main style={styles.page} aria-live="assertive">
      <section style={styles.card}>
        <Image src="/account/midsnack-logo.png" alt="MidSnack" width={420} height={96} style={styles.logo} priority />
        <h1 style={styles.title}>Your cinema is still open.</h1>
        <p style={styles.copy}>This section stopped responding, but we did not reload the platform or sign you out.</p>
        <button type="button" onClick={reset} style={styles.button}>Reconnect this section</button>
      </section>
    </main>
  );
}

const styles = {
  page: { alignItems: "center", background: "#070809", color: "#f7f4ed", display: "flex", minHeight: "70vh", justifyContent: "center", padding: "32px 18px" },
  card: { background: "#141716", border: "1px solid rgba(255,255,255,.12)", borderRadius: "18px", boxShadow: "0 24px 70px rgba(0,0,0,.45)", maxWidth: "440px", padding: "30px", textAlign: "center" as const, width: "100%" },
  logo: { display: "block", height: "auto", margin: "0 auto 20px", maxWidth: "210px", width: "62%" },
  title: { fontSize: "24px", letterSpacing: "-.04em", lineHeight: 1.05, margin: "0 0 10px" },
  copy: { color: "#9ca19b", fontSize: "14px", lineHeight: 1.55, margin: "0 auto 22px", maxWidth: "330px" },
  button: { background: "#e74d43", border: 0, borderRadius: "10px", color: "#fff", cursor: "pointer", fontSize: "13px", fontWeight: 800, padding: "12px 17px" },
} as const;
