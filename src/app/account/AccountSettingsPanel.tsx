"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  readAccountLibrary,
  writeAccountLibrary,
  type AccountLibrary,
} from "@/lib/storage";
import type { ContinueWatchingItem, WishlistItem } from "@/lib/types";
import styles from "./AccountExperience.module.css";

type AccountUser = { id: string; email: string; isAdmin: boolean };
type AccountResponse = {
  user?: AccountUser;
  library?: Partial<AccountLibrary>;
  message?: string;
  error?: string;
};

const ACCOUNT_OWNER_KEY = "nova:account-owner:v1";
const DATA_EVENTS = ["nova:continue-updated", "nova:wishlist-updated", "nova:settings-updated"];

function mergeByTimestamp<T>(
  localItems: T[],
  remoteItems: T[],
  keyOf: (item: T) => string,
  timestampOf: (item: T) => number,
) {
  const merged = new Map<string, T>();
  for (const item of [...remoteItems, ...localItems]) {
    const key = keyOf(item);
    const current = merged.get(key);
    if (!current || timestampOf(item) >= timestampOf(current)) merged.set(key, item);
  }
  return [...merged.values()];
}

function mergeLibraries(local: AccountLibrary, remote: Partial<AccountLibrary>): AccountLibrary {
  const continueWatching = mergeByTimestamp<ContinueWatchingItem>(
    local.continueWatching,
    Array.isArray(remote.continueWatching) ? remote.continueWatching : [],
    (item) => String(item.id),
    (item) => Number(item.updatedAt) || 0,
  ).sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt)).slice(0, 12);
  const wishlist = mergeByTimestamp<WishlistItem>(
    local.wishlist,
    Array.isArray(remote.wishlist) ? remote.wishlist : [],
    (item) => (item.media_type || "movie") + ":" + String(item.tmdb_id ?? item.id),
    (item) => Number(item.addedAt) || 0,
  ).sort((a, b) => Number(b.addedAt) - Number(a.addedAt));
  return {
    continueWatching,
    wishlist,
    settings: remote.settings && Object.keys(remote.settings).length > 0 ? remote.settings : local.settings,
    hasLocalSettings: true,
  };
}

async function readError(response: Response) {
  try {
    const payload = await response.json();
    return typeof payload.error === "string" ? payload.error : "Account request failed.";
  } catch {
    return "Account request failed.";
  }
}

type AccountSettingsPanelProps = {
  open: boolean;
  onClose: () => void;
  initialEmail?: string;
};

export function AccountSettingsPanel({ open, onClose, initialEmail }: AccountSettingsPanelProps) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [syncMessage, setSyncMessage] = useState("");
  const [notice, setNotice] = useState("");
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadAccount = useCallback(async () => {
    const response = await fetch("/api/account", { cache: "no-store" });
    if (response.status === 401) {
      setUser(null);
      setLoading(false);
      return;
    }
    if (!response.ok) throw new Error(await readError(response));
    const payload = (await response.json()) as AccountResponse;
    if (!payload.user) throw new Error("Account session was not returned.");
    const local = readAccountLibrary();
    const previousOwner = window.localStorage.getItem(ACCOUNT_OWNER_KEY);
    const merged = previousOwner && previousOwner !== payload.user.id
      ? {
          continueWatching: (payload.library?.continueWatching || []),
          wishlist: (payload.library?.wishlist || []),
          settings: payload.library?.settings || local.settings,
        }
      : mergeLibraries(local, payload.library || {});
    writeAccountLibrary(merged);
    window.localStorage.setItem(ACCOUNT_OWNER_KEY, payload.user.id);
    setUser(payload.user);
    setEmail(payload.user.email);
    const saveResponse = await fetch("/api/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ library: readAccountLibrary() }),
    });
    if (!saveResponse.ok) {
      setSyncMessage(await readError(saveResponse));
      return;
    }
    setSyncMessage("Your watch progress and My List are synced.");
    setError("");
  }, []);

  useEffect(() => {
    if (!open) return;
    loadAccount()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Account service is unavailable.");
      })
      .finally(() => setLoading(false));
  }, [open, loadAccount]);

  const syncLibrary = useCallback(async () => {
    if (!user) return;
    setSyncMessage("Saving to your account…");
    try {
      const response = await fetch("/api/account", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ library: readAccountLibrary() }),
      });
      if (response.status === 401) {
        setUser(null);
        setSyncMessage("Your session expired. Sign in again to sync.");
        return;
      }
      if (!response.ok) throw new Error(await readError(response));
      setSyncMessage("Your watch progress and My List are synced.");
    } catch (reason) {
      setSyncMessage(reason instanceof Error ? reason.message : "Could not sync your account data.");
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const scheduleSync = () => {
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => void syncLibrary(), 700);
    };
    DATA_EVENTS.forEach((name) => window.addEventListener(name, scheduleSync));
    return () => {
      DATA_EVENTS.forEach((name) => window.removeEventListener(name, scheduleSync));
      if (syncTimer.current) clearTimeout(syncTimer.current);
    };
  }, [syncLibrary, user]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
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
      const payload = (await response.json().catch(() => ({}))) as AccountResponse;
      if (!response.ok) throw new Error(payload.error || "Account request failed.");
      setPassword("");
      setConfirmation("");
      if (mode === "register") {
        setMode("login");
        setNotice(payload.message || "Your signup request was sent for owner approval.");
        return;
      }
      setNotice("");
      await loadAccount();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setUser(null);
      setEmail("");
      setSyncMessage("You are signed out. Your local browsing data remains on this device.");
      setPassword("");
      setConfirmation("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const local = readAccountLibrary();
  const continueCount = local.continueWatching.length;
  const wishlistCount = local.wishlist.length;

  return (
    <>
      <div
        className={styles.accountSettingsBackdrop}
        aria-hidden="true"
        onClick={onClose}
      />
      <div className={styles.accountSettingsPanel} aria-label="NIGHTOWL account settings" role="dialog" aria-modal="true">
        <button type="button" className={styles.accountSettingsClose} onClick={onClose} aria-label="Close account settings">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>

        <div className={styles.accountSettingsBody}>
          <div className={styles.accountSettingsHeader}>
            <span className={styles.accountSettingsMark} aria-hidden="true">N</span>
            <div>
              <p className={styles.accountSettingsEyebrow}>Across your devices</p>
              <h2 className={styles.accountSettingsTitle}>NIGHTOWL account</h2>
              <p className={styles.accountSettingsDescription}>Keep your progress and My List with you.</p>
            </div>
          </div>

          {loading ? (
            <p className={styles.accountSettingsStatus}>Checking account…</p>
          ) : user ? (
            <>
              <div className={styles.accountSettingsIdentity}>
                <span className={styles.accountSettingsAvatar} aria-hidden="true">{user.email.slice(0, 1).toUpperCase()}</span>
                <div>
                  <strong>{user.email}</strong>
                  <small>{user.isAdmin ? "Owner account" : "Signed in"}</small>
                </div>
              </div>
              {syncMessage && <p className={styles.accountSettingsStatus} role="status">{syncMessage}</p>}
              <div className={styles.accountSettingsStats}>
                <div className={styles.accountSettingsStat}>
                  <span className={styles.accountSettingsStatValue}>{continueCount}</span>
                  <span className={styles.accountSettingsStatLabel}>Continue Watching</span>
                </div>
                <div className={styles.accountSettingsStat}>
                  <span className={styles.accountSettingsStatValue}>{wishlistCount}</span>
                  <span className={styles.accountSettingsStatLabel}>My List</span>
                </div>
              </div>
              <button type="button" className={styles.accountSettingsButton} onClick={handleSignOut} disabled={busy}>
                {busy ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <form className={styles.accountSettingsForm} onSubmit={handleSubmit}>
              <label>
                <span>Email</span>
                <input type="email" name="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label>
                <span>Password</span>
                <input type="password" name="password" autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 12 : 1} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
              {mode === "register" ? (
                <>
                  <p className={styles.accountSettingsHint}>Use at least 12 characters.</p>
                  <label>
                    <span>Confirm password</span>
                    <input type="password" name="confirmation" autoComplete="new-password" required minLength={12} maxLength={256} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
                  </label>
                </>
              ) : null}
              {notice && <p className={styles.accountSettingsNotice} role="status">{notice}</p>}
              {error && <p className={styles.accountSettingsError} role="alert">{error}</p>}
              <button type="submit" className={styles.accountSettingsButton} disabled={busy}>
                {busy ? "Please wait…" : mode === "register" ? "Request account" : "Sign in"}
              </button>
              <button type="button" className={styles.accountSettingsMode} onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setNotice(""); }}>
                {mode === "login" ? "New to NIGHTOWL? Create an account" : "Already have an account? Sign in"}
              </button>
              {mode === "register" ? (
                <p className={styles.accountSettingsHint}>The owner reviews signup requests in Neon. You can sign in after approval.</p>
              ) : (
                <p className={styles.accountSettingsHint}>Sign in to sync your progress and My List.</p>
              )}
            </form>
          )}
          {error && user && <p className={styles.accountSettingsError} role="alert">{error}</p>}
        </div>
      </div>
    </>
  );
}
