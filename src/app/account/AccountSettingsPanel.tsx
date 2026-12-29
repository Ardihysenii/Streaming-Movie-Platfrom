"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useNovaSettings } from "@/components/Providers";
import { readAccountLibrary, writeAccountLibrary, type AccountLibrary } from "@/lib/storage";
import type { ContinueWatchingItem, NovaSettings, WishlistItem } from "@/lib/types";
import styles from "./AccountExperience.module.css";

type AccountUser = { id: string; email: string; isAdmin: boolean };
type AccountResponse = { user?: AccountUser; library?: Partial<AccountLibrary>; error?: string; message?: string };
type CategoryId = "profile" | "security" | "appearance" | "playback" | "language" | "privacy" | "accessibility";
type LocalProfile = { firstName: string; lastName: string; displayName: string; country: string; birthDate: string; avatar: string };

const categories: { id: CategoryId; label: string; icon: string }[] = [
  { id: "profile", label: "Profile", icon: "◉" }, { id: "security", label: "Account security", icon: "⌑" },
  { id: "appearance", label: "Appearance", icon: "◐" }, { id: "playback", label: "Playback", icon: "▶" }, { id: "language", label: "Language & subtitles", icon: "文" },
  { id: "privacy", label: "Privacy & data", icon: "◇" }, { id: "accessibility", label: "Accessibility", icon: "◌" },
];
const DATA_EVENTS = ["nova:continue-updated", "nova:wishlist-updated", "nova:settings-updated"];
const PROFILE_KEY = "midsnack:account-profile:v1";
const EMPTY_PROFILE: LocalProfile = { firstName: "", lastName: "", displayName: "", country: "", birthDate: "", avatar: "" };

async function readError(response: Response) {
  try { const payload = await response.json(); return typeof payload.error === "string" ? payload.error : "Account request failed."; }
  catch { return "Account request failed."; }
}

export function AccountSettingsPanel({ open, onClose, initialEmail }: { open: boolean; onClose: () => void; initialEmail?: string }) {
  const { settings, updateSettings } = useNovaSettings();
  const [category, setCategory] = useState<CategoryId>("profile");
  const [mobileCategoryOpen, setMobileCategoryOpen] = useState(false);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [viewportStyle, setViewportStyle] = useState<CSSProperties>({});
  const [profile, setProfile] = useState<LocalProfile>(EMPTY_PROFILE);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState("");
  const drawerRef = useRef<HTMLElement>(null);

  const loadAccount = useCallback(async () => {
    const response = await fetch("/api/account", { cache: "no-store" });
    if (response.status === 401) { setUser(null); setLoading(false); return; }
    if (!response.ok) throw new Error(await readError(response));
    const payload = await response.json() as AccountResponse;
    if (!payload.user) throw new Error("Account session was not returned.");
    setUser(payload.user);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    setError("");
    setStatus("");
    setMobileCategoryOpen(false);
    try {
      const savedProfile = window.localStorage.getItem(PROFILE_KEY);
      setProfile(savedProfile ? { ...EMPTY_PROFILE, ...JSON.parse(savedProfile) as Partial<LocalProfile> } : EMPTY_PROFILE);
    } catch { setProfile(EMPTY_PROFILE); }
    loadAccount()
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Account service is unavailable."))
      .finally(() => setLoading(false));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const updateViewport = () => setViewportStyle({
      "--account-settings-vv-height": `${viewport?.height ?? window.innerHeight}px`,
      "--account-settings-vv-offset": `${viewport?.offsetTop ?? 0}px`,
    } as CSSProperties);
    updateViewport();
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open, loadAccount, onClose]);

  const current = readAccountLibrary();
  const toggleSetting = (key: keyof NovaSettings) => updateSettings({ [key]: !settings[key as keyof NovaSettings] as never });
  const saveLibrary = async (next: AccountLibrary, message: string) => {
    writeAccountLibrary(next);
    setStatus(message);
    if (!user) return;
    try {
      const response = await fetch("/api/account", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: next }) });
      if (!response.ok) throw new Error(await readError(response));
      setStatus(`${message} Synced to your account.`);
    } catch (reason) { setStatus(reason instanceof Error ? `${message} Sync failed: ${reason.message}` : `${message} Sync failed.`); }
  };
  const signOut = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
      if (!response.ok) throw new Error(await readError(response));
      setUser(null); setStatus("You are signed out. Local browsing data stays on this device.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not sign out."); }
    finally { setBusy(false); }
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileError("");
    if (!profile.firstName.trim() || !profile.lastName.trim() || !profile.displayName.trim()) {
      setProfileError("Add your first name, surname, and display name before saving.");
      return;
    }
    try {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      setProfileSaved(true);
      setStatus("Profile details saved on this device.");
    } catch { setProfileError("Could not save these profile details in this browser."); }
  };

  const selectAvatar = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024) {
      setProfileError("Choose an image smaller than 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setProfile((currentProfile) => ({ ...currentProfile, avatar: reader.result as string }));
        setProfileSaved(false);
        setProfileError("");
      }
    };
    reader.onerror = () => setProfileError("Could not read that image.");
    reader.readAsDataURL(file);
  };

  const activeCategory = categories.find((item) => item.id === category) || categories[0];
  const unavailable = (title: string, detail: string) => <div className={styles.accountSettingsInfoCard}><strong>{title}</strong><p>{detail}</p><small>This service is not connected to this account yet.</small></div>;
  const toggleRow = (label: string, key: keyof NovaSettings) => <div className={styles.accountSettingsToggleRow} key={key}><label className={styles.accountSettingsToggleLabel}>{label}</label><button type="button" className={`${styles.accountSettingsToggle} ${settings[key as keyof NovaSettings] ? styles.accountSettingsToggleOn : ""}`} onClick={() => toggleSetting(key)} aria-label={label} aria-pressed={Boolean(settings[key as keyof NovaSettings])} /></div>;

  return <>
    <button className={styles.accountSettingsBackdrop} type="button" data-visible={open} aria-label="Close settings" onClick={onClose} tabIndex={open ? 0 : -1} />
    <aside ref={drawerRef} style={viewportStyle} className={`${styles.accountSettingsDrawer} ${open ? styles.accountSettingsDrawerOpen : ""} ${styles.accountSettingsPremium}`} aria-label="Account settings" role="dialog" aria-modal="true" aria-hidden={!open} inert={!open}>
      <header className={styles.accountSettingsPremiumHead}>
        <div className={styles.accountSettingsPremiumTitle}><span className={styles.accountSettingsPremiumEyebrow}>MIDSnack ACCOUNT</span><h2>Settings</h2><p>Manage your account and streaming experience.</p></div>
        <button type="button" className={styles.accountSettingsClose} onClick={onClose} aria-label="Close settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </header>
      <div className={styles.accountSettingsPremiumLayout}>
        <nav className={`${styles.accountSettingsCategoryNav} ${mobileCategoryOpen ? styles.accountSettingsCategoryNavMobileOpen : ""}`} aria-label="Settings categories">
          {categories.map((item) => <button key={item.id} type="button" className={`${styles.accountSettingsCategoryButton} ${category === item.id ? styles.accountSettingsCategoryButtonActive : ""}`} onClick={() => { setCategory(item.id); setMobileCategoryOpen(true); }} aria-current={category === item.id ? "page" : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}<b aria-hidden="true">›</b></button>)}
        </nav>
        <main className={`${styles.accountSettingsPremiumContent} ${mobileCategoryOpen ? styles.accountSettingsPremiumContentMobileOpen : ""}`}>
          <button type="button" className={styles.accountSettingsMobileBack} onClick={() => setMobileCategoryOpen(false)}>‹ <span>All settings</span></button>
          <div className={styles.accountSettingsCategoryHeading}><span aria-hidden="true">{activeCategory.icon}</span><div><h3>{activeCategory.label}</h3><p>Settings for your MidSnack experience.</p></div></div>
          {loading ? <div className={styles.accountSettingsSkeletonBlock} /> : null}
          {error ? <p className={styles.accountSettingsError} role="alert">{error}</p> : null}
          {status ? <p className={styles.accountSettingsStatus} role="status">{status}</p> : null}
          {!loading && category === "profile" ? <>
            {user ? <>
              <div className={styles.accountSettingsIdentity}><span className={styles.accountSettingsAvatar}>{profile.avatar ? <img src={profile.avatar} alt="" /> : (profile.displayName || user.email).slice(0, 1).toUpperCase()}</span><div><strong>{profile.displayName || user.email}</strong><small>{user.email}</small></div></div>
              <form className={styles.accountSettingsProfileForm} onSubmit={saveProfile}>
                <div className={styles.accountSettingsAvatarEditor}><span className={styles.accountSettingsAvatar}>{profile.avatar ? <img src={profile.avatar} alt="" /> : (profile.displayName || user.email).slice(0, 1).toUpperCase()}</span><div><strong>Profile photo</strong><small>Choose an image up to 2 MB. It stays on this device.</small><label className={styles.accountSettingsUploadButton}>Change photo<input type="file" accept="image/*" onChange={(event) => selectAvatar(event.currentTarget.files?.[0])} /></label>{profile.avatar ? <button type="button" className={styles.accountSettingsTextButton} onClick={() => { setProfile((value) => ({ ...value, avatar: "" })); setProfileSaved(false); }}>Remove photo</button> : null}</div></div>
                <div className={styles.accountSettingsProfileGrid}><label>First name<input autoComplete="given-name" value={profile.firstName} onChange={(event) => { setProfile((value) => ({ ...value, firstName: event.target.value })); setProfileSaved(false); }} /></label><label>Surname<input autoComplete="family-name" value={profile.lastName} onChange={(event) => { setProfile((value) => ({ ...value, lastName: event.target.value })); setProfileSaved(false); }} /></label></div>
                <label>Display name<input autoComplete="nickname" maxLength={40} value={profile.displayName} onChange={(event) => { setProfile((value) => ({ ...value, displayName: event.target.value })); setProfileSaved(false); }} /></label>
                <label>Email address<input type="email" value={user.email} readOnly aria-readonly="true" /><small>Email changes require verification and are not available yet.</small></label>
                <div className={styles.accountSettingsProfileGrid}><label>Country or region<input autoComplete="country-name" value={profile.country} onChange={(event) => { setProfile((value) => ({ ...value, country: event.target.value })); setProfileSaved(false); }} /></label><label>Date of birth <span className={styles.accountSettingsOptional}>optional</span><input type="date" value={profile.birthDate} onChange={(event) => { setProfile((value) => ({ ...value, birthDate: event.target.value })); setProfileSaved(false); }} /></label></div>
                {profileError ? <p className={styles.accountSettingsError} role="alert">{profileError}</p> : null}
                <div className={styles.accountSettingsProfileActions}><button className={styles.accountSettingsButton} type="submit">{profileSaved ? "Saved" : "Save profile"}</button><button className={styles.accountSettingsButtonOutline} type="button" onClick={() => { try { const saved = window.localStorage.getItem(PROFILE_KEY); setProfile(saved ? { ...EMPTY_PROFILE, ...JSON.parse(saved) as Partial<LocalProfile> } : EMPTY_PROFILE); setProfileError(""); setProfileSaved(true); } catch { setProfile(EMPTY_PROFILE); } }}>Reset</button></div>
              </form>
              <div className={styles.accountSettingsStatRow}><div className={styles.accountSettingsStat}><span className={styles.accountSettingsStatValue}>{current.continueWatching.length}</span><span className={styles.accountSettingsStatLabel}>Continue Watching</span></div><div className={styles.accountSettingsStat}><span className={styles.accountSettingsStatValue}>{current.wishlist.length}</span><span className={styles.accountSettingsStatLabel}>My List</span></div></div>
              <p className={styles.accountSettingsInlineNote}>Profile details and photo are saved locally in this browser. Account email and viewing data remain linked to your signed-in account.</p>
            </> : unavailable("Sign-in required", "Sign in to manage your profile and synced watch data.")}
          </> : null}
          {!loading && category === "security" ? <>
            {user ? <div className={styles.accountSettingsIdentity}><span className={styles.accountSettingsAvatar}>✓</span><div><strong>Account is signed in</strong><small>{user.email}</small></div></div> : unavailable("No active session", "Sign in to view account security settings.")}
            {user ? <button type="button" className={styles.accountSettingsButtonDanger} onClick={signOut} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button> : null}
          </> : null}
          {!loading && category === "appearance" ? <div className={styles.accountSettingsPremiumCard}><div className={styles.accountSettingsPremiumField}><label>Accent color</label><div className={styles.accountSettingsAccentPicker}>{[{ value: "signal", label: "Signal red", dot: "#e50914" }, { value: "cobalt", label: "Cobalt blue", dot: "#2563eb" }, { value: "sage", label: "Sage green", dot: "#4ade80" }].map((accent) => <button key={accent.value} type="button" className={`${styles.accountSettingsAccentChip} ${settings.accent === accent.value ? styles.accountSettingsAccentChipActive : ""}`} onClick={() => updateSettings({ accent: accent.value as "signal" | "cobalt" | "sage" })} aria-pressed={settings.accent === accent.value}><span className={styles.accountSettingsAccentDot} style={{ backgroundColor: accent.dot }} />{accent.label}</button>)}</div></div><div className={styles.accountSettingsPremiumField}><label htmlFor="account-settings-density">Layout density</label><select id="account-settings-density" className={styles.accountSettingsSelect} value={settings.density} onChange={(event) => updateSettings({ density: event.target.value as "cinematic" | "compact" })}><option value="cinematic">Cinematic</option><option value="compact">Compact</option></select></div>{toggleRow("Show film grain", "showFilmGrain")}</div> : null}
          {!loading && category === "playback" ? <div className={styles.accountSettingsPremiumCard}>{toggleRow("Autoplay hero previews", "autoplayHero")}{toggleRow("Autoplay next episode", "autoplayPlayer")}</div> : null}
          {!loading && category === "language" ? <div className={styles.accountSettingsPremiumCard}><div className={styles.accountSettingsPremiumField}><label htmlFor="account-subtitle-language">Default subtitle language</label><select id="account-subtitle-language" className={styles.accountSettingsSelect} value={settings.subtitleLanguage} onChange={(event) => updateSettings({ subtitleLanguage: event.target.value })}>{["en", "es", "fr", "de", "it", "pt", "nl", "ja", "ko", "zh"].map((lang) => <option key={lang} value={lang}>{lang.toUpperCase()}</option>)}</select></div><p className={styles.accountSettingsInlineNote}>Saved as your preference. The player’s own subtitle selection takes priority when active.</p></div> : null}
          {!loading && category === "privacy" ? <div className={styles.accountSettingsPremiumCard}><p className={styles.accountSettingsInlineNote}>Manage viewing data stored with your account. Clearing is permanent.</p><button type="button" className={styles.accountSettingsButtonOutline} onClick={() => { if (window.confirm("Clear Continue Watching history? This cannot be undone.")) void saveLibrary({ continueWatching: [], wishlist: current.wishlist, settings: current.settings }, "Continue Watching cleared."); }}>Clear Continue Watching</button><button type="button" className={styles.accountSettingsButtonOutline} onClick={() => { if (window.confirm("Clear My List? This cannot be undone.")) void saveLibrary({ continueWatching: current.continueWatching, wishlist: [], settings: current.settings }, "My List cleared."); }}>Clear My List</button></div> : null}
          {!loading && category === "accessibility" ? <div className={styles.accountSettingsPremiumCard}>{toggleRow("Reduce motion", "reduceMotion")}</div> : null}
        </main>
      </div>
    </aside>
  </>;
}
