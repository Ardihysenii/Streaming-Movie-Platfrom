"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import styles from "./FriendsPanel.module.css";

type PartyTitle = { id: string | number; mediaType: "movie" | "tv" };
type PartyEpisode = { season?: number; episode?: number } | null;

async function postParty(payload: Record<string, unknown>) {
  const response = await fetch("/api/social", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Could not join that room.");
  return body as Record<string, unknown>;
}

export default function FriendsPanel() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [viewportStyle, setViewportStyle] = useState<CSSProperties>({});

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const height = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      const bottom = Math.max(0, window.innerHeight - height - offset);
      setViewportStyle({ "--friends-vv-height": `${height}px`, "--friends-vv-offset": `${offset}px`, "--friends-vv-bottom": `${bottom}px` } as CSSProperties);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    updateViewport();
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const joinRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      await postParty({ action: "party_join", code: cleanCode });
      const response = await fetch(`/api/social?party=${encodeURIComponent(cleanCode)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      const party = body?.party as { title?: PartyTitle; episode?: PartyEpisode } | undefined;
      if (!response.ok || !party?.title?.id) {
        throw new Error(typeof body?.error === "string" ? body.error : "Could not open that watch room.");
      }
      const params = new URLSearchParams({
        id: String(party.title.id),
        type: party.title.mediaType === "tv" ? "tv" : "movie",
        party: cleanCode,
        partyRole: "watcher",
      });
      if (party.title.mediaType === "tv") {
        params.set("season", String(party.episode?.season ?? 1));
        params.set("episode", String(party.episode?.episode ?? 1));
      }
      setOpen(false);
      router.push(`/account/watch/?${params.toString()}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not join that watch room.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={`${styles.trigger} ${open ? styles.triggerActive : ""}`} onClick={() => { setOpen((value) => !value); setError(""); }} aria-label="Watch together" aria-expanded={open}>
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.4-3.1 2.3-4.8 5.5-4.8s5.1 1.7 5.5 4.8M16 6.5a3 3 0 0 1 0 5.8M17 14.6c2 .6 3.2 2 3.6 4.4" /></svg>
      </button>
      {open ? (
        <div className={styles.layer}>
          <button className={styles.scrim} type="button" aria-label="Close watch together" onClick={() => setOpen(false)} />
          <section className={`${styles.panel} ${styles.roomPanel}`} style={viewportStyle} role="dialog" aria-modal="true" aria-label="Watch together">
            <header className={styles.panelHeader}>
              <div className={styles.brandMark}><span>▶</span></div>
              <div className={styles.headerIdentity}><strong>Watch together</strong><span>Join a friend’s room with a code</span></div>
              <button type="button" className={styles.circleButton} onClick={() => setOpen(false)} aria-label="Close"><svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
            </header>
            <div className={styles.roomContent}>
              <div className={styles.roomIntro}>
                <span className={styles.roomEyebrow}>SYNCED PLAYBACK</span>
                <h2>One room. One movie.</h2>
                <p>Enter the six-character code from your host. You’ll open the same movie or episode and follow their playback.</p>
              </div>
              <form className={styles.roomForm} onSubmit={joinRoom}>
                <label htmlFor="friends-watch-room-code">Room code</label>
                <input id="friends-watch-room-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="ABC123" maxLength={6} autoComplete="off" />
                {error ? <p className={styles.roomError} role="alert">{error}</p> : null}
                <button type="submit" disabled={code.length !== 6 || busy}>{busy ? "Joining room…" : "Join room"}</button>
              </form>
              <p className={styles.roomFootnote}>To host, open a movie or episode and choose <strong>Create room</strong> below the player.</p>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
