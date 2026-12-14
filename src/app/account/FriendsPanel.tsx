"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./FriendsPanel.module.css";

const API = "/api/social";

type SocialUser = { id: string; username: string };
type FriendRequest = { id: string; userId: string; username: string; createdAt: string };
type Suggestion = {
  id: string;
  fromUsername: string;
  title: { title?: string; posterUrl?: string | null; mediaType?: string } | null;
  message: string;
  seen: boolean;
  createdAt: string;
};
type Party = { code: string; state: string; title: { title?: string } | null; hostUsername: string };
type SocialPayload = {
  user: { id: string; email: string; username: string | null };
  friends: SocialUser[];
  requests: { incoming: FriendRequest[]; outgoing: FriendRequest[] };
  suggestions: Suggestion[];
  parties: Party[];
};

export type SuggestableTitle = {
  id: number;
  mediaType: "movie" | "tv";
  title: string;
  year?: string | number | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
} | null;

export default function FriendsPanel({ currentTitle }: { currentTitle: SuggestableTitle }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<SocialPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [usernameDraft, setUsernameDraft] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<SocialUser[]>([]);
  const [partyCode, setPartyCode] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API, { cache: "no-store" });
      if (response.status === 401) {
        setData(null);
        return;
      }
      if (!response.ok) throw new Error("Could not load friends.");
      setData(await response.json());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load friends.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    setError("");
    const response = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body?.error ?? "Something went wrong.");
      return null;
    }
    await refresh();
    return body;
  }, [refresh]);

  const searchUsers = useCallback(async (term: string) => {
    setSearchTerm(term);
    if (!term.trim()) {
      setSearchResults([]);
      return;
    }
    const response = await fetch(`${API}?q=${encodeURIComponent(term.trim())}`, { cache: "no-store" });
    if (response.ok) setSearchResults((await response.json()).results ?? []);
  }, []);

  const suggestCurrent = (friendId: string) => {
    if (!currentTitle) return;
    void post({
      action: "suggest_title",
      friendId,
      title: {
        id: currentTitle.id,
        mediaType: currentTitle.mediaType,
        title: currentTitle.title,
        year: currentTitle.year ?? null,
        posterUrl: currentTitle.posterUrl ?? null,
        backdropUrl: currentTitle.backdropUrl ?? null,
      },
    });
  };

  const incoming = data?.requests.incoming ?? [];
  const unseen = data?.suggestions.filter((item) => !item.seen).length ?? 0;
  const badge = incoming.length + unseen;

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((value) => !value)}
        aria-label="Friends"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="8.5" r="3.2" />
          <path d="M3.4 19.5c.5-3.2 2.7-5 5.6-5s5.1 1.8 5.6 5" />
          <circle cx="17" cy="9.5" r="2.5" />
          <path d="M15.5 14.6c2.6-.3 4.6 1.3 5.1 4.2" />
        </svg>
        {badge ? <span className={styles.badge}>{badge > 9 ? "9+" : badge}</span> : null}
      </button>

      {open ? (
        <div className={styles.panel} role="dialog" aria-label="Friends">
          <header className={styles.panelHeader}>
            <div>
              <p className={styles.eyebrow}>Your circle</p>
              <h2>{data?.user.username ? `@${data.user.username}` : "Friends"}</h2>
            </div>
            {loading ? <span className={styles.loadingDot} aria-label="Loading" /> : null}
          </header>

          {error ? <p className={styles.error} role="alert">{error}</p> : null}

          {data && !data.user.username ? (
            <section className={styles.section}>
              <h3>Claim your username</h3>
              <p className={styles.hint}>Friends find you by this name - it must be unique.</p>
              <form
                className={styles.inlineForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void post({ action: "set_username", username: usernameDraft });
                }}
              >
                <input
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value)}
                  placeholder="e.g. ardi_films"
                  maxLength={24}
                  aria-label="Username"
                />
                <button type="submit">Save</button>
              </form>
            </section>
          ) : null}

          {data?.user.username ? (
            <section className={styles.section}>
              <h3>Find people</h3>
              <div className={styles.inlineForm}>
                <input
                  value={searchTerm}
                  onChange={(event) => void searchUsers(event.target.value)}
                  placeholder="Search by username"
                  maxLength={24}
                  aria-label="Search usernames"
                />
              </div>
              {searchResults.length ? (
                <ul className={styles.peopleList}>
                  {searchResults.map((person) => (
                    <li key={person.id}>
                      <span>@{person.username}</span>
                      <button type="button" onClick={() => void post({ action: "send_request", username: person.username })}>Add</button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {incoming.length ? (
            <section className={styles.section}>
              <h3>Requests</h3>
              <ul className={styles.peopleList}>
                {incoming.map((request) => (
                  <li key={request.id}>
                    <span>@{request.username}</span>
                    <span className={styles.rowButtons}>
                      <button type="button" onClick={() => void post({ action: "respond_request", requestId: request.id, accept: true })}>Accept</button>
                      <button type="button" className={styles.ghost} onClick={() => void post({ action: "respond_request", requestId: request.id, accept: false })}>Decline</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data?.friends.length ? (
            <section className={styles.section}>
              <h3>Friends</h3>
              <ul className={styles.peopleList}>
                {data.friends.map((friend) => (
                  <li key={friend.id}>
                    <span>@{friend.username}</span>
                    <span className={styles.rowButtons}>
                      {currentTitle ? <button type="button" onClick={() => suggestCurrent(friend.id)} title={`Suggest ${currentTitle.title}`}>Suggest</button> : null}
                      <button type="button" className={styles.ghost} onClick={() => void post({ action: "remove_friend", friendId: friend.id })}>Remove</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data?.suggestions.length ? (
            <section className={styles.section}>
              <h3>Suggested to you</h3>
              <ul className={styles.peopleList}>
                {data.suggestions.slice(0, 6).map((suggestion) => (
                  <li key={suggestion.id}>
                    <span>
                      <b>{suggestion.title?.title ?? "A title"}</b>
                      <small> from @{suggestion.fromUsername}</small>
                    </span>
                  </li>
                ))}
              </ul>
              {unseen ? (
                <button type="button" className={styles.linkButton} onClick={() => void post({ action: "mark_suggestions_seen" })}>Mark as seen</button>
              ) : null}
            </section>
          ) : null}

          <section className={styles.section}>
            <h3>Watch together</h3>
            {data?.parties.length ? (
              <ul className={styles.peopleList}>
                {data.parties.map((party) => (
                  <li key={party.code}>
                    <span><b>{party.title?.title ?? "Party"}</b><small> hosted by @{party.hostUsername}</small></span>
                    <code>{party.code}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.hint}>Host a title or join a friend&apos;s party.</p>
            )}
            <form
              className={styles.inlineForm}
              onSubmit={(event) => {
                event.preventDefault();
                void post({ action: "party_join", code: partyCode });
              }}
            >
              <input value={partyCode} onChange={(event) => setPartyCode(event.target.value.toUpperCase())} placeholder="Party code" maxLength={6} aria-label="Party code" />
              <button type="submit">Join</button>
            </form>
            {currentTitle ? (
              <button
                type="button"
                className={styles.primaryWide}
                onClick={() => void post({ action: "party_create", title: { id: currentTitle.id, mediaType: currentTitle.mediaType, title: currentTitle.title, year: currentTitle.year ?? null, posterUrl: currentTitle.posterUrl ?? null, backdropUrl: currentTitle.backdropUrl ?? null } })}
              >
                Host {currentTitle.title}
              </button>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
