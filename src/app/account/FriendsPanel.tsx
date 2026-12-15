"use client";

import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./FriendsPanel.module.css";

const API = "/api/social";
const MOBILE = "(max-width: 720px)";
const CHAT_POLL = 1200;
const PARTY_POLL = 2200;
const BADGE_POLL = 6000;
const HIDDEN_POLL = 12000;
const MAX_CACHED_MESSAGES = 300;
const PAYLOAD_CACHE_KEY = "nightowl:friends:payload:v1";
const THREAD_CACHE_PREFIX = "nightowl:friends:thread:v1:";
const ALERT_PREF_KEY = "nightowl:friends:alerts:v1";

const AVATAR_SWATCHES = [
  "#e50914",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#10b981",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
];

type Tab = "friends" | "requests" | "activity" | "rooms";
type AlertPermission = "default" | "granted" | "denied" | "unsupported";

type SocialUser = {
  id: string;
  username: string;
  online?: boolean;
  lastSeenAt?: string | null;
  unread?: number;
  match?: number | null;
  avatarColor?: string | null;
  bio?: string | null;
  lastMessage?: string | null;
  lastAt?: string | null;
  mutual?: number;
};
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
type GroupInfo = { id: string; name: string; ownerId?: string; members: Array<{ id: string; username: string }> };
type NotificationItem = {
  id: string;
  kind: string;
  payload: { username?: string; title?: string; code?: string; fromUsername?: string };
  seen: boolean;
  createdAt: string;
};
type SocialPayload = {
  user: { id: string; email: string; username: string | null; avatarColor?: string | null; bio?: string | null };
  friends: SocialUser[];
  suggestedPeople?: SocialUser[];
  requests: { incoming: FriendRequest[]; outgoing: FriendRequest[] };
  suggestions: Suggestion[];
  invites: PartyInvite[];
  notifications: NotificationItem[];
  parties: PartySummary[];
  groups?: Array<{ id: string; name: string; ownerId: string; memberCount: number }>;
  circleTrending?: Array<{ title: string; count: number }>;
};
type ChatMessage = { id: string; fromUsername: string; mine: boolean; body: string; createdAt: string; status?: "sent" | "seen"; pending?: boolean };
type Toast = { title: string; body: string; friendId?: string; tab?: Tab };

export type SuggestableTitle = {
  id: number;
  mediaType: "movie" | "tv";
  title: string;
  year?: string | number | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
} | null;

/* ---------------------------------------------------------------- helpers */

const initials = (name: string) => name.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
const hueOf = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return hash;
};
const timeAgo = (iso?: string | null) => {
  if (!iso) return "";
  const stamp = new Date(iso).getTime();
  if (Number.isNaN(stamp)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - stamp) / 1000));
  if (seconds < 45) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return new Date(stamp).toLocaleDateString([], { month: "short", day: "numeric" });
};
const seenText = (friend: SocialUser) => {
  if (friend.online) return "Active now";
  if (!friend.lastSeenAt) return "Offline";
  return `Last seen ${timeAgo(friend.lastSeenAt)} ago`;
};
const dayOf = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};
const dayLabel = (day: string) => {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
  const yesterday = new Date(today.getTime() - 86400000);
  const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
  if (day === todayKey) return "Today";
  if (day === yesterdayKey) return "Yesterday";
  const parts = day.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
  const date = new Date(parts[0], parts[1], parts[2]);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString([], { month: "short", day: "numeric" });
};
const clock = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};
const titleOf = (value: unknown) => {
  if (value && typeof value === "object" && "title" in value) return String((value as { title?: unknown }).title ?? "");
  return "";
};

const safeGetStorage = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const safeSetStorage = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota or private mode failures */
  }
};
const safeRemoveStorage = (key: string) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

/**
 * Merges incoming server messages with cached/current messages without
 * discarding older confirmed history beyond the server's 60-message window.
 */
const mergeMessages = (server: ChatMessage[], current: ChatMessage[]): ChatMessage[] => {
  const byId = new Map<string, ChatMessage>();
  for (const msg of current) {
    if (!msg.pending) byId.set(msg.id, msg);
  }
  for (const msg of server) {
    byId.set(msg.id, { ...msg, pending: false });
  }
  const confirmed = Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const trimmed = confirmed.length > MAX_CACHED_MESSAGES ? confirmed.slice(confirmed.length - MAX_CACHED_MESSAGES) : confirmed;

  const pending = current.filter((message) => message.pending);
  const stillPending = pending.filter(
    (pendingMessage) =>
      !server.some(
        (message) =>
          message.mine &&
          message.body === pendingMessage.body &&
          new Date(message.createdAt).getTime() >= new Date(pendingMessage.createdAt).getTime() - 15000,
      ),
  );
  const merged = [...trimmed, ...stillPending];
  if (
    merged.length === current.length &&
    merged.every((message, index) => message.id === current[index].id && Boolean(message.pending) === Boolean(current[index].pending) && message.status === current[index].status)
  ) {
    return current;
  }
  return merged;
};

type IconName =
  | "back"
  | "close"
  | "refresh"
  | "search"
  | "send"
  | "film"
  | "dots"
  | "chat"
  | "plus"
  | "check"
  | "group"
  | "party"
  | "link"
  | "play"
  | "pause"
  | "spark"
  | "trash"
  | "bell"
  | "bellOff"
  | "down"
  | "copy"
  | "edit"
  | "leave";

function Icon({ name, className }: { name: IconName; className?: string }) {
  const props = { className: `${styles.icon} ${className ?? ""}`, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  switch (name) {
    case "back":
      return <svg {...props}><path d="M15 5l-7 7 7 7" /></svg>;
    case "close":
      return <svg {...props}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case "refresh":
      return <svg {...props}><path d="M20.5 11a8.5 8.5 0 10-2.6 6.1" /><path d="M20.5 5v6h-6" /></svg>;
    case "search":
      return <svg {...props}><circle cx="11" cy="11" r="6.2" /><path d="M20 20l-4.3-4.3" /></svg>;
    case "send":
      return <svg {...props}><path d="M4 12l16-7.5-5.4 16-3.6-6.2L4 12z" /><path d="M11 14.3L20 4.5" /></svg>;
    case "film":
      return <svg {...props}><rect x="3" y="5" width="18" height="14" rx="2.4" /><path d="M8 5v14M16 5v14M3 9.6h5M16 9.6h5M3 14.4h5M16 14.4h5" /></svg>;
    case "dots":
      return <svg {...props}><path d="M12 6.2h.01M12 12h.01M12 17.8h.01" strokeWidth="2.6" /></svg>;
    case "chat":
      return <svg {...props}><path d="M20.5 11.6c0 4.1-3.8 7.4-8.5 7.4a9.7 9.7 0 01-2.7-.4L4 20l1.2-4a7 7 0 01-2.7-4.4C2.5 7.5 6.4 4.2 11 4.2s9.5 3.3 9.5 7.4z" /></svg>;
    case "plus":
      return <svg {...props}><path d="M12 5v14M5 12h14" /></svg>;
    case "check":
      return <svg {...props}><path d="M5 12.6l4.6 4.6L19.5 7" /></svg>;
    case "group":
      return <svg {...props}><circle cx="9" cy="8.4" r="3.1" /><path d="M3.4 19c.6-3.2 2.7-5 5.6-5s5 1.8 5.6 5" /><path d="M16 5.9a3 3 0 010 5.4M17.4 14.2c2.2.6 3.6 2.1 4 4.4" /></svg>;
    case "party":
      return <svg {...props}><path d="M12 3.4l2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.6l5-.7z" /></svg>;
    case "link":
      return <svg {...props}><path d="M10.4 13.6a3.9 3.9 0 005.5 0l2.3-2.3a3.9 3.9 0 10-5.5-5.5l-1.2 1.2" /><path d="M13.6 10.4a3.9 3.9 0 00-5.5 0L5.8 12.7a3.9 3.9 0 105.5 5.5l1.2-1.2" /></svg>;
    case "play":
      return <svg {...props}><path d="M8 4.8l11.2 7.2L8 19.2z" /></svg>;
    case "pause":
      return <svg {...props}><path d="M9 5v14M15 5v14" strokeWidth="2.6" /></svg>;
    case "spark":
      return <svg {...props}><path d="M12 3.6l1.7 4.7 4.7 1.7-4.7 1.7L12 16.4l-1.7-4.7L5.6 10l4.7-1.7z" /><path d="M18.4 15.4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></svg>;
    case "trash":
      return <svg {...props}><path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l.9 13h9.2l.9-13" /></svg>;
    case "bell":
      return <svg {...props}><path d="M18 8a6 6 0 10-12 0c0 7-3 8.5-3 8.5h18s-3-1.5-3-8.5" /><path d="M10.3 20a2 2 0 003.4 0" /></svg>;
    case "bellOff":
      return <svg {...props}><path d="M13.7 20a2 2 0 01-3.4 0M8.7 5.2A6 6 0 0118 8c0 2.5.4 4.3 1 5.6M6 8c0 7-3 8.5-3 8.5h13" /><path d="M3.5 3.5l17 17" /></svg>;
    case "down":
      return <svg {...props}><path d="M6 9l6 6 6-6" /></svg>;
    case "copy":
      return <svg {...props}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" /></svg>;
    case "edit":
      return <svg {...props}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" /></svg>;
    case "leave":
      return <svg {...props}><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></svg>;
    default:
      return null;
  }
}

function Avatar({
  name,
  color,
  online,
  size = "md",
}: {
  name: string;
  color?: string | null;
  online?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass = size === "sm" ? styles.avatarSm : size === "lg" ? styles.avatarLg : styles.avatarMd;
  return (
    <span
      className={`${styles.avatar} ${sizeClass}`}
      style={{ background: color || `linear-gradient(140deg, hsl(${hueOf(name)} 58% 42%), hsl(${(hueOf(name) + 34) % 360} 62% 28%))` }}
    >
      {initials(name)}
      {online !== undefined ? (
        <i className={`${styles.presence} ${online ? styles.presenceOnline : ""}`} aria-label={online ? "Online" : "Offline"} />
      ) : null}
    </span>
  );
}

/* -------------------------------------------------------------- component */

export default function FriendsPanel({ currentTitle }: { currentTitle: SuggestableTitle }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("friends");
  const [roomsTab, setRoomsTab] = useState<"groups" | "parties">("groups");
  const [data, setData] = useState<SocialPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<SocialUser[]>([]);
  const [requested, setRequested] = useState<string[]>([]);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [chatWith, setChatWith] = useState<SocialUser | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [dmDraft, setDmDraft] = useState("");
  const [groupChat, setGroupChat] = useState<GroupInfo | null>(null);
  const [groupMessages, setGroupMessages] = useState<ChatMessage[]>([]);
  const [groupDraft, setGroupDraft] = useState("");
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [confirmLeaveGroup, setConfirmLeaveGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [activeParty, setActiveParty] = useState<PartyInfo | null>(null);
  const [partyCode, setPartyCode] = useState("");
  const [partyDraft, setPartyDraft] = useState("");
  const [profile, setProfile] = useState<SocialUser | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [myColorDraft, setMyColorDraft] = useState(AVATAR_SWATCHES[0]);
  const [myBioDraft, setMyBioDraft] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [drag, setDrag] = useState(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [notifyPerm, setNotifyPerm] = useState<AlertPermission>("default");
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertPromptDismissed, setAlertPromptDismissed] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState({ top: 84, right: 24 });
  const streamRef = useRef<HTMLDivElement | null>(null);
  const partyStreamRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const openRef = useRef(false);
  const stickRef = useRef(true);
  const dragRef = useRef({ active: false, startY: 0, dy: 0 });
  const searchSeq = useRef(0);
  const searchTimer = useRef<number | undefined>(undefined);
  const unreadRef = useRef<Record<string, number>>({});
  const lastMsgRef = useRef<Record<string, string>>({});
  const seenReqIdsRef = useRef<Set<string>>(new Set());
  const seenInviteIdsRef = useRef<Set<string>>(new Set());
  const seenInitRef = useRef(false);
  const lastSyncRef = useRef(0);
  const lastHiddenPollRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const activeGroupIdRef = useRef<string | null>(null);
  const activePartyCodeRef = useRef<string | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const groupAbortRef = useRef<AbortController | null>(null);
  const partyAbortRef = useRef<AbortController | null>(null);
  const threadCacheRef = useRef<Map<string, ChatMessage[]>>(new Map());
  const warmedForUserRef = useRef<string | null>(null);
  const dataRef = useRef<SocialPayload | null>(null);
  const alertsEnabledRef = useRef(false);
  const swWarnedRef = useRef(false);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Hydrate cached social payload and notification preference on client mount
  useEffect(() => {
    const cachedRaw = safeGetStorage(PAYLOAD_CACHE_KEY);
    if (cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw) as SocialPayload;
        if (parsed && parsed.user?.id && Array.isArray(parsed.friends)) {
          setData(parsed);
        }
      } catch {
        safeRemoveStorage(PAYLOAD_CACHE_KEY);
      }
    }
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifyPerm("unsupported");
      setAlertsEnabled(false);
      return;
    }
    const perm = window.Notification.permission as AlertPermission;
    setNotifyPerm(perm);
    const savedPref = safeGetStorage(ALERT_PREF_KEY);
    if (savedPref === "off") setAlertsEnabled(false);
    else if (savedPref === "on" && perm === "granted") setAlertsEnabled(true);
    else if (perm === "granted" && savedPref === null) setAlertsEnabled(true);
    if (savedPref === "dismissed") setAlertPromptDismissed(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);

  const readThreadCache = useCallback((threadKey: string): ChatMessage[] => {
    const inMem = threadCacheRef.current.get(threadKey);
    if (inMem) return inMem;
    const raw = safeGetStorage(THREAD_CACHE_PREFIX + threadKey);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as ChatMessage[];
      if (Array.isArray(parsed)) {
        const clean = parsed.filter((m) => m && typeof m.id === "string" && !m.pending);
        threadCacheRef.current.set(threadKey, clean);
        return clean;
      }
    } catch {
      safeRemoveStorage(THREAD_CACHE_PREFIX + threadKey);
    }
    return [];
  }, []);

  const writeThreadCache = useCallback((threadKey: string, list: ChatMessage[]) => {
    const persisted = list.filter((m) => !m.pending);
    const capped = persisted.length > MAX_CACHED_MESSAGES ? persisted.slice(persisted.length - MAX_CACHED_MESSAGES) : persisted;
    threadCacheRef.current.set(threadKey, capped);
    safeSetStorage(THREAD_CACHE_PREFIX + threadKey, JSON.stringify(capped));
  }, []);

  const persistPayload = useCallback((payload: SocialPayload) => {
    safeSetStorage(PAYLOAD_CACHE_KEY, JSON.stringify(payload));
  }, []);

  const refresh = useCallback(
    async (mode: "loud" | "silent" = "silent") => {
      if (mode === "loud") setLoading(true);
      else setRefreshing(true);
      try {
        const response = await fetch(API, { cache: "no-store" });
        if (response.status === 401) {
          setData(null);
          safeRemoveStorage(PAYLOAD_CACHE_KEY);
          if (mode === "loud") setError("Sign in to use friends.");
          return;
        }
        const body = (await response.json().catch(() => null)) as (SocialPayload & { error?: string }) | null;
        if (!response.ok || !body) throw new Error(body?.error ?? `Could not load friends (${response.status}).`);
        setData(body);
        persistPayload(body);
        setError("");
        lastSyncRef.current = Date.now();
      } catch (reason) {
        if (mode === "loud") setError(reason instanceof Error ? reason.message : "Could not load friends.");
      } finally {
        if (mode === "loud") setLoading(false);
        else setRefreshing(false);
      }
    },
    [persistPayload],
  );

  const commit = useCallback(
    (updater: (payload: SocialPayload) => SocialPayload) => {
      setData((current) => {
        if (!current) return current;
        const next = updater(current);
        persistPayload(next);
        return next;
      });
    },
    [persistPayload],
  );

  /* -------------------------------------------------------------- lifecycle */

  // the panel is portalled to <body>, so the desktop anchor is measured from the trigger
  const measure = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setAnchor({ top: Math.round(rect.bottom + 12), right: Math.max(12, Math.round(window.innerWidth - rect.right)) });
  }, []);

  useEffect(() => {
    if (!open) return;
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // warm the payload up quickly on mount so badge, alerts, and panel are instant
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh("silent"), 350);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  // opening: cached data paints immediately, a background sync keeps it fresh
  useEffect(() => {
    if (!open) return;
    if (!dataRef.current) void refresh("loud");
    else if (Date.now() - lastSyncRef.current > 8000) void refresh("silent");
  }, [open, refresh]);

  // deep link: /account?party=CODE
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("party");
    if (!code) return;
    setPartyCode(code.toUpperCase());
    setTab("rooms");
    setRoomsTab("parties");
    setOpen(true);
    setNotice(`You were invited to party ${code.toUpperCase()}.`);
  }, []);

  // mobile: lock the page, track the on-screen keyboard so the composer stays visible
  useEffect(() => {
    if (!open) return;
    if (!window.matchMedia(MOBILE).matches) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const update = () => {
      if (!window.matchMedia(MOBILE).matches) {
        root.style.removeProperty("--friends-kb");
        return;
      }
      const gap = viewport ? Math.max(0, window.innerHeight - (viewport.height + viewport.offsetTop)) : 0;
      root.style.setProperty("--friends-kb", `${Math.round(gap)}px`);
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      root.style.removeProperty("--friends-kb");
    };
  }, [open]);

  // outside click + escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (editProfileOpen) setEditProfileOpen(false);
      else if (profile) setProfile(null);
      else if (chatWith) {
        activeChatIdRef.current = null;
        chatAbortRef.current?.abort();
        setChatWith(null);
      } else if (groupChat) {
        activeGroupIdRef.current = null;
        groupAbortRef.current?.abort();
        setGroupChat(null);
        setGroupInfoOpen(false);
        setConfirmLeaveGroup(false);
      } else if (activeParty) return;
      else setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, editProfileOpen, profile, chatWith, groupChat, activeParty]);

  // drag the sheet down to dismiss (mobile only)
  useEffect(() => {
    if (!open) return;
    const move = (event: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dy = Math.max(0, event.clientY - dragRef.current.startY);
      dragRef.current.dy = dy;
      setDrag(dy);
    };
    const up = () => {
      if (!dragRef.current.active) return;
      const dy = dragRef.current.dy;
      dragRef.current.active = false;
      setDrag(0);
      if (dy > 110) setOpen(false);
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [open]);

  const startDrag = (event: ReactPointerEvent) => {
    if (!window.matchMedia(MOBILE).matches) return;
    if ((event.target as HTMLElement).closest("button, input, textarea, a")) return;
    dragRef.current = { active: true, startY: event.clientY, dy: 0 };
  };

  /* ------------------------------------------------------------------ data */

  const loadChat = useCallback(
    async (friendId: string) => {
      chatAbortRef.current?.abort();
      const controller = new AbortController();
      chatAbortRef.current = controller;
      const response = await fetch(`${API}?chat=${encodeURIComponent(friendId)}`, {
        cache: "no-store",
        signal: controller.signal,
      }).catch(() => null);
      if (!response || !response.ok || controller.signal.aborted || activeChatIdRef.current !== friendId) return;
      const body = await response.json().catch(() => null);
      if (!body?.messages || controller.signal.aborted || activeChatIdRef.current !== friendId) return;
      const userId = dataRef.current?.user.id ?? "anon";
      const cacheKey = `dm:${userId}:${friendId}`;
      setMessages((current) => {
        const base = current.length ? current : readThreadCache(cacheKey);
        const next = mergeMessages(body.messages as ChatMessage[], base);
        writeThreadCache(cacheKey, next);
        return next;
      });
    },
    [readThreadCache, writeThreadCache],
  );

  const loadGroup = useCallback(
    async (groupId: string) => {
      groupAbortRef.current?.abort();
      const controller = new AbortController();
      groupAbortRef.current = controller;
      const response = await fetch(`${API}?group=${encodeURIComponent(groupId)}`, {
        cache: "no-store",
        signal: controller.signal,
      }).catch(() => null);
      if (!response || !response.ok || controller.signal.aborted || activeGroupIdRef.current !== groupId) return;
      const body = await response.json().catch(() => null);
      if (!body || controller.signal.aborted || activeGroupIdRef.current !== groupId) return;
      if (body.group) {
        setGroupChat((current) => (current && current.id === groupId ? (body.group as GroupInfo) : current));
      }
      const userId = dataRef.current?.user.id ?? "anon";
      const cacheKey = `grp:${userId}:${groupId}`;
      setGroupMessages((current) => {
        const base = current.length ? current : readThreadCache(cacheKey);
        const next = mergeMessages((body.messages ?? []) as ChatMessage[], base);
        writeThreadCache(cacheKey, next);
        return next;
      });
    },
    [readThreadCache, writeThreadCache],
  );

  const loadParty = useCallback(async (code: string) => {
    partyAbortRef.current?.abort();
    const controller = new AbortController();
    partyAbortRef.current = controller;
    const response = await fetch(`${API}?party=${encodeURIComponent(code)}`, {
      cache: "no-store",
      signal: controller.signal,
    }).catch(() => null);
    if (!response || controller.signal.aborted || activePartyCodeRef.current !== code) return;
    if (response.ok) {
      const body = await response.json().catch(() => null);
      if (body?.party && activePartyCodeRef.current === code) {
        setActiveParty((current) => (current && current.code === code ? (body.party as PartyInfo) : current));
      }
    } else if (response.status === 404 && activePartyCodeRef.current === code) {
      activePartyCodeRef.current = null;
      setActiveParty(null);
      setNotice("That party has ended.");
    }
  }, []);

  // Pre-warm recent DM & group caches in the background so entering a chat is instantaneous
  useEffect(() => {
    if (!data?.user.id) return;
    if (warmedForUserRef.current === data.user.id) return;
    warmedForUserRef.current = data.user.id;
    let cancelled = false;
    const userId = data.user.id;

    const warm = async () => {
      const topFriends = [...data.friends]
        .sort((a, b) => (b.unread ?? 0) - (a.unread ?? 0) || new Date(b.lastAt ?? 0).getTime() - new Date(a.lastAt ?? 0).getTime())
        .slice(0, 4);
      for (const friend of topFriends) {
        if (cancelled) return;
        const key = `dm:${userId}:${friend.id}`;
        const response = await fetch(`${API}?chat=${encodeURIComponent(friend.id)}`, { cache: "no-store" }).catch(() => null);
        if (!response || !response.ok || cancelled) continue;
        const body = await response.json().catch(() => null);
        if (body?.messages) {
          const merged = mergeMessages(body.messages as ChatMessage[], readThreadCache(key));
          writeThreadCache(key, merged);
        }
      }
      const topGroups = (data.groups ?? []).slice(0, 3);
      for (const group of topGroups) {
        if (cancelled) return;
        const key = `grp:${userId}:${group.id}`;
        const response = await fetch(`${API}?group=${encodeURIComponent(group.id)}`, { cache: "no-store" }).catch(() => null);
        if (!response || !response.ok || cancelled) continue;
        const body = await response.json().catch(() => null);
        if (body?.messages) {
          const merged = mergeMessages(body.messages as ChatMessage[], readThreadCache(key));
          writeThreadCache(key, merged);
        }
      }
    };

    const timer = window.setTimeout(() => void warm(), 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [data, readThreadCache, writeThreadCache]);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    setError("");
    try {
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
      return body;
    } catch {
      setError("Connection lost. Try again.");
      return null;
    }
  }, []);

  // chat polling (only the open thread, paused when the tab is hidden)
  const chatWithId = chatWith?.id ?? null;
  useEffect(() => {
    if (!chatWithId) return;
    activeChatIdRef.current = chatWithId;
    void loadChat(chatWithId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadChat(chatWithId);
    }, CHAT_POLL);
    return () => {
      window.clearInterval(timer);
      chatAbortRef.current?.abort();
    };
  }, [chatWithId, loadChat]);

  const groupChatId = groupChat?.id ?? null;
  useEffect(() => {
    if (!groupChatId) return;
    activeGroupIdRef.current = groupChatId;
    void loadGroup(groupChatId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadGroup(groupChatId);
    }, CHAT_POLL);
    return () => {
      window.clearInterval(timer);
      groupAbortRef.current?.abort();
    };
  }, [groupChatId, loadGroup]);

  const activePartyCode = activeParty?.code ?? null;
  useEffect(() => {
    if (!activePartyCode) return;
    activePartyCodeRef.current = activePartyCode;
    void loadParty(activePartyCode);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadParty(activePartyCode);
    }, PARTY_POLL);
    return () => {
      window.clearInterval(timer);
      partyAbortRef.current?.abort();
    };
  }, [activePartyCode, loadParty]);

  // keep the open conversation pinned to the newest message
  const scrollStreams = useCallback((instant = false) => {
    const stream = streamRef.current;
    if (stream && stickRef.current) {
      if (instant) stream.scrollTo({ top: stream.scrollHeight, behavior: "auto" });
      else stream.scrollTop = stream.scrollHeight;
      setShowScrollDown(false);
    }
    const party = partyStreamRef.current;
    if (party) party.scrollTop = party.scrollHeight;
  }, []);

  useEffect(() => {
    scrollStreams();
  }, [messages.length, groupMessages.length, activeParty?.messages.length, scrollStreams]);

  useEffect(() => {
    if (!chatWithId && !groupChatId) return;
    const raf = window.requestAnimationFrame(() => scrollStreams(true));
    return () => window.cancelAnimationFrame(raf);
  }, [chatWithId, groupChatId, scrollStreams]);

  const onStreamScroll = () => {
    const stream = streamRef.current;
    if (!stream) return;
    const atBottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 90;
    stickRef.current = atBottom;
    setShowScrollDown(!atBottom);
  };

  /* ------------------------------------------------------- live badge/toast */

  const ping = useCallback(() => {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const context = audioRef.current ?? new Ctor();
      audioRef.current = context;
      if (context.state === "suspended") void context.resume();
      const now = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, now);
      oscillator.frequency.exponentialRampToValueAtTime(620, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.28);
    } catch {
      /* sound is a bonus, never a blocker */
    }
  }, []);

  const openChat = useCallback(
    (friend: SocialUser) => {
      activeGroupIdRef.current = null;
      activePartyCodeRef.current = null;
      groupAbortRef.current?.abort();
      partyAbortRef.current?.abort();
      activeChatIdRef.current = friend.id;

      const userId = dataRef.current?.user.id ?? "anon";
      const cached = readThreadCache(`dm:${userId}:${friend.id}`);

      setChatWith(friend);
      setProfile(null);
      setEditProfileOpen(false);
      setGroupChat(null);
      setGroupInfoOpen(false);
      setConfirmLeaveGroup(false);
      setActiveParty(null);
      setMessages(cached);
      setShowScrollDown(false);
      stickRef.current = true;
      unreadRef.current[friend.id] = 0;
      commit((payload) => ({
        ...payload,
        friends: payload.friends.map((item) => (item.id === friend.id ? { ...item, unread: 0 } : item)),
      }));
    },
    [commit, readThreadCache],
  );

  const dispatchPhoneNotification = useCallback(
    async ({ title, body, tag, friendId, targetTab }: { title: string; body: string; tag: string; friendId?: string; targetTab?: Tab }) => {
      if (!alertsEnabledRef.current) return;
      if (typeof window === "undefined" || !("Notification" in window)) return;
      if (window.Notification.permission !== "granted") return;

      const options: NotificationOptions = {
        body,
        icon: "/nightowl-logo.png",
        badge: "/nightowl-logo.png",
        tag,
      };

      try {
        if ("serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
          if (registration?.showNotification) {
            await registration.showNotification(title, options);
            return;
          }
        }
        const notification = new window.Notification(title, options);
        notification.onclick = () => {
          window.focus();
          setOpen(true);
          if (friendId) {
            const match = dataRef.current?.friends.find((item) => item.id === friendId);
            if (match) openChat(match);
          } else if (targetTab) {
            setTab(targetTab);
          }
          notification.close();
        };
      } catch {
        if (!swWarnedRef.current) {
          swWarnedRef.current = true;
          setNotice("Browser blocked background system notifications without a Service Worker; in-app alerts remain active.");
        }
      }
    },
    [openChat],
  );

  const togglePhoneAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifyPerm("unsupported");
      setNotice("On iPhone, add NightOwl to your Home Screen first, then open it there to enable notifications.");
      return;
    }
    const currentPerm = window.Notification.permission as AlertPermission;
    setNotifyPerm(currentPerm);

    if (currentPerm === "denied") {
      setNotice("Notifications are blocked in your browser site settings. Allow them to get phone alerts.");
      return;
    }
    if (currentPerm === "default") {
      const result = (await window.Notification.requestPermission().catch(() => "denied")) as AlertPermission;
      setNotifyPerm(result);
      if (result === "granted") {
        setAlertsEnabled(true);
        alertsEnabledRef.current = true;
        safeSetStorage(ALERT_PREF_KEY, "on");
        setNotice("Phone alerts enabled.");
        void dispatchPhoneNotification({
          title: "NightOwl Friends",
          body: "Alerts are on — you'll see who texted you and what they sent.",
          tag: "nightowl-alerts-ready",
        });
      } else {
        setAlertsEnabled(false);
        safeSetStorage(ALERT_PREF_KEY, "off");
        setNotice("Notification permission was not granted.");
      }
      return;
    }

    const next = !alertsEnabled;
    setAlertsEnabled(next);
    alertsEnabledRef.current = next;
    safeSetStorage(ALERT_PREF_KEY, next ? "on" : "off");
    setNotice(next ? "Phone alerts turned on." : "Phone alerts muted.");
  };

  const detectActivity = useCallback(
    (payload: SocialPayload) => {
      const nextUnread: Record<string, number> = {};
      const nextLastMsg: Record<string, string> = {};
      let loudest: SocialUser | null = null;

      for (const friend of payload.friends) {
        const count = friend.unread ?? 0;
        const msgSig = `${friend.lastAt ?? ""}:${friend.lastMessage ?? ""}`;
        nextUnread[friend.id] = count;
        nextLastMsg[friend.id] = msgSig;
        const previousCount = unreadRef.current[friend.id] ?? 0;
        const previousSig = lastMsgRef.current[friend.id];
        const hasNewMessage = count > previousCount || (count > 0 && previousSig !== undefined && msgSig !== previousSig);
        if (hasNewMessage && (!loudest || count > (loudest.unread ?? 0))) {
          loudest = friend;
        }
      }

      const nextReqIds = new Set(payload.requests.incoming.map((r) => r.id));
      const newReq = payload.requests.incoming.find((r) => !seenReqIdsRef.current.has(r.id));
      const nextInviteIds = new Set(payload.invites.map((i) => i.id));
      const newInvite = payload.invites.find((i) => !seenInviteIdsRef.current.has(i.id));

      const first = !seenInitRef.current;
      seenInitRef.current = true;
      unreadRef.current = nextUnread;
      lastMsgRef.current = nextLastMsg;
      seenReqIdsRef.current = nextReqIds;
      seenInviteIdsRef.current = nextInviteIds;

      if (first) return;

      const hidden = document.visibilityState !== "visible";
      if (loudest) {
        const viewingThatChat = openRef.current && activeChatIdRef.current === loudest.id && !hidden;
        if (!viewingThatChat) {
          const preview = loudest.lastMessage?.slice(0, 110) || "Sent you a message.";
          if (!openRef.current && !hidden) {
            setToast({
              title: `@${loudest.username}`,
              body: preview,
              friendId: loudest.id,
            });
            ping();
            if (window.matchMedia(MOBILE).matches) navigator.vibrate?.([22, 35, 22]);
          }
          if (hidden || !openRef.current) {
            void dispatchPhoneNotification({
              title: `@${loudest.username}`,
              body: preview,
              tag: `nightowl-dm-${loudest.id}`,
              friendId: loudest.id,
            });
          }
        }
        return;
      }

      if (newInvite && (hidden || !openRef.current)) {
        const title = titleOf(newInvite.title) || "a watch party";
        if (!openRef.current && !hidden) {
          setToast({ title: `Watch party from @${newInvite.fromUsername}`, body: `Join ${title}`, tab: "activity" });
          ping();
        }
        void dispatchPhoneNotification({
          title: `Watch party invite`,
          body: `@${newInvite.fromUsername} invited you to ${title}`,
          tag: `nightowl-party-${newInvite.id}`,
          targetTab: "activity",
        });
        return;
      }

      if (newReq && (hidden || !openRef.current)) {
        if (!openRef.current && !hidden) {
          setToast({ title: "New friend request", body: `@${newReq.username} wants to connect`, tab: "requests" });
          ping();
        }
        void dispatchPhoneNotification({
          title: "New friend request",
          body: `@${newReq.username} wants to join your circle`,
          tag: `nightowl-req-${newReq.id}`,
          targetTab: "requests",
        });
      }
    },
    [dispatchPhoneNotification, ping],
  );

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const visible = document.visibilityState === "visible";
      if (!visible) {
        if (!alertsEnabledRef.current || typeof window === "undefined" || !("Notification" in window) || window.Notification.permission !== "granted") {
          return;
        }
        if (Date.now() - lastHiddenPollRef.current < HIDDEN_POLL - 1000) return;
        lastHiddenPollRef.current = Date.now();
      }
      const response = await fetch(API, { cache: "no-store" }).catch(() => null);
      if (!response || !response.ok || cancelled) return;
      const payload = (await response.json().catch(() => null)) as SocialPayload | null;
      if (!payload || cancelled) return;
      detectActivity(payload);
      if (!openRef.current) {
        setData(payload);
        persistPayload(payload);
      }
      lastSyncRef.current = Date.now();
    };
    const timer = window.setInterval(check, BADGE_POLL);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [detectActivity, persistPayload]);

  // refreshing the list while the panel is open keeps previews and unread in sync
  useEffect(() => {
    if (!open || chatWith || groupChat || activeParty) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh("silent");
    }, 15000);
    return () => window.clearInterval(timer);
  }, [open, chatWith, groupChat, activeParty, refresh]);

  /* -------------------------------------------------------------- actions */

  const searchUsers = useCallback(async (term: string) => {
    const seq = ++searchSeq.current;
    if (!term.trim()) {
      setSearchResults([]);
      return;
    }
    const response = await fetch(`${API}?q=${encodeURIComponent(term.trim())}`, { cache: "no-store" }).catch(() => null);
    if (!response || !response.ok || seq !== searchSeq.current) return;
    const body = await response.json().catch(() => null);
    setSearchResults((body?.results ?? []) as SocialUser[]);
  }, []);

  const onSearchChange = (value: string) => {
    setSearchTerm(value);
    if (searchTimer.current !== undefined) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => void searchUsers(value), 200);
  };

  const openGroup = (group: { id: string; name: string }) => {
    activeChatIdRef.current = null;
    activePartyCodeRef.current = null;
    chatAbortRef.current?.abort();
    partyAbortRef.current?.abort();
    activeGroupIdRef.current = group.id;

    const userId = dataRef.current?.user.id ?? "anon";
    const cached = readThreadCache(`grp:${userId}:${group.id}`);

    setGroupChat({ id: group.id, name: group.name, members: [] });
    setGroupMessages(cached);
    setGroupInfoOpen(false);
    setConfirmLeaveGroup(false);
    setChatWith(null);
    setActiveParty(null);
    setProfile(null);
    setEditProfileOpen(false);
    setShowScrollDown(false);
    stickRef.current = true;
  };

  const openParty = (code: string) => {
    activeChatIdRef.current = null;
    activeGroupIdRef.current = null;
    chatAbortRef.current?.abort();
    groupAbortRef.current?.abort();
    activePartyCodeRef.current = code;

    setActiveParty({ code } as PartyInfo);
    setChatWith(null);
    setGroupChat(null);
    setGroupInfoOpen(false);
    setConfirmLeaveGroup(false);
    setProfile(null);
    setEditProfileOpen(false);
  };

  const sendDm = () => {
    const text = dmDraft.trim();
    if (!chatWith || !text) return;
    const friendId = chatWith.id;
    const nowIso = new Date().toISOString();
    const pending: ChatMessage = {
      id: `temp-${Date.now()}`,
      fromUsername: "You",
      mine: true,
      body: text,
      createdAt: nowIso,
      status: "sent",
      pending: true,
    };
    setMessages((current) => [...current, pending]);
    setDmDraft("");
    stickRef.current = true;
    commit((payload) => ({
      ...payload,
      friends: payload.friends.map((f) => (f.id === friendId ? { ...f, lastMessage: text, lastAt: nowIso } : f)),
    }));
    void post({ action: "dm_send", friendId, body: text }).then((body) => {
      if (!body) {
        setMessages((current) => current.filter((message) => message.id !== pending.id));
        return;
      }
      const confirmed: ChatMessage = {
        id: body.message?.id ?? pending.id,
        fromUsername: "You",
        mine: true,
        body: text,
        createdAt: body.message?.createdAt ?? pending.createdAt,
        status: body.message?.status === "seen" ? "seen" : "sent",
      };
      setMessages((current) => current.map((message) => (message.id === pending.id ? confirmed : message)));
      if (activeChatIdRef.current === friendId) void loadChat(friendId);
    });
  };

  const sendGroupMessage = () => {
    const text = groupDraft.trim();
    if (!groupChat || !text) return;
    const groupId = groupChat.id;
    const pending: ChatMessage = {
      id: `temp-${Date.now()}`,
      fromUsername: "You",
      mine: true,
      body: text,
      createdAt: new Date().toISOString(),
      pending: true,
    };
    setGroupMessages((current) => [...current, pending]);
    setGroupDraft("");
    stickRef.current = true;
    void post({ action: "group_message", groupId, body: text }).then((body) => {
      if (body && activeGroupIdRef.current === groupId) void loadGroup(groupId);
      else if (!body) setGroupMessages((current) => current.filter((message) => message.id !== pending.id));
    });
  };

  const sendPartyChat = () => {
    const text = partyDraft.trim();
    if (!activeParty?.code || !text) return;
    const code = activeParty.code;
    setPartyDraft("");
    setActiveParty((current) =>
      current
        ? { ...current, messages: [...current.messages, { id: `temp-${Date.now()}`, username: "You", body: text, createdAt: new Date().toISOString() }] }
        : current,
    );
    void post({ action: "party_chat", code, body: text }).then(() => {
      if (activePartyCodeRef.current === code) void loadParty(code);
    });
  };

  const addPerson = (person: { id: string; username: string }) => {
    setRequested((current) => (current.includes(person.id) ? current : [...current, person.id]));
    void post({ action: "send_request", username: person.username }).then((body) => {
      if (!body) {
        setRequested((current) => current.filter((id) => id !== person.id));
        return;
      }
      setNotice(body.friends ? `You and @${person.username} are friends now.` : `Request sent to @${person.username}.`);
      void refresh("silent");
    });
  };

  const respond = (request: FriendRequest, accept: boolean) => {
    commit((payload) => ({
      ...payload,
      requests: { ...payload.requests, incoming: payload.requests.incoming.filter((item) => item.id !== request.id) },
    }));
    void post({ action: "respond_request", requestId: request.id, accept }).then((body) => {
      if (body && accept) setNotice(`You and @${request.username} are friends now.`);
      void refresh("silent");
    });
  };

  const removeFriend = (friend: SocialUser) => {
    setProfile(null);
    setConfirmRemove(false);
    commit((payload) => ({ ...payload, friends: payload.friends.filter((item) => item.id !== friend.id) }));
    void post({ action: "remove_friend", friendId: friend.id }).then(() => refresh("silent"));
  };

  const leaveGroup = (group: GroupInfo) => {
    activeGroupIdRef.current = null;
    groupAbortRef.current?.abort();
    setGroupChat(null);
    setGroupInfoOpen(false);
    setConfirmLeaveGroup(false);
    commit((payload) => ({
      ...payload,
      groups: (payload.groups ?? []).filter((g) => g.id !== group.id),
    }));
    void post({ action: "group_leave", groupId: group.id }).then((body) => {
      if (body) setNotice(`Left ${group.name}.`);
      void refresh("silent");
    });
  };

  const leaveParty = () => {
    if (!activeParty) return;
    const code = activeParty.code;
    const wasHost = activeParty.isHost;
    activePartyCodeRef.current = null;
    partyAbortRef.current?.abort();
    setActiveParty(null);
    commit((payload) => ({
      ...payload,
      parties: payload.parties.filter((p) => p.code !== code),
    }));
    void post({ action: "party_leave", code }).then((body) => {
      if (body) setNotice(wasHost ? "Watch party ended." : "Left watch party.");
      void refresh("silent");
    });
  };

  const suggestCurrent = (friend: SocialUser) => {
    if (!currentTitle) return;
    void post({
      action: "suggest_title",
      friendId: friend.id,
      title: {
        id: currentTitle.id,
        mediaType: currentTitle.mediaType,
        title: currentTitle.title,
        year: currentTitle.year ?? null,
        posterUrl: currentTitle.posterUrl ?? null,
        backdropUrl: currentTitle.backdropUrl ?? null,
      },
    }).then((body) => {
      if (body) setNotice(`Suggested ${currentTitle.title} to @${friend.username}.`);
    });
  };

  const openEditProfile = () => {
    setMyColorDraft(data?.user.avatarColor || AVATAR_SWATCHES[0]);
    setMyBioDraft(data?.user.bio || "");
    setEditProfileOpen(true);
  };

  const saveMyProfile = () => {
    setSavingProfile(true);
    void post({ action: "profile_update", avatarColor: myColorDraft, bio: myBioDraft.trim() }).then((body) => {
      setSavingProfile(false);
      if (!body) return;
      commit((payload) => ({
        ...payload,
        user: { ...payload.user, avatarColor: myColorDraft, bio: myBioDraft.trim() },
      }));
      setEditProfileOpen(false);
      setNotice("Profile updated.");
    });
  };

  const hostUpdate = (state: "playing" | "paused") => {
    if (!activeParty) return;
    const code = activeParty.code;
    const positionSeconds = activeParty.positionSeconds;
    setActiveParty((current) => (current ? { ...current, state } : current));
    void post({ action: "party_update", code, state, positionSeconds }).then(() => {
      if (activePartyCodeRef.current === code) void loadParty(code);
    });
  };

  const shareParty = () => {
    if (!activeParty) return;
    const link = `${window.location.origin}/account/?party=${activeParty.code}`;
    const share = (navigator as unknown as { share?: (data: { title: string; text: string; url: string }) => Promise<void> }).share;
    if (share) {
      void share({ title: "Watch with me", text: titleOf(activeParty.title) || "Join my watch party", url: link }).catch(() => undefined);
      return;
    }
    navigator.clipboard?.writeText(link).then(() => setNotice("Invite link copied.")).catch(() => setNotice(link));
  };

  const inviteFriend = (friend: SocialUser) => {
    if (!activeParty) return;
    void post({ action: "party_invite", code: activeParty.code, friendIds: [friend.id] }).then((body) => {
      if (body) setNotice(`Invited @${friend.username}.`);
    });
  };

  const joinParty = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    void post({ action: "party_join", code: clean }).then((body) => {
      if (body) openParty(clean);
    });
  };

  const joinInvite = (invite: PartyInvite) => {
    commit((payload) => ({ ...payload, invites: payload.invites.filter((item) => item.id !== invite.id) }));
    void post({ action: "party_respond", inviteId: invite.id, accept: true }).then((body) => {
      if (body) openParty(invite.code);
    });
  };

  const createGroup = () => {
    if (!newGroupName.trim()) return;
    const name = newGroupName.trim();
    void post({ action: "group_create", name, memberIds: newGroupMembers }).then((body) => {
      if (!body?.groupId) return;
      setNewGroupName("");
      setNewGroupMembers([]);
      openGroup({ id: String(body.groupId), name });
      void refresh("silent");
    });
  };

  const createParty = () => {
    if (!currentTitle) return;
    void post({
      action: "party_create",
      title: {
        id: currentTitle.id,
        mediaType: currentTitle.mediaType,
        title: currentTitle.title,
        year: currentTitle.year ?? null,
        posterUrl: currentTitle.posterUrl ?? null,
        backdropUrl: currentTitle.backdropUrl ?? null,
      },
    }).then((body) => {
      if (body?.code) openParty(String(body.code));
    });
  };

  const markActivitySeen = useCallback(() => {
    if (!data) return;
    const hasUnseenNotifs = data.notifications.some((item) => !item.seen);
    const hasUnseenSuggestions = data.suggestions.some((item) => !item.seen);
    if (!hasUnseenNotifs && !hasUnseenSuggestions) return;

    commit((payload) => ({
      ...payload,
      notifications: payload.notifications.map((item) => ({ ...item, seen: true })),
      suggestions: payload.suggestions.map((item) => ({ ...item, seen: true })),
    }));
    if (hasUnseenNotifs) {
      void fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "notifications_seen" }),
      }).catch(() => undefined);
    }
    if (hasUnseenSuggestions) {
      void fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_suggestions_seen" }),
      }).catch(() => undefined);
    }
  }, [data, commit]);

  useEffect(() => {
    if (!open || tab !== "activity" || !data) return;
    const timer = window.setTimeout(markActivitySeen, 1000);
    return () => window.clearTimeout(timer);
  }, [open, tab, data, markActivitySeen]);

  // focus the composer on desktop so you can just start typing
  useEffect(() => {
    if (!chatWithId && !groupChatId) return;
    if (window.matchMedia(MOBILE).matches) return;
    const timer = window.setTimeout(() => composerRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [chatWithId, groupChatId]);

  const copyMessage = useCallback((message: ChatMessage) => {
    navigator.clipboard
      ?.writeText(message.body)
      .then(() => {
        setCopiedMsgId(message.id);
        window.setTimeout(() => setCopiedMsgId((curr) => (curr === message.id ? null : curr)), 1400);
      })
      .catch(() => undefined);
  }, []);

  /* ---------------------------------------------------------------- derived */

  const friends = useMemo(() => data?.friends ?? [], [data?.friends]);
  const onlineFriends = useMemo(() => friends.filter((friend) => friend.online), [friends]);
  const onlineCount = onlineFriends.length;
  const unreadTotal = friends.reduce((sum, friend) => sum + (friend.unread ?? 0), 0);
  const incoming = data?.requests.incoming ?? [];
  const invites = data?.invites ?? [];
  const unseenSuggestions = data?.suggestions.filter((item) => !item.seen).length ?? 0;
  const unseenNotifications = data?.notifications.filter((item) => !item.seen).length ?? 0;
  const activityCount = invites.length + unseenNotifications + unseenSuggestions;
  const badge = unreadTotal + incoming.length + invites.length;

  const filteredFriends = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const sorted = [...friends].sort((a, b) => {
      const unreadDelta = (b.unread ?? 0) - (a.unread ?? 0);
      if (unreadDelta !== 0) return unreadDelta;
      if (Boolean(b.online) !== Boolean(a.online)) return b.online ? 1 : -1;
      return new Date(b.lastAt ?? 0).getTime() - new Date(a.lastAt ?? 0).getTime();
    });
    if (!term) return sorted;
    return sorted.filter((friend) => friend.username.toLowerCase().includes(term));
  }, [friends, searchTerm]);

  const friendColorMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const friend of friends) map.set(friend.username.toLowerCase(), friend.avatarColor ?? null);
    return map;
  }, [friends]);

  const knownUsernames = useMemo(() => new Set(friends.map((friend) => friend.username.toLowerCase())), [friends]);
  const isSubView = Boolean(chatWith || groupChat || activeParty);
  const activePartyLoaded = Boolean(activeParty?.members);

  /* ------------------------------------------------------------------ parts */

  const closeAll = () => {
    activeChatIdRef.current = null;
    activeGroupIdRef.current = null;
    activePartyCodeRef.current = null;
    chatAbortRef.current?.abort();
    groupAbortRef.current?.abort();
    partyAbortRef.current?.abort();
    setProfile(null);
    setEditProfileOpen(false);
    setChatWith(null);
    setGroupChat(null);
    setGroupInfoOpen(false);
    setConfirmLeaveGroup(false);
    setActiveParty(null);
    setShowScrollDown(false);
  };

  const back = () => {
    if (editProfileOpen) {
      setEditProfileOpen(false);
      return;
    }
    if (profile) {
      setProfile(null);
      return;
    }
    closeAll();
    void refresh("silent");
  };

  return (
    <>
      <div className={styles.root} ref={rootRef}>
        <button
          type="button"
          ref={triggerRef}
          className={`${styles.trigger} ${open ? styles.triggerActive : ""}`}
          onClick={() => {
            if (!open) measure();
            setOpen((value) => !value);
          }}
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
      </div>

      {open
        ? createPortal(
            <div
              className={styles.layer}
              style={{ "--friends-top": `${anchor.top}px`, "--friends-right": `${anchor.right}px` } as CSSProperties}
            >
              <button type="button" className={styles.scrim} aria-label="Close friends" onClick={() => setOpen(false)} tabIndex={-1} />
              <div
                ref={panelRef}
                className={`${styles.panel} ${drag ? styles.dragging : ""}`}
                style={drag ? { transform: `translateY(${drag}px)` } : undefined}
                role="dialog"
                aria-label="Friends"
                aria-modal="true"
              >
                <div className={styles.grabZone} onPointerDown={startDrag}>
                  <span className={styles.grabber} aria-hidden="true" />
                  {chatWith ? (
                    <header className={styles.head}>
                      <div className={styles.headRow}>
                        <button type="button" className={styles.iconButton} onClick={back} aria-label="Back">
                          <Icon name="back" />
                        </button>
                        <Avatar name={chatWith.username} color={chatWith.avatarColor} online={Boolean(chatWith.online)} />
                        <div className={styles.headText}>
                          <h2>@{chatWith.username}</h2>
                          <p className={chatWith.online ? styles.live : ""}>{seenText(chatWith)} · private chat</p>
                        </div>
                        <div className={styles.headActions}>
                          {currentTitle ? (
                            <button
                              type="button"
                              className={styles.iconButton}
                              onClick={() => suggestCurrent(chatWith)}
                              aria-label={`Suggest ${currentTitle.title}`}
                              title={`Suggest ${currentTitle.title}`}
                            >
                              <Icon name="film" />
                            </button>
                          ) : null}
                          <button type="button" className={styles.iconButton} onClick={() => setProfile(chatWith)} aria-label="Profile">
                            <Icon name="dots" />
                          </button>
                        </div>
                      </div>
                    </header>
                  ) : groupChat ? (
                    <header className={styles.head}>
                      <div className={styles.headRow}>
                        <button type="button" className={styles.iconButton} onClick={back} aria-label="Back">
                          <Icon name="back" />
                        </button>
                        <span className={styles.roomIcon}>
                          <Icon name="group" />
                        </span>
                        <div className={styles.headText}>
                          <h2>{groupChat.name}</h2>
                          <p>{groupChat.members.length ? `${groupChat.members.length} members` : "Syncing group…"}</p>
                        </div>
                        <div className={styles.headActions}>
                          <button
                            type="button"
                            className={`${styles.iconButton} ${groupInfoOpen ? styles.iconButtonActive : ""}`}
                            onClick={() => {
                              setGroupInfoOpen((v) => !v);
                              setConfirmLeaveGroup(false);
                            }}
                            aria-label="Group members and options"
                            title="Members & options"
                          >
                            <Icon name="dots" />
                          </button>
                          <button type="button" className={styles.iconButton} onClick={() => void loadGroup(groupChat.id)} aria-label="Refresh group">
                            <Icon name="refresh" />
                          </button>
                        </div>
                      </div>
                    </header>
                  ) : activeParty ? (
                    <header className={styles.head}>
                      <div className={styles.headRow}>
                        <button type="button" className={styles.iconButton} onClick={back} aria-label="Back">
                          <Icon name="back" />
                        </button>
                        <span className={styles.roomIcon}>
                          <Icon name="party" />
                        </span>
                        <div className={styles.headText}>
                          <h2>{titleOf(activeParty.title) || "Watch party"}</h2>
                          <p>
                            <span className={styles.codeInline}>{activeParty.code}</span>
                            {activeParty.state === "playing" ? " · playing" : " · paused"}
                          </p>
                        </div>
                        <div className={styles.headActions}>
                          <button type="button" className={styles.iconButton} onClick={shareParty} aria-label="Share party" title="Share invite link">
                            <Icon name="link" />
                          </button>
                          <button
                            type="button"
                            className={styles.iconButton}
                            onClick={leaveParty}
                            aria-label={activeParty.isHost ? "End party" : "Leave party"}
                            title={activeParty.isHost ? "End party" : "Leave party"}
                          >
                            <Icon name="leave" />
                          </button>
                        </div>
                      </div>
                    </header>
                  ) : (
                    <header className={styles.head}>
                      <div className={styles.headRow}>
                        {data?.user.username ? (
                          <button
                            type="button"
                            className={styles.selfAvatarBtn}
                            onClick={openEditProfile}
                            aria-label="Edit your profile"
                            title="Edit avatar & bio"
                          >
                            <Avatar name={data.user.username} color={data.user.avatarColor} online />
                          </button>
                        ) : null}
                        <div className={styles.headText}>
                          <p className={styles.eyebrow}>Friends hub</p>
                          <h2>{data?.user.username ? `@${data.user.username}` : "Friends"}</h2>
                          <p>
                            {loading && !data
                              ? "Loading your circle…"
                              : `${onlineCount} online · ${unreadTotal ? `${unreadTotal} unread` : "all caught up"}`}
                          </p>
                        </div>
                        <div className={styles.headActions}>
                          {notifyPerm !== "unsupported" ? (
                            <button
                              type="button"
                              className={`${styles.iconButton} ${alertsEnabled && notifyPerm === "granted" ? styles.bellActive : ""}`}
                              onClick={() => void togglePhoneAlerts()}
                              aria-label={alertsEnabled && notifyPerm === "granted" ? "Phone alerts on" : "Enable phone alerts"}
                              title={alertsEnabled && notifyPerm === "granted" ? "Phone alerts on (tap to mute)" : "Enable phone alerts"}
                            >
                              <Icon name={alertsEnabled && notifyPerm === "granted" ? "bell" : "bellOff"} />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={styles.iconButton}
                            onClick={() => void refresh("silent")}
                            aria-label="Refresh"
                            title="Refresh"
                          >
                            <Icon name="refresh" className={refreshing ? styles.spin : ""} />
                          </button>
                          <button type="button" className={`${styles.iconButton} ${styles.closeButton}`} onClick={() => setOpen(false)} aria-label="Close friends">
                            <Icon name="close" />
                          </button>
                        </div>
                      </div>
                    </header>
                  )}
                </div>

                {error ? (
                  <p className={`${styles.banner} ${styles.error}`} role="alert">{error}</p>
                ) : null}
                {notice ? (
                  <button type="button" className={`${styles.banner} ${styles.notice}`} onClick={() => setNotice("")}>{notice}</button>
                ) : null}

                {!isSubView && notifyPerm === "default" && !alertPromptDismissed ? (
                  <div className={styles.alertCard}>
                    <span className={styles.alertIcon}><Icon name="bell" /></span>
                    <div className={styles.alertText}>
                      <b>Get phone message alerts</b>
                      <span>See who texted and what they sent, like Instagram.</span>
                    </div>
                    <button type="button" className={styles.primaryButton} onClick={() => void togglePhoneAlerts()}>
                      Allow
                    </button>
                    <button
                      type="button"
                      className={styles.alertDismiss}
                      onClick={() => {
                        setAlertPromptDismissed(true);
                        safeSetStorage(ALERT_PREF_KEY, "dismissed");
                      }}
                      aria-label="Dismiss"
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                ) : null}

                {!isSubView && invites.length ? (
                  <div className={styles.inviteBanner}>
                    <Avatar name={invites[0].fromUsername} size="sm" />
                    <div className={styles.inviteText}>
                      <b>@{invites[0].fromUsername} invited you</b>
                      <span>{titleOf(invites[0].title) || "to a watch party"}</span>
                    </div>
                    <button type="button" className={styles.primaryButton} onClick={() => joinInvite(invites[0])}>Join</button>
                  </div>
                ) : null}

                {!isSubView ? (
                  <nav className={styles.tabs} aria-label="Friends sections">
                    {([
                      ["friends", "Friends", unreadTotal],
                      ["requests", "Requests", incoming.length],
                      ["activity", "Activity", activityCount],
                      ["rooms", "Rooms", 0],
                    ] as Array<[Tab, string, number]>).map(([key, label, count]) => (
                      <button key={key} type="button" className={tab === key ? styles.tabActive : ""} onClick={() => setTab(key)}>
                        <span>{label}</span>
                        {count ? <i className={styles.tabBadge}>{count > 9 ? "9+" : count}</i> : null}
                      </button>
                    ))}
                  </nav>
                ) : null}

                {!data && loading ? (
                  <div className={styles.scroll}>
                    {[0, 1, 2, 3].map((row) => (
                      <div key={row} className={styles.skeletonRow}>
                        <span className={styles.skeletonAvatar} />
                        <span className={styles.skeletonLines}>
                          <span />
                          <span />
                        </span>
                      </div>
                    ))}
                  </div>
                ) : chatWith ? (
                  <div className={styles.view}>
                    <div className={styles.streamWrap}>
                      <div className={styles.stream} ref={streamRef} onScroll={onStreamScroll}>
                        <ChatStream
                          messages={messages}
                          showSender={false}
                          colorMap={friendColorMap}
                          copiedId={copiedMsgId}
                          onCopy={copyMessage}
                        />
                      </div>
                      {showScrollDown ? (
                        <button
                          type="button"
                          className={styles.jumpBottom}
                          onClick={() => {
                            stickRef.current = true;
                            scrollStreams();
                          }}
                          aria-label="Scroll to latest"
                        >
                          <Icon name="down" /> Latest
                        </button>
                      ) : null}
                    </div>
                    <Composer
                      value={dmDraft}
                      onChange={setDmDraft}
                      onSend={sendDm}
                      placeholder={`Message @${chatWith.username}`}
                      inputRef={composerRef}
                    />
                  </div>
                ) : groupChat ? (
                  <div className={styles.view}>
                    <div className={styles.memberStrip}>
                      <div className={styles.memberRow}>
                        {groupChat.members.slice(0, 8).map((member) => (
                          <Avatar
                            key={member.id}
                            name={member.username}
                            color={friendColorMap.get(member.username.toLowerCase())}
                            size="sm"
                          />
                        ))}
                        <span className={styles.hint}>
                          {groupChat.members.length ? `${groupChat.members.length} in this group` : "Loading members…"}
                        </span>
                      </div>
                      {groupInfoOpen ? (
                        <div className={styles.groupDrawer}>
                          {data?.friends.filter((friend) => !groupChat.members.some((member) => member.id === friend.id)).length ? (
                            <div className={styles.groupDrawerBlock}>
                              <span className={styles.drawerLabel}>Add friends</span>
                              <div className={styles.chipRow}>
                                {data.friends
                                  .filter((friend) => !groupChat.members.some((member) => member.id === friend.id))
                                  .map((friend) => (
                                    <button
                                      key={friend.id}
                                      type="button"
                                      className={styles.chip}
                                      onClick={() =>
                                        void post({ action: "group_add", groupId: groupChat.id, friendId: friend.id }).then(() => {
                                          if (activeGroupIdRef.current === groupChat.id) void loadGroup(groupChat.id);
                                        })
                                      }
                                    >
                                      <Icon name="plus" /> @{friend.username}
                                    </button>
                                  ))}
                              </div>
                            </div>
                          ) : null}
                          <button
                            type="button"
                            className={styles.dangerButton}
                            onClick={() => {
                              if (!confirmLeaveGroup) {
                                setConfirmLeaveGroup(true);
                                return;
                              }
                              leaveGroup(groupChat);
                            }}
                          >
                            <Icon name="leave" /> {confirmLeaveGroup ? "Tap again to leave group" : "Leave group"}
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div className={styles.streamWrap}>
                      <div className={styles.stream} ref={streamRef} onScroll={onStreamScroll}>
                        <ChatStream
                          messages={groupMessages}
                          showSender
                          colorMap={friendColorMap}
                          copiedId={copiedMsgId}
                          onCopy={copyMessage}
                        />
                      </div>
                      {showScrollDown ? (
                        <button
                          type="button"
                          className={styles.jumpBottom}
                          onClick={() => {
                            stickRef.current = true;
                            scrollStreams();
                          }}
                          aria-label="Scroll to latest"
                        >
                          <Icon name="down" /> Latest
                        </button>
                      ) : null}
                    </div>
                    <Composer
                      value={groupDraft}
                      onChange={setGroupDraft}
                      onSend={sendGroupMessage}
                      placeholder={`Message ${groupChat.name}`}
                      inputRef={composerRef}
                    />
                  </div>
                ) : activeParty ? (
                  <div className={styles.view}>
                    {activePartyLoaded ? (
                      <>
                        <div className={styles.partyPanel}>
                          <div className={styles.partyTop}>
                            {activeParty.title?.posterUrl ? (
                              <img className={styles.poster} src={activeParty.title.posterUrl} alt="" />
                            ) : (
                              <span className={styles.posterFallback}><Icon name="party" /></span>
                            )}
                            <div className={styles.partyMeta}>
                              <span className={`${styles.statePill} ${activeParty.state === "playing" ? styles.statePlaying : ""}`}>
                                {activeParty.state === "playing" ? "Playing" : "Paused"}
                              </span>
                              <p className={styles.hint}>
                                {activeParty.episode
                                  ? `S${activeParty.episode.season}E${activeParty.episode.episode} · ${activeParty.episode.name}`
                                  : `${activeParty.members.length} watching · ${Math.floor(activeParty.positionSeconds / 60)}:${String(
                                      Math.floor(activeParty.positionSeconds % 60),
                                    ).padStart(2, "0")}`}
                              </p>
                              <div className={styles.codeRow}>
                                <button
                                  type="button"
                                  className={styles.codeCopyBtn}
                                  onClick={() =>
                                    navigator.clipboard?.writeText(activeParty.code).then(() => setNotice(`Copied code ${activeParty.code}.`)).catch(() => undefined)
                                  }
                                  title="Copy party code"
                                >
                                  <code>{activeParty.code}</code>
                                  <Icon name="copy" />
                                </button>
                                <button type="button" className={styles.ghostButton} onClick={shareParty}>
                                  <Icon name="link" /> Invite
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className={styles.memberRow}>
                            {activeParty.members.map((member) => (
                              <Avatar
                                key={member.id}
                                name={member.username}
                                color={friendColorMap.get(member.username.toLowerCase())}
                                size="sm"
                              />
                            ))}
                          </div>
                          {activeParty.isHost ? (
                            <div className={styles.hostRow}>
                              <button
                                type="button"
                                className={styles.playButton}
                                onClick={() => hostUpdate("playing")}
                                disabled={activeParty.state === "playing"}
                              >
                                <Icon name="play" /> Play all
                              </button>
                              <button
                                type="button"
                                className={styles.ghostButton}
                                onClick={() => hostUpdate("paused")}
                                disabled={activeParty.state === "paused"}
                              >
                                <Icon name="pause" /> Pause all
                              </button>
                            </div>
                          ) : null}
                          {activeParty.isHost && friends.length ? (
                            <div className={styles.chipRow}>
                              {friends.map((friend) => (
                                <button key={friend.id} type="button" className={styles.chip} onClick={() => inviteFriend(friend)}>
                                  <Icon name="plus" /> @{friend.username}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        <div className={styles.partyStream} ref={partyStreamRef}>
                          {activeParty.messages.length ? (
                            activeParty.messages.map((message) => (
                              <p key={message.id} className={message.username === data?.user.username ? styles.partyMine : ""}>
                                <b>@{message.username}</b>
                                <span>{message.body}</span>
                              </p>
                            ))
                          ) : (
                            <p className={styles.streamEmpty}>Party chat is quiet. Say something.</p>
                          )}
                        </div>
                        <Composer value={partyDraft} onChange={setPartyDraft} onSend={sendPartyChat} placeholder="Message the party" />
                      </>
                    ) : (
                      <div className={styles.scroll}>
                        <p className={styles.hint}>Loading the lobby…</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={styles.scroll}>
                    {data && !data.user.username ? (
                      <section className={styles.claimCard}>
                        <div>
                          <h3>Claim your username</h3>
                          <p className={styles.hint}>Friends find you by this handle — it must be unique.</p>
                        </div>
                        <form
                          className={styles.inlineForm}
                          onSubmit={(event) => {
                            event.preventDefault();
                            void post({ action: "set_username", username: usernameDraft }).then((body) => {
                              if (body) {
                                setUsernameDraft("");
                                setNotice("Username saved.");
                                void refresh("silent");
                              }
                            });
                          }}
                        >
                          <span className={styles.atPrefix}>@</span>
                          <input
                            value={usernameDraft}
                            onChange={(event) => setUsernameDraft(event.target.value)}
                            placeholder="yourname"
                            maxLength={24}
                            aria-label="Username"
                          />
                          <button type="submit" className={styles.primaryButton}>Save</button>
                        </form>
                      </section>
                    ) : null}

                    {tab === "friends" ? (
                      <section className={styles.section}>
                        <div className={styles.searchWrap}>
                          <Icon name="search" className={styles.searchIcon} />
                          <input
                            value={searchTerm}
                            onChange={(event) => onSearchChange(event.target.value)}
                            placeholder="Search people by @username"
                            maxLength={24}
                            aria-label="Search usernames"
                            className={styles.searchInput}
                          />
                          {searchTerm ? (
                            <button type="button" className={styles.clearButton} onClick={() => onSearchChange("")} aria-label="Clear search">
                              <Icon name="close" />
                            </button>
                          ) : null}
                        </div>

                        {!searchTerm && onlineFriends.length ? (
                          <div className={styles.activeStrip} aria-label="Active friends">
                            {onlineFriends.map((friend) => (
                              <button key={friend.id} type="button" className={styles.activeNode} onClick={() => openChat(friend)}>
                                <Avatar name={friend.username} color={friend.avatarColor} online />
                                <span>@{friend.username}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {searchResults.length ? (
                          <div className={styles.group}>
                            <h3 className={styles.sectionTitle}>
                              <Icon name="search" /> People
                            </h3>
                            <ul className={styles.rows}>
                              {searchResults.map((person) => {
                                const isFriend = knownUsernames.has(person.username.toLowerCase());
                                const pending = requested.includes(person.id) || data?.requests.outgoing.some((request) => request.userId === person.id);
                                return (
                                  <li key={person.id} className={styles.personRow}>
                                    <Avatar name={person.username} color={person.avatarColor} size="sm" />
                                    <span className={styles.personText}>
                                      <b>@{person.username}</b>
                                      <small>{isFriend ? "Already in your circle" : "On NightOwl"}</small>
                                    </span>
                                    {isFriend ? (
                                      <span className={styles.donePill}><Icon name="check" /></span>
                                    ) : pending ? (
                                      <span className={styles.donePill}>Requested</span>
                                    ) : (
                                      <button type="button" className={styles.primaryButton} onClick={() => addPerson(person)}>
                                        Add
                                      </button>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : null}

                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>
                            <Icon name="chat" /> Chats
                            {unreadTotal ? <i className={styles.countBubble}>{unreadTotal}</i> : null}
                          </h3>
                          {filteredFriends.length ? (
                            <ul className={styles.rows}>
                              {filteredFriends.map((friend) => (
                                <li key={friend.id} className={`${styles.personRow} ${friend.unread ? styles.personRowUnread : ""}`}>
                                  <button type="button" className={styles.personButton} onClick={() => openChat(friend)}>
                                    <Avatar name={friend.username} color={friend.avatarColor} online={Boolean(friend.online)} />
                                    <span className={styles.personText}>
                                      <b>
                                        @{friend.username}
                                        {friend.match != null ? <em className={styles.matchPill}>{friend.match}%</em> : null}
                                      </b>
                                      <small className={friend.unread ? styles.previewUnread : ""}>
                                        {friend.lastMessage
                                          ? friend.lastMessage.slice(0, 56)
                                          : friend.online
                                            ? "Online now — say hi"
                                            : "No messages yet"}
                                      </small>
                                    </span>
                                    <span className={styles.rowTail}>
                                      {friend.unread ? <i className={styles.unreadBadge}>{friend.unread > 9 ? "9+" : friend.unread}</i> : null}
                                      <time className={styles.time}>{friend.lastAt ? timeAgo(friend.lastAt) : ""}</time>
                                    </span>
                                  </button>
                                  <button type="button" className={styles.rowMenu} onClick={() => setProfile(friend)} aria-label={`More about @${friend.username}`}>
                                    <Icon name="dots" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : searchTerm ? (
                            <p className={styles.hint}>No friends match “{searchTerm}”.</p>
                          ) : (
                            <div className={styles.emptyState}>
                              <span className={styles.emptyIcon}><Icon name="chat" /></span>
                              <b>No chats yet</b>
                              <p>Search a username above and add someone to start watching together.</p>
                            </div>
                          )}
                        </div>

                        {!searchTerm && data?.suggestedPeople?.length ? (
                          <div className={styles.group}>
                            <h3 className={styles.sectionTitle}>
                              <Icon name="spark" /> People you may know
                            </h3>
                            <ul className={styles.rows}>
                              {data.suggestedPeople.map((person) => (
                                <li key={person.id} className={styles.personRow}>
                                  <Avatar name={person.username} color={person.avatarColor} size="sm" />
                                  <span className={styles.personText}>
                                    <b>@{person.username}</b>
                                    <small>{person.mutual ? `${person.mutual} mutual friend${person.mutual > 1 ? "s" : ""}` : "Suggested for you"}</small>
                                  </span>
                                  {requested.includes(person.id) ? (
                                    <span className={styles.donePill}>Requested</span>
                                  ) : (
                                    <button type="button" className={styles.ghostButton} onClick={() => addPerson(person)}>
                                      <Icon name="plus" /> Add
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        {!searchTerm && data?.circleTrending?.length ? (
                          <div className={styles.group}>
                            <h3 className={styles.sectionTitle}>
                              <Icon name="film" /> Trending in your circle
                            </h3>
                            <ul className={styles.trendingList}>
                              {data.circleTrending.map((item, index) => (
                                <li key={item.title}>
                                  <span className={styles.trendIndex}>{index + 1}</span>
                                  <span>{item.title}</span>
                                  <small>shared {item.count}×</small>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </section>
                    ) : null}

                    {tab === "requests" ? (
                      <section className={styles.section}>
                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>
                            <Icon name="plus" /> Incoming
                            {incoming.length ? <i className={styles.countBubble}>{incoming.length}</i> : null}
                          </h3>
                          {incoming.length ? (
                            <ul className={styles.rows}>
                              {incoming.map((request) => (
                                <li key={request.id} className={styles.personRow}>
                                  <Avatar name={request.username} size="sm" />
                                  <span className={styles.personText}>
                                    <b>@{request.username}</b>
                                    <small>wants to join your circle · {timeAgo(request.createdAt)}</small>
                                  </span>
                                  <span className={styles.rowButtons}>
                                    <button type="button" className={styles.acceptButton} onClick={() => respond(request, true)} aria-label="Accept">
                                      <Icon name="check" />
                                    </button>
                                    <button type="button" className={styles.declineButton} onClick={() => respond(request, false)} aria-label="Decline">
                                      <Icon name="close" />
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className={styles.emptyState}>
                              <span className={styles.emptyIcon}><Icon name="check" /></span>
                              <b>You&rsquo;re all caught up</b>
                              <p>New friend requests will show up here.</p>
                            </div>
                          )}
                        </div>
                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>Sent</h3>
                          {data?.requests.outgoing.length ? (
                            <ul className={styles.rows}>
                              {data.requests.outgoing.map((request) => (
                                <li key={request.id} className={styles.personRow}>
                                  <Avatar name={request.username} size="sm" />
                                  <span className={styles.personText}>
                                    <b>@{request.username}</b>
                                    <small>waiting for a reply · {timeAgo(request.createdAt)}</small>
                                  </span>
                                  <span className={styles.donePill}>Pending</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className={styles.hint}>No pending requests.</p>
                          )}
                        </div>
                      </section>
                    ) : null}

                    {tab === "activity" ? (
                      <section className={styles.section}>
                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>
                            <Icon name="party" /> Party invites
                            {invites.length ? <i className={styles.countBubble}>{invites.length}</i> : null}
                          </h3>
                          {invites.length ? (
                            <ul className={styles.rows}>
                              {invites.map((invite) => (
                                <li key={invite.id} className={styles.personRow}>
                                  <span className={styles.inviteIconSmall}><Icon name="party" /></span>
                                  <span className={styles.personText}>
                                    <b>{titleOf(invite.title) || "A watch party"}</b>
                                    <small>from @{invite.fromUsername} · {timeAgo(invite.createdAt)}</small>
                                  </span>
                                  <button type="button" className={styles.primaryButton} onClick={() => joinInvite(invite)}>Join</button>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className={styles.hint}>No party invites right now.</p>
                          )}
                        </div>

                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>
                            <Icon name="film" /> Suggested to you
                            {unseenSuggestions ? <i className={styles.countBubble}>{unseenSuggestions}</i> : null}
                          </h3>
                          {data?.suggestions.length ? (
                            <ul className={styles.rows}>
                              {data.suggestions.slice(0, 10).map((suggestion) => (
                                <li key={suggestion.id} className={styles.personRow}>
                                  {suggestion.title?.posterUrl ? (
                                    <img className={styles.miniPoster} src={suggestion.title.posterUrl} alt="" />
                                  ) : (
                                    <span className={styles.inviteIconSmall}><Icon name="film" /></span>
                                  )}
                                  <span className={styles.personText}>
                                    <b>{suggestion.title?.title ?? "A title"}</b>
                                    <small>
                                      from @{suggestion.fromUsername} · {timeAgo(suggestion.createdAt)}
                                      {suggestion.message ? ` — “${suggestion.message}”` : ""}
                                    </small>
                                  </span>
                                  <span className={styles.rowButtons}>
                                    <button
                                      type="button"
                                      className={`${styles.roundAction} ${suggestion.reaction === "love" ? styles.reacted : ""}`}
                                      aria-label="Love it"
                                      onClick={() => {
                                        const nextReaction = suggestion.reaction === "love" ? null : "love";
                                        commit((payload) => ({
                                          ...payload,
                                          suggestions: payload.suggestions.map((item) =>
                                            item.id === suggestion.id ? { ...item, reaction: nextReaction } : item,
                                          ),
                                        }));
                                        void post({ action: "suggest_react", suggestionId: suggestion.id, reaction: nextReaction });
                                      }}
                                    >
                                      ❤
                                    </button>
                                    <button
                                      type="button"
                                      className={`${styles.roundAction} ${suggestion.saved ? styles.reacted : ""}`}
                                      aria-label={suggestion.saved ? "Saved" : "Save"}
                                      onClick={() => {
                                        const saved = !suggestion.saved;
                                        commit((payload) => ({
                                          ...payload,
                                          suggestions: payload.suggestions.map((item) => (item.id === suggestion.id ? { ...item, saved } : item)),
                                        }));
                                        void post({ action: "suggest_save", suggestionId: suggestion.id, saved });
                                      }}
                                    >
                                      <Icon name="plus" className={suggestion.saved ? styles.savedTick : ""} />
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className={styles.hint}>No suggestions yet — share a title from any movie page.</p>
                          )}
                        </div>

                        <div className={styles.group}>
                          <h3 className={styles.sectionTitle}>
                            <Icon name="chat" /> Recent activity
                          </h3>
                          {data?.notifications.length ? (
                            <ul className={styles.activityList}>
                              {data.notifications.slice(0, 12).map((item) => {
                                const actor = item.payload.username ?? item.payload.fromUsername ?? "someone";
                                return (
                                  <li key={item.id} className={item.seen ? "" : styles.activityFresh}>
                                    <span className={styles.activityDot} aria-hidden="true" />
                                    <span>
                                      {item.kind === "friend_request"
                                        ? <><b>@{actor}</b> sent you a friend request</>
                                        : item.kind === "friend_accept"
                                          ? <><b>@{actor}</b> accepted your request</>
                                          : item.kind === "suggestion"
                                            ? <><b>@{actor}</b> suggested {item.payload.title ?? "a title"}</>
                                            : item.kind === "party_invite"
                                              ? <><b>@{actor}</b> invited you to a watch party</>
                                              : "New activity"}
                                      <time>{timeAgo(item.createdAt)}</time>
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className={styles.hint}>Nothing here yet.</p>
                          )}
                        </div>
                      </section>
                    ) : null}

                    {tab === "rooms" ? (
                      <section className={styles.section}>
                        <div className={styles.segment} role="tablist" aria-label="Rooms">
                          <button type="button" className={roomsTab === "groups" ? styles.segmentActive : ""} onClick={() => setRoomsTab("groups")}>
                            <Icon name="group" /> Groups
                          </button>
                          <button type="button" className={roomsTab === "parties" ? styles.segmentActive : ""} onClick={() => setRoomsTab("parties")}>
                            <Icon name="party" /> Watch parties
                          </button>
                        </div>

                        {roomsTab === "groups" ? (
                          <>
                            <div className={styles.group}>
                              <h3 className={styles.sectionTitle}>Your groups</h3>
                              {data?.groups?.length ? (
                                <ul className={styles.rows}>
                              {data.groups.map((group) => {
                                    return (
                                      <li key={group.id} className={styles.personRow}>
                                        <button type="button" className={styles.personButton} onClick={() => openGroup(group)}>
                                          <span className={styles.roomIcon}><Icon name="group" /></span>
                                          <span className={styles.personText}>
                                            <b>{group.name}</b>
                                            <small>
                                              {`${group.memberCount} member${group.memberCount === 1 ? "" : "s"}`}
                                            </small>
                                          </span>
                                          <span className={styles.rowTail}>
                                            <time className={styles.time}>Open chat</time>
                                          </span>
                                        </button>
                                        <button type="button" className={styles.ghostButton} onClick={() => openGroup(group)}>Open</button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : (
                                <p className={styles.hint}>No groups yet. Create one below.</p>
                              )}
                            </div>
                            <div className={styles.group}>
                              <h3 className={styles.sectionTitle}><Icon name="plus" /> New group</h3>
                              <form
                                className={styles.inlineForm}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  createGroup();
                                }}
                              >
                                <input
                                  value={newGroupName}
                                  onChange={(event) => setNewGroupName(event.target.value)}
                                  placeholder="Weekend watch club"
                                  maxLength={60}
                                  aria-label="Group name"
                                />
                                <button type="submit" className={styles.primaryButton} disabled={!newGroupName.trim()}>
                                  Create
                                </button>
                              </form>
                              {friends.length ? (
                                <div className={styles.chipRow}>
                                  {friends.map((friend) => (
                                    <button
                                      key={friend.id}
                                      type="button"
                                      className={`${styles.chip} ${newGroupMembers.includes(friend.id) ? styles.chipActive : ""}`}
                                      onClick={() =>
                                        setNewGroupMembers((current) =>
                                          current.includes(friend.id) ? current.filter((id) => id !== friend.id) : [...current, friend.id],
                                        )
                                      }
                                    >
                                      {newGroupMembers.includes(friend.id) ? <Icon name="check" /> : <Icon name="plus" />} @{friend.username}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </>
                        ) : (
                          <>
                            {currentTitle ? (
                              <button type="button" className={styles.hostCard} onClick={createParty}>
                                {currentTitle.posterUrl ? (
                                  <img className={styles.hostPoster} src={currentTitle.posterUrl} alt="" />
                                ) : (
                                  <span className={styles.posterFallback}><Icon name="party" /></span>
                                )}
                                <span className={styles.hostText}>
                                  <b>Host a watch party</b>
                                  <small>{currentTitle.title} · friends join with a code</small>
                                </span>
                                <span className={styles.hostGo}><Icon name="play" /></span>
                              </button>
                            ) : (
                              <p className={styles.hint}>Open a movie or series to host a watch party.</p>
                            )}

                            <div className={styles.group}>
                              <h3 className={styles.sectionTitle}>Join with a code</h3>
                              <form
                                className={styles.inlineForm}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  joinParty(partyCode);
                                }}
                              >
                                <input
                                  value={partyCode}
                                  onChange={(event) => setPartyCode(event.target.value.toUpperCase())}
                                  placeholder="ABC123"
                                  maxLength={6}
                                  aria-label="Party code"
                                  className={styles.codeInput}
                                />
                                <button type="submit" className={styles.primaryButton} disabled={!partyCode.trim()}>Join</button>
                              </form>
                            </div>

                            <div className={styles.group}>
                              <h3 className={styles.sectionTitle}>Your parties</h3>
                              {data?.parties.length ? (
                                <ul className={styles.rows}>
                                  {data.parties.map((party) => (
                                    <li key={party.code} className={styles.personRow}>
                                      <span className={styles.roomIcon}><Icon name="party" /></span>
                                      <span className={styles.personText}>
                                        <b>{titleOf(party.title) || "Watch party"}</b>
                                        <small>hosted by @{party.hostUsername} · {party.state}</small>
                                      </span>
                                      <button type="button" className={styles.ghostButton} onClick={() => openParty(party.code)}>Open</button>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className={styles.hint}>No active parties.</p>
                              )}
                            </div>
                          </>
                        )}
                      </section>
                    ) : null}
                  </div>
                )}

                {profile ? (
                  <div className={styles.profileOverlay} onClick={() => { setProfile(null); setConfirmRemove(false); }}>
                    <div className={styles.profileCard} onClick={(event) => event.stopPropagation()}>
                      <button type="button" className={styles.profileClose} onClick={() => { setProfile(null); setConfirmRemove(false); }} aria-label="Close profile">
                        <Icon name="close" />
                      </button>
                      <Avatar name={profile.username} color={profile.avatarColor} online={Boolean(profile.online)} size="lg" />
                      <h3>@{profile.username}</h3>
                      <p className={styles.profileStatus}>{seenText(profile)}</p>
                      {profile.bio ? <p className={styles.profileBio}>{profile.bio}</p> : null}
                      <div className={styles.profileStats}>
                        {profile.match != null ? <span><b>{profile.match}%</b> taste match</span> : null}
                        <span><b>{profile.unread ?? 0}</b> unread</span>
                      </div>
                      <div className={styles.profileActions}>
                        <button type="button" className={styles.primaryButton} onClick={() => openChat(profile)}>
                          <Icon name="chat" /> Message
                        </button>
                        {currentTitle ? (
                          <button type="button" className={styles.ghostButton} onClick={() => suggestCurrent(profile)}>
                            <Icon name="film" /> Suggest {currentTitle.title}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={styles.dangerButton}
                          onClick={() => {
                            if (!confirmRemove) {
                              setConfirmRemove(true);
                              return;
                            }
                            removeFriend(profile);
                          }}
                        >
                          <Icon name="trash" /> {confirmRemove ? "Tap again to confirm" : "Remove friend"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}

                {editProfileOpen && data?.user.username ? (
                  <div className={styles.profileOverlay} onClick={() => setEditProfileOpen(false)}>
                    <div className={styles.profileCard} onClick={(event) => event.stopPropagation()}>
                      <button type="button" className={styles.profileClose} onClick={() => setEditProfileOpen(false)} aria-label="Close editor">
                        <Icon name="close" />
                      </button>
                      <Avatar name={data.user.username} color={myColorDraft} online size="lg" />
                      <h3>@{data.user.username}</h3>
                      <p className={styles.profileStatus}>Customize your Friends Hub card</p>
                      <div className={styles.swatchRow} role="radiogroup" aria-label="Avatar color">
                        {AVATAR_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`${styles.swatch} ${myColorDraft.toLowerCase() === hex ? styles.swatchActive : ""}`}
                            style={{ background: hex }}
                            onClick={() => setMyColorDraft(hex)}
                            aria-label={`Color ${hex}`}
                            aria-checked={myColorDraft.toLowerCase() === hex}
                            role="radio"
                          />
                        ))}
                      </div>
                      <textarea
                        className={styles.bioInput}
                        value={myBioDraft}
                        onChange={(event) => setMyBioDraft(event.target.value)}
                        placeholder="Add a short bio or favorite genre…"
                        maxLength={200}
                        rows={3}
                        aria-label="Your bio"
                      />
                      <span className={styles.bioCount}>{myBioDraft.length}/200</span>
                      <div className={styles.profileActions}>
                        <button type="button" className={styles.primaryButton} onClick={saveMyProfile} disabled={savingProfile}>
                          <Icon name="edit" /> {savingProfile ? "Saving…" : "Save profile"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}

      {toast
        ? createPortal(
            <div className={styles.toast} role="status" aria-live="polite">
              <button
                type="button"
                className={styles.toastMain}
                onClick={() => {
                  setToast(null);
                  setOpen(true);
                  const friend = friends.find((item) => item.id === toast.friendId);
                  if (friend) openChat(friend);
                  else if (toast.tab) setTab(toast.tab);
                }}
              >
                <span className={styles.toastIcon}><Icon name="chat" /></span>
                <span className={styles.toastText}>
                  <b>{toast.title}</b>
                  <span>{toast.body}</span>
                </span>
              </button>
              <button type="button" className={styles.toastClose} onClick={() => setToast(null)} aria-label="Dismiss">
                <Icon name="close" />
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/* --------------------------------------------------------------- fragments */

function ChatStream({
  messages,
  showSender,
  colorMap,
  copiedId,
  onCopy,
}: {
  messages: ChatMessage[];
  showSender: boolean;
  colorMap: Map<string, string | null>;
  copiedId: string | null;
  onCopy: (message: ChatMessage) => void;
}) {
  return (
    <>
      {messages.length ? null : <p className={styles.streamEmpty}>No messages yet. Start the conversation.</p>}
      {messages.map((message, index) => {
        const day = dayOf(message.createdAt);
        const previous = messages[index - 1];
        const newDay = index === 0 || day !== dayOf(previous?.createdAt ?? "");
        const grouped =
          Boolean(previous) &&
          !newDay &&
          previous.mine === message.mine &&
          (!showSender || previous.fromUsername === message.fromUsername) &&
          new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 4 * 60 * 1000;
        const senderColor = colorMap.get(message.fromUsername.toLowerCase()) ?? null;
        return (
          <div key={message.id}>
            {newDay ? <div className={styles.dayChip}><span>{dayLabel(day)}</span></div> : null}
            <div className={`${styles.bubbleRow} ${message.mine ? styles.bubbleRowMine : ""}`}>
              {!message.mine ? (
                grouped ? (
                  <span className={styles.avatarSpacer} />
                ) : (
                  <Avatar name={message.fromUsername} color={senderColor} size="sm" />
                )
              ) : null}
              <div className={`${styles.bubble} ${message.mine ? styles.bubbleMine : ""} ${message.pending ? styles.bubblePending : ""}`}>
                {!message.mine && showSender && !grouped ? <b>@{message.fromUsername}</b> : null}
                <span>{message.body}</span>
                <div className={styles.bubbleMeta}>
                  <button
                    type="button"
                    className={styles.copyBubbleBtn}
                    onClick={() => onCopy(message)}
                    aria-label="Copy message"
                    title="Copy"
                  >
                    <Icon name={copiedId === message.id ? "check" : "copy"} />
                  </button>
                  <time>
                    {clock(message.createdAt)}
                    {message.pending ? " · sending" : message.mine ? ` · ${message.status === "seen" ? "seen" : "sent"}` : ""}
                  </time>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

function Composer({
  value,
  onChange,
  onSend,
  placeholder,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <textarea
        ref={inputRef}
        value={value}
        rows={1}
        maxLength={500}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend();
          }
        }}
      />
      <button type="submit" className={styles.sendButton} aria-label="Send" disabled={!value.trim()}>
        <Icon name="send" />
      </button>
    </form>
  );
}
