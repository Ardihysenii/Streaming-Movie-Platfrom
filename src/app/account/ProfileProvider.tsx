"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Providers } from "@/components/Providers";
import { hydrateProfile, readAccountLibrary, type AccountLibrary } from "@/lib/storage";
import styles from "./AccountRoute.module.css";

type Profile = { id: string; name: string };
type Session = {
  user: { id: string; email: string };
  profiles: Profile[];
  profileId: string;
  library: AccountLibrary;
};
type Action = "create" | "rename" | "delete";
type ProfileContextValue = Session & {
  current: Profile;
  entered: boolean;
  enter: () => void;
  change: (action: Action, profileId: string, name?: string) => Promise<void>;
  select: (id: string) => Promise<void>;
  flush: () => Promise<void>;
};
const Context = createContext<ProfileContextValue | null>(null);
export function useProfile() {
  const profile = useContext(Context);
  if (!profile) throw new Error("Profile unavailable");
  return profile;
}

const pendingSwitch = "midsnack:pending-switch";
const selection = "midsnack:selected-profile";
const events = ["nova:continue-updated", "nova:wishlist-updated", "nova:settings-updated"];

export function ProfileProvider({children}: {children: ReactNode}) {
  const [entered,setEntered] = useState(false);
  const [session,setSession] = useState<Session>();
  const [error,setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      let id = "main";
      try { id = sessionStorage.getItem(selection) || id; } catch {}
      const response = await fetch("/api/account?profile=" + encodeURIComponent(id), {
        cache:"no-store",signal:abort.signal,
      });
      if (abort.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        try { sessionStorage.removeItem("midsnack:guest"); } catch {}
        location.replace("/");
        return;
      }
      if (!response.ok) throw new Error();
      const data: Session = await response.json();
      if (abort.signal.aborted) return;
      if (!data.user?.id || !data.profiles?.some(p=>p.id===data.profileId)) throw new Error();
      // A profile switch reloads its library. Consume the choice once to avoid replaying the picker.
      try {
        const pending = sessionStorage.getItem(pendingSwitch);
        sessionStorage.removeItem(pendingSwitch);
        sessionStorage.setItem(selection,data.profileId);
        setEntered(pending === data.user.id + ":" + data.profileId);
      } catch {}
      hydrateProfile(data.library);
      setSession({...data,library:readAccountLibrary()});
    }
    void load().catch(()=>{if(!abort.signal.aborted)setError("Couldn’t load your account. Check your connection and retry.");});
    return () => abort.abort();
  },[]);
  if (!session) return <main className={styles.accountLoading} role="status">
    {error && <><p>{error}</p><button className={styles.sessionRetry} onClick={()=>location.reload()}>Retry</button></>}
  </main>;
  return <ActiveProfile session={session} entered={entered} enter={()=>setEntered(true)}>{children}</ActiveProfile>;
}

function ActiveProfile({session,children,entered,enter}:{session:Session;children:ReactNode;entered:boolean;enter:()=>void}) {
  const [profiles,setProfiles] = useState(session.profiles);
  const [error,setError] = useState("");
  const [sync] = useState(()=>{
    const ownerId = session.user.id;
    let saved = session.library;
    let pending: Promise<void> | undefined;
    async function put(body: object) {
      const encoded = JSON.stringify({...body,ownerId});
      const response = await fetch("/api/account",{
        method:"PUT", headers:{"Content-Type":"application/json"},body:encoded,
        keepalive: new Blob([encoded]).size < 60000,
      });
      if (response.status === 401 || response.status === 409) location.replace("/");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update this profile.");
      return data;
    }
    // Serialize saves so a late progress response cannot overwrite a newer edit.
    async function drain() {
      while (location.pathname.startsWith("/account")) {
        const current = readAccountLibrary();
        const keys = (["continueWatching","wishlist","settings"] as const)
          .filter(key=>JSON.stringify(current[key]) !== JSON.stringify(saved[key]));
        if (!keys.length) return;
        const library = Object.fromEntries(keys.map(key=>[key,current[key]]));
        await put({profileId:session.profileId,library});
        saved = current;
      }
    }
    async function flush() {
      if (!pending) pending = drain().finally(()=>{pending=undefined;});
      await pending;
      setError("");
    }
    function save() {
      void flush().catch(()=>setError("Changes haven’t synced. Check your connection."));
    }
    return {flush, save, put};
  });

  useEffect(()=>{
    events.forEach(name=>window.addEventListener(name,sync.save));
    window.addEventListener("online",sync.save);
    const check = async () => {
      if (document.hidden) return;
      try {
        if ((sessionStorage.getItem(selection) || "main") !== session.profileId) {
          location.reload();
          return;
        }
        const res = await fetch("/api/account?profile="+encodeURIComponent(session.profileId),{cache:"no-store"});
        if (res.status===401) {location.replace("/");return;}
        if (!res.ok) return;
        const data:Session=await res.json();
        if (data.user.id!==session.user.id || data.profileId!==session.profileId) location.reload();
        else setProfiles(data.profiles);
      } catch { /* The next write also checks account ownership. */ }
    };
    document.addEventListener("visibilitychange",check);
    window.addEventListener("pageshow",check);
    function sessionChanged(event:StorageEvent) {
      if (event.key==="midsnack:session-change") void check();
    }
    window.addEventListener("storage",sessionChanged);
    return ()=>{
      events.forEach(name=>window.removeEventListener(name,sync.save));
      window.removeEventListener("online",sync.save);
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener("pageshow",check);
      window.removeEventListener("storage",sessionChanged);
    };
  },[sync,session]);

  async function select(id:string) {
    await sync.flush();
    sessionStorage.setItem(selection,id);
    sessionStorage.setItem(pendingSwitch,session.user.id + ":" + id);
    location.assign("/account/");
  }
  async function change(action:Action,profileId:string,name?:string) {
    await sync.flush();
    const data = await sync.put({action,profileId,name});
    setProfiles(data.profiles);
  }
  const current = profiles.find(p=>p.id===session.profileId)!;
  return <Context.Provider value={{...session,profiles,current,entered,enter,select,change,flush:sync.flush}}>
    <Providers profileSettings={session.library.settings}>{children}</Providers>
    {error && <div role="alert" className={styles.syncError}>{error} <button onClick={sync.save}>Retry</button></div>}
  </Context.Provider>;
}
