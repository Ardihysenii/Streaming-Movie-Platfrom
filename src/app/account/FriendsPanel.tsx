"use client";

import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./FriendsPanel.module.css";

const API = "/api/social";
const CHAT_POLL = 900;
const SOCIAL_POLL = 7000;

type Tab = "people" | "requests" | "activity";
type SocialUser = {
  id: string;
  username: string;
  online?: boolean;
  lastSeenAt?: string | null;
  unread?: number;
  avatarColor?: string | null;
  bio?: string | null;
  lastMessage?: string | null;
  lastAt?: string | null;
  mutual?: number;
};
type FriendRequest = { id: string; userId: string; username: string; createdAt: string };
type NotificationItem = { id: string; kind: string; payload: { username?: string; fromUsername?: string; title?: string }; seen: boolean; createdAt: string };
type Suggestion = { id: string; fromUsername: string; title: { title?: string; posterUrl?: string | null } | null; message: string; seen: boolean; createdAt: string };
type SocialPayload = {
  user: { id: string; email: string; username: string | null; avatarColor?: string | null; bio?: string | null };
  friends: SocialUser[];
  suggestedPeople?: SocialUser[];
  requests: { incoming: FriendRequest[]; outgoing: FriendRequest[] };
  notifications: NotificationItem[];
  suggestions: Suggestion[];
  invites: Array<{ id: string; fromUsername: string; title: { title?: string } | null; createdAt: string }>;
};
type ChatMessage = { id: string; fromUsername: string; mine: boolean; body: string; createdAt: string; status?: "sent" | "seen"; pending?: boolean };
type SuggestableTitle = { id: number; mediaType: "movie" | "tv"; title: string; year?: string | number | null; posterUrl?: string | null; backdropUrl?: string | null } | null;

type SearchResult = SocialUser;

const initials = (name: string) => name.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
const hue = (name: string) => [...name].reduce((value, char) => (value + char.charCodeAt(0) * 17) % 360, 0);
const ago = (value?: string | null) => {
  if (!value) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 45) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
};
const clock = (value: string) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const titleText = (value: unknown) => (value && typeof value === "object" && "title" in value ? String((value as { title?: unknown }).title ?? "") : "");

function Avatar({ user, online, size = "md" }: { user: Pick<SocialUser, "username" | "avatarColor">; online?: boolean; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`${styles.avatar} ${styles[`avatar${size[0].toUpperCase()}${size.slice(1)}`]}`} style={{ background: user.avatarColor ?? `hsl(${hue(user.username)} 52% 38%)` }}>
      {initials(user.username)}
      {online !== undefined ? <i className={online ? styles.online : styles.offline} /> : null}
    </span>
  );
}

function Icon({ name }: { name: "users" | "search" | "back" | "send" | "close" | "bell" | "plus" | "check" | "more" }) {
  const common = { viewBox: "0 0 24 24", className: styles.icon, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "users") return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 19c.5-3.2 2.5-5 6-5s5.5 1.8 6 5M16 6.2a3 3 0 010 5.6M17 14.5c2 .6 3.4 2 4 4.5" /></svg>;
  if (name === "search") return <svg {...common}><circle cx="10.8" cy="10.8" r="6.2" /><path d="m16 16 4.2 4.2" /></svg>;
  if (name === "back") return <svg {...common}><path d="m15 5-7 7 7 7" /></svg>;
  if (name === "send") return <svg {...common}><path d="m4 12 16-7-5 16-3.4-6.1L4 12Z" /><path d="m11.6 14.9 8.1-9.4" /></svg>;
  if (name === "close") return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>;
  if (name === "bell") return <svg {...common}><path d="M18 9a6 6 0 0 0-12 0c0 6-3 7-3 8h18c0-1-3-2-3-8M10 21h4" /></svg>;
  if (name === "plus") return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === "check") return <svg {...common}><path d="m5 12 4.5 4.5L19 7" /></svg>;
  return <svg {...common}><path d="M12 6h.01M12 12h.01M12 18h.01" strokeWidth="3" /></svg>;
}

export default function FriendsPanel({ currentTitle }: { currentTitle: SuggestableTitle }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("people");
  const [data, setData] = useState<SocialPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [requesting, setRequesting] = useState<string[]>([]);
  const [chatWith, setChatWith] = useState<SocialUser | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [alerts, setAlerts] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const activeChatRef = useRef<string | null>(null);
  const searchTimer = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    setError("");
    try {
      const response = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body?.error ?? "Something went wrong.");
        return null;
      }
      return body;
    } catch {
      setError("Connection lost. Try again.");
      return null;
    }
  }, []);

  const loadSocial = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const response = await fetch(API, { cache: "no-store" }).catch(() => null);
    if (response?.ok) setData((await response.json().catch(() => null)) as SocialPayload | null);
    else if (!silent) setError("Could not load your circle.");
    setLoading(false);
  }, []);

  const loadChat = useCallback(async (friendId: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const response = await fetch(`${API}?chat=${encodeURIComponent(friendId)}`, { cache: "no-store", signal: controller.signal }).catch(() => null);
    if (!response?.ok || controller.signal.aborted || activeChatRef.current !== friendId) return;
    const body = await response.json().catch(() => null);
    if (!body?.messages || activeChatRef.current !== friendId) return;
    setMessages(body.messages as ChatMessage[]);
    setData((current) => current ? { ...current, friends: current.friends.map((friend) => friend.id === friendId ? { ...friend, unread: 0 } : friend) } : current);
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadSocial();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" && !chatWith) void loadSocial(true); }, SOCIAL_POLL);
    return () => window.clearInterval(timer);
  }, [open, chatWith, loadSocial]);

  useEffect(() => {
    if (!chatWith) return;
    activeChatRef.current = chatWith.id;
    void loadChat(chatWith.id);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadChat(chatWith.id); }, CHAT_POLL);
    return () => { window.clearInterval(timer); abortRef.current?.abort(); activeChatRef.current = null; };
  }, [chatWith, loadChat]);

  useEffect(() => {
    if (!open || !streamRef.current) return;
    streamRef.current.scrollTop = streamRef.current.scrollHeight;
  }, [messages.length, open, chatWith]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    if (!("Notification" in window)) { setPermission("unsupported"); return; }
    setPermission(window.Notification.permission);
    setAlerts(window.Notification.permission === "granted");
  }, []);

  const friendIds = useMemo(() => new Set((data?.friends ?? []).map((friend) => friend.id)), [data?.friends]);
  const unread = useMemo(() => (data?.friends ?? []).reduce((sum, friend) => sum + (friend.unread ?? 0), 0), [data?.friends]);
  const incoming = data?.requests.incoming ?? [];
  const activity = [...(data?.notifications ?? []), ...(data?.suggestions ?? [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const badge = unread + incoming.length;
  const filteredFriends = useMemo(() => {
    const term = query.trim().toLowerCase();
    return [...(data?.friends ?? [])].filter((friend) => !term || friend.username.toLowerCase().includes(term)).sort((a, b) => (b.unread ?? 0) - (a.unread ?? 0) || new Date(b.lastAt ?? 0).getTime() - new Date(a.lastAt ?? 0).getTime());
  }, [data?.friends, query]);

  const searchUsers = (value: string) => {
    setQuery(value);
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    if (!value.trim()) { setResults([]); return; }
    searchTimer.current = window.setTimeout(async () => {
      const response = await fetch(`${API}?q=${encodeURIComponent(value.trim())}`, { cache: "no-store" }).catch(() => null);
      if (response?.ok) setResults(((await response.json().catch(() => null))?.results ?? []) as SearchResult[]);
    }, 180);
  };

  const openChat = (friend: SocialUser) => {
    setChatWith(friend);
    setMessages([]);
    setDraft("");
    setResults([]);
    setQuery("");
    window.setTimeout(() => inputRef.current?.focus(), 100);
  };

  const closeChat = () => { setChatWith(null); setMessages([]); setSending(false); void loadSocial(true); };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!chatWith || !text || sending) return;
    const friendId = chatWith.id;
    setSending(true);
    setDraft("");
    const body = await post({ action: "dm_send", friendId, body: text });
    if (!body) { setDraft(text); setSending(false); return; }
    const confirmed: ChatMessage = { id: body.message?.id ?? `local-${Date.now()}`, fromUsername: data?.user.username ?? "You", mine: true, body: text, createdAt: body.message?.createdAt ?? new Date().toISOString(), status: "sent" };
    setMessages((current) => [...current.filter((message) => message.id !== confirmed.id), confirmed]);
    setSending(false);
    void loadChat(friendId);
  };

  const addPerson = async (person: SearchResult) => {
    if (friendIds.has(person.id) || requesting.includes(person.id)) return;
    setRequesting((current) => [...current, person.id]);
    const body = await post({ action: "send_request", username: person.username });
    setRequesting((current) => current.filter((id) => id !== person.id));
    if (body) { setNotice(body.friends ? `You and @${person.username} are connected.` : `Request sent to @${person.username}.`); void loadSocial(true); }
  };

  const respond = async (request: FriendRequest, accept: boolean) => {
    setData((current) => current ? { ...current, requests: { ...current.requests, incoming: current.requests.incoming.filter((item) => item.id !== request.id) } } : current);
    const body = await post({ action: "respond_request", requestId: request.id, accept });
    if (body && accept) setNotice(`You and @${request.username} are connected.`);
    void loadSocial(true);
  };

  const enableAlerts = async () => {
    if (!("Notification" in window)) { setPermission("unsupported"); setNotice("On iPhone, add NightOwl to your Home Screen and open the installed app first."); return; }
    const next = await window.Notification.requestPermission();
    setPermission(next);
    setAlerts(next === "granted");
    setNotice(next === "granted" ? "Notifications are on." : "Notifications were not enabled.");
  };

  const closePanel = () => { setOpen(false); setChatWith(null); setError(""); setNotice(""); };

  return (
    <>
      <button type="button" className={`${styles.trigger} ${open ? styles.triggerActive : ""}`} onClick={() => setOpen((value) => !value)} aria-label="Friends" aria-expanded={open}>
        <Icon name="users" />
        {badge ? <b className={styles.triggerBadge}>{badge > 9 ? "9+" : badge}</b> : null}
      </button>
      {open ? createPortal(
        <div className={styles.layer}>
          <button className={styles.scrim} type="button" aria-label="Close friends" onClick={closePanel} />
          <section ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="Friends Hub">
            {chatWith ? (
              <>
                <header className={styles.chatHeader}>
                  <button type="button" className={styles.circleButton} onClick={closeChat} aria-label="Back"><Icon name="back" /></button>
                  <Avatar user={chatWith} online={chatWith.online} size="sm" />
                  <div className={styles.headerIdentity}><strong>@{chatWith.username}</strong><span>{chatWith.online ? "Active now" : "Private 1:1 chat"}</span></div>
                  <button type="button" className={styles.circleButton} onClick={closePanel} aria-label="Close"><Icon name="close" /></button>
                </header>
                <div className={styles.privateNote}>Only you and @{chatWith.username} can see this conversation.</div>
                {error ? <div className={styles.error}>{error}</div> : null}
                <div className={styles.messages} ref={streamRef}>
                  {!messages.length ? <div className={styles.chatEmpty}><Avatar user={chatWith} online={chatWith.online} size="lg" /><strong>Start a private chat</strong><span>Messages are only available to the two of you.</span></div> : null}
                  {messages.map((message) => (
                    <div className={`${styles.messageLine} ${message.mine ? styles.mine : ""}`} key={message.id}>
                      <div className={`${styles.messageBubble} ${message.mine ? styles.mineBubble : ""}`}>
                        <span>{message.body}</span>
                        <small>{clock(message.createdAt)}{message.mine ? ` · ${message.status === "seen" ? "Seen" : message.pending ? "Sending" : "Sent"}` : ""}</small>
                      </div>
                    </div>
                  ))}
                </div>
                <form className={styles.composer} onSubmit={sendMessage}>
                  <input ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Message @${chatWith.username}`} maxLength={500} autoComplete="off" />
                  <button type="submit" aria-label="Send message" disabled={!draft.trim() || sending}><Icon name="send" /></button>
                </form>
              </>
            ) : (
              <>
                <header className={styles.panelHeader}>
                  <div className={styles.brandMark}><span>NW</span></div>
                  <div className={styles.headerIdentity}><strong>Friends</strong><span>{data?.user.username ? `@${data.user.username}` : "Your circle on NightOwl"}{currentTitle ? ` · ${currentTitle.title}` : ""}</span></div>
                  <button type="button" className={styles.circleButton} onClick={closePanel} aria-label="Close"><Icon name="close" /></button>
                </header>
                {error ? <div className={styles.error}>{error}</div> : null}
                {notice ? <button type="button" className={styles.notice} onClick={() => setNotice("")}>{notice}</button> : null}
                {permission !== "unsupported" && !alerts ? <button type="button" className={styles.alertPrompt} onClick={enableAlerts}><Icon name="bell" /><span><strong>Get message alerts</strong><small>Know when someone texts you, even away from the page.</small></span><b>Turn on</b></button> : null}
                <nav className={styles.tabs} aria-label="Friends sections">
                  <button className={tab === "people" ? styles.activeTab : ""} type="button" onClick={() => setTab("people")}>People{unread ? <i>{unread}</i> : null}</button>
                  <button className={tab === "requests" ? styles.activeTab : ""} type="button" onClick={() => setTab("requests")}>Requests{incoming.length ? <i>{incoming.length}</i> : null}</button>
                  <button className={tab === "activity" ? styles.activeTab : ""} type="button" onClick={() => setTab("activity")}>Activity</button>
                </nav>
                <main className={styles.content}>
                  {tab === "people" ? (
                    <>
                      <div className={styles.findBox}><Icon name="search" /><input value={query} onChange={(event) => searchUsers(event.target.value)} placeholder="Find someone by username" maxLength={24} autoFocus /></div>
                      {results.length ? <section className={styles.block}><label>Search results</label><div className={styles.userList}>{results.map((person) => <div className={styles.userRow} key={person.id}><Avatar user={person} size="sm" /><div className={styles.userCopy}><strong>@{person.username}</strong><span>{friendIds.has(person.id) ? "Already connected" : "NightOwl member"}</span></div>{friendIds.has(person.id) ? <em className={styles.connected}><Icon name="check" /></em> : <button type="button" className={styles.addButton} onClick={() => void addPerson(person)} disabled={requesting.includes(person.id)}>{requesting.includes(person.id) ? "…" : <><Icon name="plus" /> Add</>}</button>}</div>)}</div></section> : null}
                      <section className={styles.block}><label>{query ? "Matching friends" : "Your conversations"}</label>{loading && !data ? <div className={styles.loading}>Loading your circle…</div> : filteredFriends.length ? <div className={styles.userList}>{filteredFriends.map((friend) => <button type="button" className={`${styles.chatRow} ${friend.unread ? styles.unreadRow : ""}`} key={friend.id} onClick={() => openChat(friend)}><Avatar user={friend} online={friend.online} /><span className={styles.userCopy}><strong>@{friend.username}</strong><span>{friend.lastMessage ?? (friend.online ? "Active now" : "Start a conversation")}</span></span><span className={styles.rowMeta}>{friend.unread ? <b>{friend.unread}</b> : null}<small>{ago(friend.lastAt)}</small></span></button>)}</div> : <div className={styles.empty}><Icon name="users" /><strong>{query ? "No friends found" : "Your circle is empty"}</strong><span>Search for a username above to find people.</span></div>}</section>
                    </>
                  ) : null}
                  {tab === "requests" ? <section className={styles.block}><label>Incoming requests</label>{incoming.length ? <div className={styles.userList}>{incoming.map((request) => <div className={styles.userRow} key={request.id}><Avatar user={{ username: request.username, avatarColor: null }} size="sm" /><div className={styles.userCopy}><strong>@{request.username}</strong><span>{ago(request.createdAt)} · wants to connect</span></div><div className={styles.requestActions}><button type="button" className={styles.accept} onClick={() => void respond(request, true)}><Icon name="check" /></button><button type="button" className={styles.decline} onClick={() => void respond(request, false)}><Icon name="close" /></button></div></div>)}</div> : <div className={styles.empty}><strong>No pending requests</strong><span>When someone finds you, requests appear here.</span></div>}<label className={styles.subLabel}>Sent requests</label>{data?.requests.outgoing.length ? <div className={styles.userList}>{data.requests.outgoing.map((request) => <div className={styles.userRow} key={request.id}><Avatar user={{ username: request.username, avatarColor: null }} size="sm" /><div className={styles.userCopy}><strong>@{request.username}</strong><span>Waiting for a reply</span></div><em className={styles.pending}>Pending</em></div>)}</div> : <span className={styles.muted}>No sent requests.</span>}</section> : null}
                  {tab === "activity" ? <section className={styles.block}><label>Recent activity</label>{activity.length ? <div className={styles.activityList}>{activity.slice(0, 20).map((item) => { const actor = "payload" in item ? item.payload.username ?? item.payload.fromUsername ?? "Someone" : item.fromUsername; return <div className={styles.activityRow} key={item.id}><span className={styles.activityDot} /><span><strong>@{actor}</strong>{"kind" in item ? item.kind === "friend_request" ? " sent you a friend request" : item.kind === "friend_accept" ? " accepted your request" : " started an interaction" : ` suggested ${titleText(item.title) || "a title"}`}<small>{ago(item.createdAt)}</small></span></div>; })}</div> : <div className={styles.empty}><Icon name="bell" /><strong>Nothing new</strong><span>Your new activity will appear here.</span></div>}</section> : null}
                </main>
              </>
            )}
          </section>
        </div>, document.body) : null}
    </>
  );
}
