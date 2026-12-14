"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./FriendsPanel.module.css";

const API = "/api/social";

type SocialUser = { id: string; username: string; online?: boolean; lastSeenAt?: string | null; unread?: number; match?: number | null };
type FriendRequest = { id: string; userId: string; username: string; createdAt: string };
type Suggestion = {
  id: string;
  fromUsername: string;
  title: { title?: string; posterUrl?: string | null; mediaType?: string } | null;
  message: string;
  seen: boolean;
  createdAt: string;
  reaction?: string | null;
  saved?: boolean;
};
type PartyInvite = { id: string; code: string; title: { title?: string } | null; fromUsername: string; createdAt: string };
type PartySummary = { code: string; state: string; title: { title?: string } | null; hostUsername: string };
type PartyMessage = { id: string; username: string; body: string; createdAt: string };
type PartyInfo = {
  code: string;
  isHost: boolean;
  hostId: string;
  title: { title?: string; posterUrl?: string | null } | null;
  episode: { season: number; episode: number; name: string } | null;
  state: "playing" | "paused";
  positionSeconds: number;
  serverNow: number;
  members: Array<{ id: string; username: string }>;
  messages: PartyMessage[];
};
type SocialPayload = {
  user: { id: string; email: string; username: string | null; avatarColor?: string | null; bio?: string | null };
  friends: SocialUser[];
  requests: { incoming: FriendRequest[]; outgoing: FriendRequest[] };
  suggestions: Suggestion[];
  invites: PartyInvite[];
  notifications: Array<{ id: string; kind: string; payload: { username?: string; title?: string; code?: string }; seen: boolean; createdAt: string }>;
  parties: PartySummary[];
  groups?: Array<{ id: string; name: string; ownerId: string; memberCount: number }>;
  circleTrending?: Array<{ title: string; count: number }>;
};

export type SuggestableTitle = {
  id: number;
  mediaType: "movie" | "tv";
  title: string;
  year?: string | number | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
} | null;

const initials = (name: string) => name.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
const avatarHue = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return hash;
};

function Avatar({ name, online }: { name: string; online?: boolean }) {
  return (
    <span className={styles.avatar} style={{ background: `hsl(${avatarHue(name)} 42% 26%)` }}>
      {initials(name)}
      {online !== undefined ? <i className={`${styles.presence} ${online ? styles.presenceOnline : ""}`} aria-label={online ? "Online" : "Offline"} /> : null}
    </span>
  );
}

const titleOf = (value: unknown) => {
  if (value && typeof value === "object" && "title" in value) return String((value as { title?: unknown }).title ?? "");
  return "";
};

export default function FriendsPanel({ currentTitle }: { currentTitle: SuggestableTitle }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"friends" | "requests" | "inbox" | "parties" | "groups">("friends");
  const [data, setData] = useState<SocialPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [usernameDraft, setUsernameDraft] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<SocialUser[]>([]);
  const [partyCode, setPartyCode] = useState("");
  const [activeParty, setActiveParty] = useState<PartyInfo | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const [chatWith, setChatWith] = useState<{ id: string; username: string } | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; fromUsername: string; mine: boolean; body: string; createdAt: string }>>([]);
  const [dmDraft, setDmDraft] = useState("");
  const [groupChat, setGroupChat] = useState<{ id: string; name: string; members: Array<{ id: string; username: string }> } | null>(null);
  const [groupMessages, setGroupMessages] = useState<Array<{ id: string; fromUsername: string; mine: boolean; body: string; createdAt: string }>>([]);
  const [groupDraft, setGroupDraft] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(false);
  const lastAlertRef = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API, { cache: "no-store" });
      if (response.status === 401) {
        setData(null);
        return;
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? `Could not load friends (${response.status}).`);
      setData(body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load friends.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadParty = useCallback(async (code: string) => {
    const response = await fetch(`${API}?party=${encodeURIComponent(code)}`, { cache: "no-store" });
    if (response.ok) {
      const body = await response.json();
      setActiveParty(body.party);
    } else if (response.status === 404) {
      setActiveParty(null);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const loadChat = useCallback(async (friendId: string) => {
    const response = await fetch(`${API}?chat=${encodeURIComponent(friendId)}`, { cache: "no-store" });
    if (response.ok) setMessages((await response.json()).messages ?? []);
  }, []);

  useEffect(() => {
    if (!chatWith) return;
    const friendId = chatWith.id;
    void loadChat(friendId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadChat(friendId);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [chatWith, loadChat]);

  const loadGroup = useCallback(async (groupId: string) => {
    const response = await fetch(`${API}?group=${encodeURIComponent(groupId)}`, { cache: "no-store" });
    if (response.ok) {
      const body = await response.json();
      setGroupChat(body.group);
      setGroupMessages(body.messages ?? []);
    }
  }, []);

  useEffect(() => {
    if (!groupChat) return;
    const groupId = groupChat.id;
    void loadGroup(groupId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadGroup(groupId);
    }, 1500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupChat?.id, loadGroup]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  // live badge + gentle toast while the panel is closed
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const response = await fetch(API, { cache: "no-store" }).catch(() => null);
      if (!response || !response.ok) return;
      const payload = await response.json();
      const unseenCount = (payload.notifications ?? []).filter((item: { seen: boolean }) => !item.seen).length;
      const unreadMessages = (payload.friends ?? []).reduce((sum: number, friend: SocialUser) => sum + (friend.unread ?? 0), 0);
      const inviteCount = (payload.invites ?? []).length;
      const total = unseenCount + unreadMessages + inviteCount;
      if (total > lastAlertRef.current && !openRef.current) {
        setToast(unreadMessages ? `New message${unreadMessages > 1 ? "s" : ""} in Friends` : "New activity in Friends");
      }
      lastAlertRef.current = total;
      if (!openRef.current) setData(payload);
    };
    const timer = window.setInterval(check, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // keep the party lobby in sync (server clock keeps everyone on the same second)
  const activePartyCode = activeParty?.code ?? null;
  useEffect(() => {
    if (!activePartyCode) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadParty(activePartyCode);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activePartyCode, loadParty]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeParty?.messages.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // invite link: /account?party=CODE
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("party");
    if (!code) return;
    setPartyCode(code.toUpperCase());
    setTab("parties");
    setOpen(true);
    setNotice(`You were invited to party ${code.toUpperCase()}.`);
  }, []);

  const post = useCallback(async (payload: Record<string, unknown>, options: { refresh?: boolean } = {}) => {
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
    if (options.refresh !== false) await refresh();
    return body;
  }, [refresh]);

  const searchUsers = useCallback(async (term: string) => {
    if (!term.trim()) {
      setSearchResults([]);
      return;
    }
    const response = await fetch(`${API}?q=${encodeURIComponent(term.trim())}`, { cache: "no-store" });
    if (response.ok) setSearchResults((await response.json()).results ?? []);
  }, []);

  const searchTimer = useRef<number | undefined>(undefined);
  const onSearchChange = (value: string) => {
    setSearchTerm(value);
    if (searchTimer.current !== undefined) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => void searchUsers(value), 250);
  };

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

  const hostUpdate = (state: "playing" | "paused") => {
    if (!activeParty) return;
    void post({ action: "party_update", code: activeParty.code, state, positionSeconds: activeParty.positionSeconds });
  };

  const sendChat = () => {
    const text = chatDraft.trim();
    if (!activeParty || !text) return;
    const code = activeParty.code;
    setChatDraft("");
    void post({ action: "party_chat", code, body: text }, { refresh: false }).then(() => loadParty(code));
  };

  const sendDm = () => {
    const text = dmDraft.trim();
    if (!chatWith || !text) return;
    const friendId = chatWith.id;
    const temp = { id: `temp-${Date.now()}`, fromUsername: "You", mine: true, body: text, createdAt: new Date().toISOString() };
    setMessages((current) => [...current, temp]);
    setDmDraft("");
    void post({ action: "dm_send", friendId, body: text }, { refresh: false }).then((body) => {
      if (body) void loadChat(friendId);
      else setMessages((current) => current.filter((message) => message.id !== temp.id));
    });
  };

  const sendGroupMessage = () => {
    const text = groupDraft.trim();
    if (!groupChat || !text) return;
    const groupId = groupChat.id;
    const temp = { id: `temp-${Date.now()}`, fromUsername: "You", mine: true, body: text, createdAt: new Date().toISOString() };
    setGroupMessages((current) => [...current, temp]);
    setGroupDraft("");
    void post({ action: "group_message", groupId, body: text }, { refresh: false }).then((body) => {
      if (body) void loadGroup(groupId);
      else setGroupMessages((current) => current.filter((message) => message.id !== temp.id));
    });
  };

  const inviteToParty = (friendId: string) => {
    if (!activeParty) return;
    void post({ action: "party_invite", code: activeParty.code, friendIds: [friendId] }).then(() => setNotice("Invite sent."));
  };

  const copyPartyLink = () => {
    if (!activeParty) return;
    const link = `${window.location.origin}/account/?party=${activeParty.code}`;
    navigator.clipboard?.writeText(link).then(() => setNotice("Invite link copied.")).catch(() => setNotice(link));
  };

  const incoming = data?.requests.incoming ?? [];
  const invites = data?.invites ?? [];
  const unseen = data?.suggestions.filter((item) => !item.seen).length ?? 0;
  const badge = incoming.length + invites.length + unseen;

  return (
    <div className={styles.root} ref={rootRef}>
      <button type="button" className={styles.trigger} onClick={() => setOpen((value) => !value)} aria-label="Friends" aria-expanded={open}>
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
          <span className={styles.handle} aria-hidden="true" />
          <header className={styles.panelHeader}>
            <div>
              <p className={styles.eyebrow}>{activeParty ? "Watch together" : "Your circle"}</p>
              <h2>{activeParty ? titleOf(activeParty.title) || "Party" : data?.user.username ? `@${data.user.username}` : "Friends"}</h2>
            </div>
            <div className={styles.headerActions}>
              {loading ? <span className={styles.loadingDot} aria-label="Loading" /> : null}
              <button type="button" className={styles.closeButton} onClick={() => setOpen(false)} aria-label="Close friends">×</button>
            </div>
          </header>

          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {notice ? <p className={styles.notice} role="status" onClick={() => setNotice("")}>{notice}</p> : null}

          {data && !data.user.username ? (
            <section className={styles.section}>
              <h3>Claim your username</h3>
              <p className={styles.hint}>Friends find you by this name - it must be unique.</p>
              <form className={styles.inlineForm} onSubmit={(event) => { event.preventDefault(); void post({ action: "set_username", username: usernameDraft }); }}>
                <input value={usernameDraft} onChange={(event) => setUsernameDraft(event.target.value)} placeholder="e.g. ardi_films" maxLength={24} aria-label="Username" />
                <button type="submit">Save</button>
              </form>
            </section>
          ) : null}

          {activeParty ? (
            <div className={styles.lobby}>
              <div className={styles.partyCodeRow}>
                <code className={styles.partyCode}>{activeParty.code}</code>
                <button type="button" onClick={copyPartyLink}>Copy invite link</button>
              </div>
              {activeParty.episode ? <p className={styles.hint}>S{activeParty.episode.season}E{activeParty.episode.episode} · {activeParty.episode.name}</p> : null}
              <div className={styles.memberRow}>
                {activeParty.members.map((member) => <Avatar key={member.id} name={member.username} />)}
                <span className={styles.hint}>{activeParty.members.length} watching</span>
              </div>
              {activeParty.isHost && data?.friends.length ? (
                <div className={styles.inviteRow}>
                  {data.friends.map((friend) => (
                    <button key={friend.id} type="button" onClick={() => inviteToParty(friend.id)}>+ @{friend.username}</button>
                  ))}
                </div>
              ) : null}
              {activeParty.isHost ? (
                <div className={styles.hostControls}>
                  <button type="button" onClick={() => hostUpdate("playing")} disabled={activeParty.state === "playing"}>▶ Play all</button>
                  <button type="button" onClick={() => hostUpdate("paused")} disabled={activeParty.state === "paused"}>⏸ Pause all</button>
                  <span className={styles.hint}>at {Math.floor(activeParty.positionSeconds / 60)}:{String(Math.floor(activeParty.positionSeconds % 60)).padStart(2, "0")}</span>
                </div>
              ) : (
                <p className={styles.hint}>Only the host controls playback · {activeParty.state === "playing" ? "playing" : "paused"}</p>
              )}
              <div className={styles.chat}>
                {activeParty.messages.map((message) => (
                  <p key={message.id}><b>@{message.username}</b> {message.body}</p>
                ))}
                <div ref={chatEndRef} />
              </div>
              <form className={styles.inlineForm} onSubmit={(event) => { event.preventDefault(); sendChat(); }}>
                <input value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder="Message the party" maxLength={280} aria-label="Party message" />
                <button type="submit">Send</button>
              </form>
              <button type="button" className={styles.ghostWide} onClick={() => { void post({ action: "party_leave", code: activeParty.code }); setActiveParty(null); }}>Leave party</button>
            </div>
          ) : chatWith ? (
            <div className={styles.chatView}>
              <button type="button" className={styles.backLink} onClick={() => setChatWith(null)}>← Back</button>
              <h3 className={styles.listHeading}>@{chatWith.username}</h3>
              <div className={styles.chat}>
                {messages.map((message) => (
                  <p key={message.id} className={message.mine ? styles.mine : ""}>
                    <b>@{message.fromUsername}</b> {message.body}
                    <small className={styles.time}>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                  </p>
                ))}
                <div ref={chatEndRef} />
              </div>
              <form className={styles.inlineForm} onSubmit={(event) => { event.preventDefault(); sendDm(); }}>
                <input value={dmDraft} onChange={(event) => setDmDraft(event.target.value)} placeholder="Message" maxLength={500} aria-label="Message" />
                <button type="submit">Send</button>
              </form>
            </div>
          ) : groupChat ? (
            <div className={styles.chatView}>
              <button type="button" className={styles.backLink} onClick={() => setGroupChat(null)}>← Back</button>
              <h3 className={styles.listHeading}>{groupChat.name} <span className={styles.hint}>{groupChat.members.length} members</span></h3>
              <div className={styles.memberRow}>
                {groupChat.members.map((member) => <Avatar key={member.id} name={member.username} />)}
              </div>
              {data?.friends.filter((friend) => !groupChat.members.some((member) => member.id === friend.id)).length ? (
                <div className={styles.inviteRow}>
                  {data.friends.filter((friend) => !groupChat.members.some((member) => member.id === friend.id)).map((friend) => (
                    <button key={friend.id} type="button" onClick={() => void post({ action: "group_add", groupId: groupChat.id, friendId: friend.id }).then(() => loadGroup(groupChat.id))}>+ @{friend.username}</button>
                  ))}
                </div>
              ) : null}
              <div className={styles.chat}>
                {groupMessages.map((message) => (
                  <p key={message.id} className={message.mine ? styles.mine : ""}>
                    <b>@{message.fromUsername}</b> {message.body}
                    <small className={styles.time}>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                  </p>
                ))}
              </div>
              <form className={styles.inlineForm} onSubmit={(event) => { event.preventDefault(); sendGroupMessage(); }}>
                <input value={groupDraft} onChange={(event) => setGroupDraft(event.target.value)} placeholder="Message group" maxLength={500} aria-label="Group message" />
                <button type="submit">Send</button>
              </form>
              <button type="button" className={styles.ghostWide} onClick={() => { void post({ action: "group_leave", groupId: groupChat.id }); setGroupChat(null); }}>Leave group</button>
            </div>
          ) : (
            <>
              <nav className={styles.tabs} aria-label="Friends sections">
                {(["friends", "requests", "inbox", "parties", "groups"] as const).map((key) => (
                  <button key={key} type="button" className={tab === key ? styles.tabActive : ""} onClick={() => setTab(key)}>
                    {key === "friends" ? "Friends" : key === "requests" ? "Requests" : key === "inbox" ? "Inbox" : key === "parties" ? "Parties" : "Groups"}
                    {key === "requests" && incoming.length ? <i>{incoming.length}</i> : null}
                    {key === "inbox" && (unseen + invites.length) ? <i>{unseen + invites.length}</i> : null}
                  </button>
                ))}
              </nav>

              {tab === "friends" ? (
                <section className={styles.section}>
                  <div className={styles.inlineForm}>
                    <input value={searchTerm} onChange={(event) => onSearchChange(event.target.value)} placeholder="Search by username" maxLength={24} aria-label="Search usernames" />
                  </div>
                  {searchResults.length ? (
                    <ul className={styles.peopleList}>
                      {searchResults.map((person) => (
                        <li key={person.id}>
                          <span className={styles.person}><Avatar name={person.username} />@{person.username}</span>
                          <button type="button" onClick={() => void post({ action: "send_request", username: person.username })}>Add</button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <h3 className={styles.listHeading}>My friends</h3>
                  {data?.friends.length ? (
                    <ul className={styles.peopleList}>
                      {data.friends.map((friend) => (
                        <li key={friend.id}>
                          <span className={styles.person}>
                            <Avatar name={friend.username} online={friend.online} />
                            <button type="button" className={styles.personName} onClick={() => setChatWith({ id: friend.id, username: friend.username })}>
                              @{friend.username}
                              {friend.unread ? <i className={styles.unreadDot}>{friend.unread}</i> : null}
                            </button>
                            {friend.match != null ? <small>{friend.match}% match</small> : null}
                          </span>
                          <span className={styles.rowButtons}>
                            {currentTitle ? <button type="button" onClick={() => suggestCurrent(friend.id)} title={`Suggest ${currentTitle.title}`}>Suggest</button> : null}
                            <button type="button" className={styles.ghost} onClick={() => void post({ action: "remove_friend", friendId: friend.id })}>Remove</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No friends yet - search a username above.</p>}
                </section>
              ) : null}

              {tab === "requests" ? (
                <section className={styles.section}>
                  <h3>Incoming</h3>
                  {incoming.length ? (
                    <ul className={styles.peopleList}>
                      {incoming.map((request) => (
                        <li key={request.id}>
                          <span className={styles.person}><Avatar name={request.username} />@{request.username}</span>
                          <span className={styles.rowButtons}>
                            <button type="button" onClick={() => void post({ action: "respond_request", requestId: request.id, accept: true })}>Accept</button>
                            <button type="button" className={styles.ghost} onClick={() => void post({ action: "respond_request", requestId: request.id, accept: false })}>Decline</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No incoming requests.</p>}
                  <h3 className={styles.listHeading}>Sent</h3>
                  {data?.requests.outgoing.length ? (
                    <ul className={styles.peopleList}>
                      {data.requests.outgoing.map((request) => (
                        <li key={request.id}><span className={styles.person}><Avatar name={request.username} />@{request.username}</span><span className={styles.hint}>pending</span></li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No pending requests.</p>}
                </section>
              ) : null}

              {tab === "inbox" ? (
                <section className={styles.section}>
                  <h3>Party invites</h3>
                  {invites.length ? (
                    <ul className={styles.peopleList}>
                      {invites.map((invite) => (
                        <li key={invite.id}>
                          <span><b>{titleOf(invite.title) || "A title"}</b><small> from @{invite.fromUsername}</small></span>
                          <span className={styles.rowButtons}>
                            <button type="button" onClick={() => void post({ action: "party_respond", inviteId: invite.id, accept: true }).then(() => loadParty(invite.code))}>Join</button>
                            <button type="button" className={styles.ghost} onClick={() => void post({ action: "party_respond", inviteId: invite.id, accept: false })}>Decline</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No party invites.</p>}
                  <h3 className={styles.listHeading}>Suggested to you</h3>
                  {data?.suggestions.length ? (
                    <ul className={styles.peopleList}>
                      {data.suggestions.slice(0, 8).map((suggestion) => (
                        <li key={suggestion.id}>
                          <span><b>{suggestion.title?.title ?? "A title"}</b><small> from @{suggestion.fromUsername}</small></span>
                          <span className={styles.rowButtons}>
                            <button type="button" className={suggestion.reaction === "love" ? styles.reacted : ""} aria-label="Love it" onClick={() => void post({ action: "suggest_react", suggestionId: suggestion.id, reaction: "love" })}>❤</button>
                            <button type="button" className={suggestion.reaction === "meh" ? styles.reacted : ""} aria-label="Not for me" onClick={() => void post({ action: "suggest_react", suggestionId: suggestion.id, reaction: "meh" })}>👎</button>
                            <button type="button" className={suggestion.saved ? styles.reacted : ""} onClick={() => void post({ action: "suggest_save", suggestionId: suggestion.id, saved: !suggestion.saved })}>{suggestion.saved ? "Saved" : "Save"}</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No suggestions yet.</p>}
                  {unseen ? <button type="button" className={styles.linkButton} onClick={() => void post({ action: "mark_suggestions_seen" })}>Mark all as seen</button> : null}
                  <h3 className={styles.listHeading}>Activity</h3>
                  {data?.notifications.length ? (
                    <ul className={styles.activityList}>
                      {data.notifications.slice(0, 8).map((item) => (
                        <li key={item.id}>
                          {item.kind === "friend_request" ? `@${item.payload.username ?? "someone"} sent you a friend request`
                            : item.kind === "friend_accept" ? `@${item.payload.username ?? "someone"} accepted your request`
                            : item.kind === "suggestion" ? `@${item.payload.username ?? "someone"} suggested ${item.payload.title ?? "a title"}`
                            : item.kind === "party_invite" ? `@${item.payload.username ?? "someone"} invited you to a party`
                            : "New activity"}
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No activity yet.</p>}
                  <h3 className={styles.listHeading}>Trending in your circle</h3>
                  {data?.circleTrending?.length ? (
                    <ul className={styles.activityList}>
                      {data.circleTrending.map((item) => <li key={item.title}>{item.title} · shared {item.count}×</li>)}
                    </ul>
                  ) : <p className={styles.hint}>Nothing trending yet.</p>}
                </section>
              ) : null}

              {tab === "parties" ? (
                <section className={styles.section}>
                  {data?.parties.length ? (
                    <ul className={styles.peopleList}>
                      {data.parties.map((party) => (
                        <li key={party.code}>
                          <span><b>{titleOf(party.title) || "Party"}</b><small> hosted by @{party.hostUsername}</small></span>
                          <span className={styles.rowButtons}>
                            <button type="button" onClick={() => void loadParty(party.code)}>Open</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No active parties.</p>}
                  <form className={styles.inlineForm} onSubmit={(event) => { event.preventDefault(); void post({ action: "party_join", code: partyCode }).then(() => loadParty(partyCode)); }}>
                    <input value={partyCode} onChange={(event) => setPartyCode(event.target.value.toUpperCase())} placeholder="Party code" maxLength={6} aria-label="Party code" />
                    <button type="submit">Join</button>
                  </form>
                  {currentTitle ? (
                    <button
                      type="button"
                      className={styles.primaryWide}
                      onClick={() => void post({
                        action: "party_create",
                        title: {
                          id: currentTitle.id,
                          mediaType: currentTitle.mediaType,
                          title: currentTitle.title,
                          year: currentTitle.year ?? null,
                          posterUrl: currentTitle.posterUrl ?? null,
                          backdropUrl: currentTitle.backdropUrl ?? null,
                        },
                      }).then((body) => { if (body?.code) void loadParty(body.code); })}
                    >
                      Host {currentTitle.title}
                    </button>
                  ) : <p className={styles.hint}>Open a movie or series to host a party.</p>}
                </section>
              ) : null}

              {tab === "groups" ? (
                <section className={styles.section}>
                  <h3>Your groups</h3>
                  {data?.groups?.length ? (
                    <ul className={styles.peopleList}>
                      {data.groups.map((group) => (
                        <li key={group.id}>
                          <span><b>{group.name}</b><small> {group.memberCount} members</small></span>
                          <button type="button" onClick={() => void loadGroup(group.id)}>Open</button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={styles.hint}>No groups yet.</p>}
                  <h3 className={styles.listHeading}>New group</h3>
                  <div className={styles.inlineForm}>
                    <input value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} placeholder="Group name" maxLength={60} aria-label="Group name" />
                  </div>
                  {data?.friends.length ? (
                    <div className={styles.inviteRow}>
                      {data.friends.map((friend) => (
                        <button
                          key={friend.id}
                          type="button"
                          className={newGroupMembers.includes(friend.id) ? styles.chipActive : ""}
                          onClick={() => setNewGroupMembers((current) => current.includes(friend.id) ? current.filter((id) => id !== friend.id) : [...current, friend.id])}
                        >
                          @{friend.username}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className={styles.primaryWide}
                    onClick={() => void post({ action: "group_create", name: newGroupName, memberIds: newGroupMembers }).then((body) => {
                      setNewGroupName("");
                      setNewGroupMembers([]);
                      if (body?.groupId) void loadGroup(String(body.groupId));
                    })}
                  >
                    Create group
                  </button>
                </section>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      {toast ? (
        <button type="button" className={styles.toast} onClick={() => { setToast(""); setOpen(true); setTab("inbox"); }}>
          {toast}
        </button>
      ) : null}
    </div>
  );
}
