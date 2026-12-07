"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  readAccountLibrary,
  writeAccountLibrary,
  type AccountLibrary,
} from "@/lib/storage";
import type { ContinueWatchingItem, WishlistItem } from "@/lib/types";
import "./AccountSettings.css";

type AccountUser = { id: string; email: string; isAdmin: boolean };
type SignupRequest = { id: string; email: string; requestedAt: string };
type AccountResponse = {
  user?: AccountUser;
  library?: Partial<AccountLibrary>;
  requests?: SignupRequest[];
  message?: string;
  error?: string;
};
type AuthMode = "login" | "register";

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

export function AccountSettings() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [syncMessage, setSyncMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [signupRequests, setSignupRequests] = useState<SignupRequest[]>([]);
  const [requestError, setRequestError] = useState("");
  const [requestLoading, setRequestLoading] = useState(false);
  const [approvingId, setApprovingId] = useState("");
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
    const remote = payload.library || {};
    const local = readAccountLibrary();
    const previousOwner = window.localStorage.getItem(ACCOUNT_OWNER_KEY);
    const merged = previousOwner && previousOwner !== payload.user.id
      ? {
          continueWatching: remote.continueWatching || [],
          wishlist: remote.wishlist || [],
          settings: remote.settings || local.settings,
        }
      : mergeLibraries(local, remote);
    writeAccountLibrary(merged);
    window.localStorage.setItem(ACCOUNT_OWNER_KEY, payload.user.id);
    setUser(payload.user);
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
    if (!user?.isAdmin) {
      setSignupRequests([]);
      setRequestError("");
      return;
    }
    setRequestLoading(true);
    fetch("/api/account?view=signup-requests", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return response.json() as Promise<AccountResponse>;
      })
      .then((payload) => setSignupRequests(Array.isArray(payload.requests) ? payload.requests : []))
      .catch((reason: unknown) => {
        setRequestError(reason instanceof Error ? reason.message : "Could not load signup requests.");
      })
      .finally(() => setRequestLoading(false));
  }, [user?.isAdmin]);

  useEffect(() => {
    loadAccount()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Account service is unavailable.");
      })
      .finally(() => setLoading(false));
  }, [loadAccount]);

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

  const handleApproveSignup = async (requestId: string) => {
    setApprovingId(requestId);
    setRequestError("");
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_signup", requestId }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setSignupRequests((current) => current.filter((request) => request.id !== requestId));
    } catch (reason) {
      setRequestError(reason instanceof Error ? reason.message : "Could not approve this account.");
    } finally {
      setApprovingId("");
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
      setSyncMessage("You are signed out. Your local browsing data remains on this device.");
      setPassword("");
      setConfirmation("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-account" aria-labelledby="settings-account-title">
      <div className="settings-account-heading">
        <span className="settings-account-mark" aria-hidden="true">N</span>
        <div>
          <p className="settings-account-eyebrow">Across your devices</p>
          <h3 id="settings-account-title">NIGHTOWL account</h3>
          <p className="settings-account-description">Keep your progress and My List with you.</p>
        </div>
      </div>

      {loading ? <p className="settings-account-status">Checking account…</p> : null}

      {!loading && user ? (
        <div className="settings-account-signed-in">
          <div className="settings-account-identity">
            <span className="settings-account-avatar" aria-hidden="true">{user.email.slice(0, 1).toUpperCase()}</span>
            <div><strong>{user.email}</strong><small>Signed in</small></div>
          </div>
          <p className="settings-account-status" role="status">{syncMessage}</p>
          {user.isAdmin ? (
            <div className="settings-account-requests">
              <div className="settings-account-requests-heading">
                <div>
                  <strong>Signup requests</strong>
                  <span>{signupRequests.length} pending</span>
                </div>
                <button
                  type="button"
                  className="settings-account-refresh"
                  onClick={() => {
                    setRequestError("");
                    setRequestLoading(true);
                    fetch("/api/account?view=signup-requests", { cache: "no-store" })
                      .then(async (response) => {
                        if (!response.ok) throw new Error(await readError(response));
                        return response.json() as Promise<AccountResponse>;
                      })
                      .then((payload) => setSignupRequests(Array.isArray(payload.requests) ? payload.requests : []))
                      .catch((reason: unknown) => setRequestError(reason instanceof Error ? reason.message : "Could not load signup requests."))
                      .finally(() => setRequestLoading(false));
                  }}
                  disabled={requestLoading}
                >
                  {requestLoading ? "Loading…" : "Refresh"}
                </button>
              </div>
              {requestError ? <p className="settings-account-error" role="alert">{requestError}</p> : null}
              {requestLoading && signupRequests.length === 0 ? <p className="settings-account-hint">Loading requests…</p> : null}
              {!requestLoading && signupRequests.length === 0 ? <p className="settings-account-hint">No pending requests.</p> : null}
              {signupRequests.map((request) => (
                <div className="settings-account-request" key={request.id}>
                  <div className="settings-account-request-copy">
                    <strong>{request.email}</strong>
                    <small>Requested {new Date(request.requestedAt).toLocaleDateString()}</small>
                  </div>
                  <button
                    type="button"
                    className="settings-account-button settings-account-approve"
                    onClick={() => void handleApproveSignup(request.id)}
                    disabled={Boolean(approvingId)}
                  >
                    {approvingId === request.id ? "Approving…" : "Approve"}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <button type="button" className="settings-account-button settings-account-button-secondary" onClick={handleSignOut} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}

      {!loading && !user ? (
        <form className="settings-account-form" onSubmit={handleSubmit}>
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
              <p className="settings-account-hint">Use at least 12 characters.</p>
              <label>
                <span>Confirm password</span>
                <input type="password" name="confirmation" autoComplete="new-password" required minLength={12} maxLength={256} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
              </label>
            </>
          ) : null}
          {notice ? <p className="settings-account-notice" role="status">{notice}</p> : null}
          {error ? <p className="settings-account-error" role="alert">{error}</p> : null}
          <button type="submit" className="settings-account-button" disabled={busy}>
            {busy ? "Please wait…" : mode === "register" ? "Request account" : "Sign in"}
          </button>
          <button type="button" className="settings-account-mode" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setNotice(""); }}>
            {mode === "login" ? "New to NIGHTOWL? Create an account" : "Already have an account? Sign in"}
          </button>
          {mode === "register" ? <p className="settings-account-hint">New accounts need owner approval before sign-in is enabled.</p> : <p className="settings-account-hint">Sign in to sync your progress and My List.</p>}
        </form>
      ) : null}

      {error && user ? <p className="settings-account-error" role="alert">{error}</p> : null}
    </section>
  );
}
