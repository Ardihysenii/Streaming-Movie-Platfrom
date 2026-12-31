import Image from "next/image";
import { useState } from "react";
import { useProfile } from "./ProfileProvider";
import { ProfileAvatar, profileKey, useProfilePhotos } from "./ProfileAvatar";
import s from "./ProfilePicker.module.css";

export default function ProfilePicker() {
  const { user, current, profiles, enter, select, change } = useProfile();
  const [photos] = useProfilePhotos(user.id, profiles);
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const index = profiles.findIndex(p => p.id === editing);
  const target = profiles[index];

  function edit(id: string, value: string) {
    setError("");
    setDeleting(false);
    setEditing(id);
    setName(value);
  }

  async function choose(id: string) {
    if (id === current.id) return enter();
    setBusy(true);
    setError("");
    try {
      await select(id);
    } catch {
      setBusy(false);
      setError("Couldn’t switch profiles. Please try again.");
    }
  }

  async function save() {
    if (busy || editing === null) return;
    setBusy(true);
    setError("");
    try {
      if (deleting && target) {
        await change("delete", target.id);
        try { localStorage.removeItem(profileKey(user.id, target.id)); } catch {}
      } else if (editing) {
        await change("rename", editing, name.trim());
      } else {
        await change("create", current.id, name.trim());
      }
      setEditing(null);
      setDeleting(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className={s.screen} aria-busy={busy}>
    <Image unoptimized width={768} height={191} className={s.brand} src="/account/midsnack-logo.png" alt="MidSnack" />
    <section className={s.panel}>
      {editing === null ? <>
        <h1>{manage ? "Manage Profiles" : "Who’s watching?"}</h1>
        <div className={s.grid}>
          {profiles.map((profile, i) => (
            <button key={profile.id} disabled={busy} title={profile.name}
              onClick={() => manage ? edit(profile.id, profile.name) : void choose(profile.id)}>
              <span className={s.tile}>
                <ProfileAvatar index={i} photo={photos[profile.id]} large />
                {manage && <span className={s.pencil} aria-hidden="true">
                  <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.6">
                    <path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/>
                  </svg>
                </span>}
              </span>
              <span className={s.name}>{profile.name}</span>
            </button>
          ))}
          {profiles.length < 5 && <button disabled={busy} onClick={() => edit("", "")}>
            <span className={s.add} aria-hidden="true"><svg width="60%" viewBox="0 0 64 64">
              <circle cx="32" cy="32" r="31" fill="currentColor"/>
              <path d="M32 14v36M14 32h36" stroke="#141414" strokeWidth="6"/>
            </svg></span>
            <span className={s.name}>Add Profile</span>
          </button>}
        </div>
        <button className={manage ? s.primary : s.action} disabled={busy}
          onClick={() => {setManage(!manage); setError("");}}>
          {manage ? "Done" : "Manage Profiles"}
        </button>
      </> : <form onSubmit={event => {event.preventDefault(); void save();}}>
        <h1>{deleting ? "Delete Profile?" : editing ? "Edit Profile" : "Add Profile"}</h1>
        <div className={s.editor}>
          <span className={s.tile}><ProfileAvatar large index={target ? index : profiles.length} photo={target && photos[target.id]} /></span>
          {deleting ? <p>Delete {target?.name} and their saved titles and viewing history? This cannot be undone.</p> :
            <input autoFocus required maxLength={40} aria-label="Profile name" placeholder="Name" value={name} onChange={e=>setName(e.target.value)} />}
        </div>
        <button className={s.primary} disabled={busy || (!deleting && !name.trim())}>{deleting ? "Delete Profile" : "Save"}</button>
        <button type="button" className={s.action} disabled={busy} onClick={()=>{setEditing(null);setError("");}}>Cancel</button>
        {!deleting && target && target.id !== "main" && target.id !== current.id &&
          <button type="button" className={s.action} disabled={busy} onClick={()=>setDeleting(true)}>Delete Profile</button>}
      </form>}
      {error && <p role="alert">{error}</p>}
    </section>
  </main>;
}
