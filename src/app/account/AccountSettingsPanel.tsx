"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useNovaSettings } from "@/components/Providers";
import { useProfile } from "./ProfileProvider";
import { writeAccountLibrary, type AccountLibrary } from "@/lib/storage";
import s from "./AccountSettingsPanel.module.css";

const pages = [
  ["Profile", "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21a8 7 0 0 1 16 0"],
  ["Playback", "M3 4h18v15H3z M10 8l6 3.5-6 3.5z"],
  ["My library", "M5 3h14v18l-7-5-7 5z"],
  ["Accessibility", "M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M3 8l9 2 9-2 M12 10v4l-5 7 M12 14l5 7"],
  ["Security & data", "M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 12l3 3 5-6"],
  ["Overview","M3 10l9-7 9 7v11h-6v-7H9v7H3z"],
  ["Help Center","M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 1-1 2 M12 17h.1"],
] as const;
const blank = { firstName:"", lastName:"", displayName:"", country:"", birthDate:"", avatar:"", large:false, contrast:false };
type Library = Pick<AccountLibrary,"continueWatching"|"wishlist">;
type User = {id:string; email:string};
type Props = {viewer?:User; library:Library; onLibraryChange:(next:Library)=>void};
const tiles = [
  "linear-gradient(160deg, #1699ed, #0668c2)",
  "linear-gradient(160deg, #ffcf38, #f29909)",
  "linear-gradient(160deg, #6dc74a, #288936)",
  "linear-gradient(160deg, #fa4741, #bf151e)",
  "linear-gradient(160deg, #11676d, #07353e)",
];

function profileKey(owner: string | undefined, id: string) {
  return "midsnack:account-profile:v2:" + owner + (id === "main" ? "" : ":" + id);
}

function ProfileAvatar({ index, photo, large = false }: { index: number; photo?: string; large?: boolean }) {
  const size = large ? 68 : 36;
  return (
    <span className={large ? s.avatar : s.thumb} style={{ background: tiles[index] }} aria-hidden="true">
      {photo ? <Image width={size} height={size} unoptimized src={photo} alt="" /> : (
        <svg viewBox="0 0 100 100" width="100%" height="100%" fill="white">
          <circle cx="26" cy="36" r="4.4" />
          <circle cx="74" cy="36" r="4.4" />
          <path d="M29 61 Q50 78 74 58" fill="none" stroke="white" strokeWidth="5" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

function Icon({path}:{path:string}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path}/></svg>;
}

export function AccountSettingsPanel({viewer,library,onLibraryChange}:Props) {
  const { current, profiles, select, change, flush } = useProfile();
  const key = profileKey(viewer?.id, current.id);
  const [adding,setAdding] = useState(false);
  const [newName,setNewName] = useState("");
  const [removeProfile,setRemoveProfile] = useState("");
  const [switchError,setSwitchError] = useState("");
  const [entry,setEntry]=useState<number|null>(null);
  const onClose=()=>setEntry(null);
  const [expanded,setExpanded]=useState(false);
  const menu=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const delay=useRef<number|undefined>(undefined);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!viewer) return;
    function refresh() {
      const next: Record<string, string> = {};
      for (const { id } of profiles) {
        try {
          const saved = JSON.parse(localStorage.getItem(profileKey(viewer?.id, id)) || "{}");
          if (typeof saved?.avatar === "string") next[id] = saved.avatar;
        } catch { /* Use the default tile for unreadable local data. */ }
      }
      setPhotos(next);
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [viewer, profiles]);
  useEffect(()=>{
    function outside(e:PointerEvent){
      if(!menu.current?.contains(e.target as Node))setExpanded(false);
    }
    document.addEventListener("pointerdown",outside);
    return ()=>{document.removeEventListener("pointerdown",outside);window.clearTimeout(delay.current);};
  },[]);
  function launch(index:number){
    setExpanded(false);
    trigger.current?.focus({preventScroll:true});
    setEntry(index);
  }
  const viewerName=current.name;
  const currentIndex = profiles.indexOf(current);
  const avatar = <ProfileAvatar index={currentIndex} photo={photos[current.id]} />;


  const {settings,updateSettings} = useNovaSettings();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [page,setPage] = useState(0);

  const [user,setUser] = useState<User>();
  const [saved,setSaved] = useState(blank);
  const [profile,setProfile] = useState(blank);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [removeIndex,setRemoveIndex]=useState<number|null>(null);
  const [confirm,setConfirm] = useState<"continueWatching"|"wishlist"|"logout"|"discard"|null>(null);
  const dirty = JSON.stringify(profile)!==JSON.stringify(saved);
  useEffect(()=>{
    if(entry===null) return;
    const initial=entry;
    const el=dialog.current!;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    el.showModal();
    const viewport=window.visualViewport;
    const resize=()=>{
      el.style.height=(viewport?.height??window.innerHeight)+"px";
      el.style.top=(viewport?.offsetTop??0)+"px";
    };
    resize();
    viewport?.addEventListener("resize",resize);
    viewport?.addEventListener("scroll",resize);
    const abort=new AbortController();
    async function load(){
      setLoading(true); setPage(initial===7?4:initial);  setConfirm(null);setRemoveIndex(null);
      setUser(undefined); setError(""); setMessage(""); setProfile(blank); setSaved(blank);
      try {
        if(!viewer) throw new Error("Sign in again to manage this account.");
        setUser(viewer);
        const value={...blank,...JSON.parse(localStorage.getItem(key) || "{}"),displayName:current.name};
        setAdding(false);setRemoveProfile("");setNewName("");
        setSaved(value);setProfile(value);if(initial===7)setConfirm("logout");
      } catch(reason){if(!abort.signal.aborted)setError(reason instanceof Error?reason.message:"Could not load profile.");}
      finally{if(!abort.signal.aborted)setLoading(false);}
    }
    void load();
    return ()=>{
      abort.abort(); el.close(); document.body.style.overflow=previous;
      viewport?.removeEventListener("resize",resize);
      viewport?.removeEventListener("scroll",resize);
    };
  },[entry,key,viewer,current.name]);

  function navigate(index:number){
    setPage(index);setMessage("");setError("");setConfirm(null);setRemoveIndex(null);
    if(content.current)content.current.scrollTop=0;
  }
  function close(){
    if(busy)return;
    if(confirm){setConfirm(null);setRemoveIndex(null);return;}
    if(dirty){setConfirm("discard");return;}
    onClose();
  }
  async function save(event:FormEvent){
    event.preventDefault();
    if(!user)return;
    const next={...profile,displayName:profile.displayName.trim(),firstName:profile.firstName.trim(),lastName:profile.lastName.trim()};
    if(next.birthDate && next.birthDate>new Date().toLocaleDateString("sv-SE")){
      navigate(0);setError("Date of birth cannot be in the future.");return;
    }
    try{
      setBusy(true);
      if (next.displayName !== current.name) await change("rename",current.id,next.displayName);
      localStorage.setItem(key,JSON.stringify(next));
      setProfile(next);setSaved(next);setPhotos(old => ({ ...old, [current.id]: next.avatar }));setError("");setMessage("Profile saved.");
    }catch(reason){setError(reason instanceof Error?reason.message:"Could not save profile.");}
    finally{setBusy(false);}
  }
  async function photo(file?:File){
    if(!file)return;
    if(!file.type.startsWith("image/")||file.size>2097152){setError("Choose an image up to 2 MB.");return;}
    setBusy(true);
    try{
      const image=await createImageBitmap(file);
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=256;
      const size=Math.min(image.width,image.height);
      canvas.getContext("2d")!.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,256,256);
      image.close();
      const avatar=canvas.toDataURL("image/jpeg",.92);
      setProfile(p=>({...p,avatar}));setError("");setMessage("");
    }catch{setError("Could not open this image. Try a JPEG or PNG.");}
    finally{setBusy(false);}
  }
  async function proceed(){
    if(!confirm||busy)return;
    if(confirm==="discard"){onClose();return;}
    setBusy(true);setError("");setMessage("");
    try{
      const logout=confirm==="logout";
      const next={...library,[confirm]:logout||removeIndex===null?[]:library[confirm].filter((_,i)=>i!==removeIndex),settings};
      if(logout){
        await flush();
        const res=await fetch("/api/account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"logout"})});
        if(!res.ok)throw new Error("Could not sign out.");
        try {
          sessionStorage.removeItem("midsnack:guest");
          sessionStorage.removeItem("midsnack:selected-profile");
          localStorage.setItem("midsnack:session-change", String(Date.now()));
        } catch { /* The session cookie was already cleared. */ }
        location.replace("/");
        return;
      }
      onLibraryChange(next);
      writeAccountLibrary(next);
      await flush();
      setMessage("Library updated.");
    }catch(reason){setError(reason instanceof Error?reason.message:"Request failed.");}
    finally{setBusy(false);setConfirm(null);setRemoveIndex(null);}
  }
  async function manage(action:"create"|"delete"|"switch",id:string) {
    setError("");setBusy(true);setSwitchError("");
    try {
      if(action==="switch") { await select(id); return; }
      await change(action,id,newName.trim());
      if(action==="delete") localStorage.removeItem(profileKey(viewer?.id,id));
      setAdding(false);setRemoveProfile("");setNewName("");
    } catch(reason) {
      const msg=reason instanceof Error ? reason.message : "Unable to update profile.";
      if(entry===null)setSwitchError(msg);else setError(msg);
    } finally {setBusy(false);}
  }
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify({profile:saved,library,settings},null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download="midsnack-library.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const name=profile.displayName.trim()||[profile.firstName,profile.lastName].join(" ").trim()||user?.email.split("@")[0]||"Viewer";
  function toggle(label:string,hint:string,key:"autoplayHero"|"autoplayPlayer"|"reduceMotion"|"large"|"contrast"){
    const local=key==="large"||key==="contrast";
    const checked=local?profile[key]:settings[key];
    return <button type="button" role="switch" aria-checked={checked} className={s.row} onClick={()=>{
      if(local)setProfile({...profile,[key]:!checked});
      else updateSettings({[key]:!checked});
      setMessage("");
    }}><span>{label}<small>{hint}</small></span><i/></button>;
  }
  const lists={continueWatching:"Continue Watching",wishlist:"My List"};
  const action=confirm==="logout"?"Sign out":confirm==="discard"?"Discard changes":confirm?removeIndex!==null?"Remove title":"Clear "+lists[confirm]:"";
  return <>
    <div ref={menu} className={s.menu}
      onPointerEnter={e=>{window.clearTimeout(delay.current);if(e.pointerType==="mouse" && entry===null)setExpanded(true);}}
      onPointerLeave={e=>{if(e.pointerType==="mouse")delay.current=window.setTimeout(()=>setExpanded(false),240);}}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setExpanded(false);}}
      onKeyDown={e=>{if(e.key==="Escape"){setExpanded(false);trigger.current?.focus();}}}>
      <button type="button" className={s.trigger} ref={trigger} aria-expanded={expanded} aria-label="Profile and account settings"
        onClick={e=>{if(e.detail && window.matchMedia("(hover:hover)").matches) launch(5);else setExpanded(!expanded);}}>
        {avatar}<span className={s.caret}/>
      </button>
      {expanded&&<div className={s.dropdown}>
        {profiles.map((p,i)=><button key={p.id} disabled={busy} onClick={()=>p.id===current.id?launch(0):void manage("switch",p.id)}>
          <ProfileAvatar index={i} photo={photos[p.id]} />
          <strong>{p.name}</strong>{p.id===current.id?" ✓":""}
        </button>)}
        {switchError && <p role="alert">{switchError}</p>}
        {([0,5,2,1,6] as const).map(index=><button key={index} onClick={()=>launch(index)}>
          <Icon path={pages[index][1]}/>{index===0?"Manage profiles":index===5?"Account":pages[index][0]}
        </button>)}
        {viewer&&<button className={s.exit} onClick={()=>launch(7)}>Sign out of MidSnack</button>}
      </div>}
    </div>
    <dialog ref={dialog} className={s.drawer} aria-label="Settings" data-large={profile.large} data-contrast={profile.contrast}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===dialog.current)close();}}>
    <div className={s.shell} data-overview={page===5} data-detail="true" inert={!!confirm}>
      <header><button className={s.back} onClick={()=>navigate(5)} aria-label="All settings"><Icon path="M15 5l-7 7 7 7"/></button>
        <h2>Account</h2><button className={s.close} onClick={close} aria-label="Close settings"><Icon path="M6 6l12 12M18 6L6 18"/></button>
      </header>
      <nav aria-label="Settings categories">
        {[5,0,4,1,2,3,6].map(index=><button key={pages[index][0]} aria-current={index===page?"page":undefined} onClick={()=>navigate(index)}><Icon path={pages[index][1]}/>{pages[index][0]}<span>›</span></button>)}
      </nav>
      <form id="viewer-profile" onSubmit={save} style={{display:"contents"}}><section ref={content} key={page} className={s.content}>
        <h3>{page===5?"Account overview":pages[page][0]}</h3>
        {loading?<p role="status">Loading account…</p>:<>
          {(page===5||page===0)&&<div className={s.profileBox}>
            <h4>Profiles · {profiles.length} of 5</h4>
            {profiles.map((p,i)=><div className={s.profileRow} key={p.id}>
              <ProfileAvatar index={i} photo={photos[p.id]} />
              <div><strong>{p.name}</strong><small>{p.id===current.id?"Current profile":p.id==="main"?"Primary profile":"Viewing profile"}</small></div>
              {p.id===current.id ? <button type="button" onClick={()=>{navigate(0);requestAnimationFrame(()=>content.current?.querySelector<HTMLInputElement>('[autocomplete="nickname"]')?.focus());}}>Edit</button> :
              <button type="button" disabled={busy||dirty} onClick={()=>void manage("switch",p.id)}>Switch</button>}
              {p.id!==current.id && p.id!=="main" && <button type="button" disabled={busy||dirty} onClick={()=>setRemoveProfile(p.id)}>Delete</button>}
            </div>)}
            {removeProfile && <div className={s.profileAction}>
              <p>Delete {profiles.find(p=>p.id===removeProfile)?.name} and their list and viewing history? This cannot be undone.</p>
              <button type="button" disabled={busy} onClick={()=>void manage("delete",removeProfile)}>Delete profile</button>
              <button type="button" onClick={()=>setRemoveProfile("")}>Cancel</button>
            </div>}
            {profiles.length<5 && !removeProfile && (adding?<div className={s.profileAction}>
              <input aria-label="New profile name" maxLength={40} placeholder="Profile name" value={newName} onChange={e=>setNewName(e.target.value)}
                onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(newName.trim()&&!busy)void manage("create",current.id);}}}/>
              <button type="button" disabled={busy||!newName.trim()} onClick={()=>void manage("create",current.id)}>Create profile</button>
              <button type="button" onClick={()=>setAdding(false)}>Cancel</button>
            </div>:<button type="button" disabled={dirty||busy} onClick={()=>setAdding(true)}>＋ Add profile</button>)}
          </div>}
          {page===5&&<>
            <div className={s.banner}>{avatar}<div><strong>{viewerName}</strong><small>{user?.email}</small></div></div>
            <h4>Quick links</h4>
            <div className={s.links}>{[0,4,1,2,3,6].map(index=>
              <button type="button" key={index} onClick={()=>navigate(index)}>
                <Icon path={pages[index][1]}/><span>{["Manage profiles","Playback settings","My library","Accessibility","Security & data","","Help Center"][index]}
                <small>{[ "Name, photo and personal details", "Autoplay and previews", library.continueWatching.length+" in progress · "+library.wishlist.length+" saved", "Motion, contrast and text size", "Sign-in details and data export", "", "Common questions"][index]}</small></span>
                <Icon path="M9 5l7 7-7 7"/>
              </button>)}</div>
            {user&&<button type="button" className={s.danger} onClick={()=>setConfirm("logout")}>Sign out of MidSnack</button>}
          </>}
          {page===6&&<div className={s.card}>
            <details><summary>How do I save a title?</summary><p>Select My List on a title. Find your saved titles in My Space.</p></details>
            <details><summary>Where is my profile saved?</summary><p>Your profile name, library and playback settings sync to your account. Photos and personal details stay on this device.</p></details>
            <details><summary>How do I stop previews?</summary><p>Open Playback and turn off Autoplay previews. Your next desktop homepage visit will use still artwork.</p></details>
            <details><summary>How do I clear viewing activity?</summary><p>Open My library to remove a single title or clear Continue Watching.</p></details>
          </div>}
          {page===0&&user&&<div onChange={()=>{setMessage("");setError("");}}>
            <div className={s.identity}>
              <ProfileAvatar index={currentIndex} photo={profile.avatar} large />
              <div><strong>{name}</strong><small>{user.email}</small>
                <input hidden ref={upload} type="file" accept="image/*" onChange={e=>{void photo(e.target.files?.[0]);e.target.value="";}}/>
                <button type="button" onClick={()=>upload.current?.click()} disabled={busy}>Change photo</button>
                {profile.avatar&&<button type="button" onClick={()=>setProfile({...profile,avatar:""})}>Remove</button>}
              </div>
            </div>
            <div className={s.fields}>
              {([["displayName","Display name","nickname"],["firstName","First name","given-name"],["lastName","Surname","family-name"],["country","Country or region","country-name"],["birthDate","Date of birth","bday"]] as const).map(([key,label,auto])=>
                <label key={key}>{label}<input type={key==="birthDate"?"date":"text"} max={key==="birthDate"?new Date().toLocaleDateString("sv-SE"):undefined} placeholder={key==="displayName"?name:"Optional"} autoComplete={auto} maxLength={key==="displayName"?40:60} value={profile[key]} onChange={e=>setProfile({...profile,[key]:e.target.value})}/></label>)}
            </div>
            <p>Your photo and personal details stay in this browser. Choose an image up to 2 MB.</p>
          </div>}
          {page===1&&<div className={s.card}>{toggle("Autoplay video","Start playback when you open a title on supported players.","autoplayPlayer")}
            {toggle("Autoplay previews","Play trailers on the desktop homepage and when hovering over titles.","autoplayHero")}
            <label className={s.interval}>Mobile spotlight rotation<select value={settings.heroInterval} onChange={e=>updateSettings({heroInterval:Number(e.target.value)})}>
              {[4,6,8,10,12].map(n=><option key={n} value={n}>{n} seconds</option>)}
            </select></label></div>}
          {page===2&&Object.entries(lists).map(([key,title])=>{
            const id=key as keyof typeof lists;
            const items=library[id];
            return <div className={s.card} key={key}><strong>{title} · {items.length}</strong>
              {items.length?<><details><summary>View titles</summary>{items.map((item,i)=><div className={s.entry} key={i}><span>{item.title}<small>{new Date("updatedAt" in item?item.updatedAt:item.addedAt).toLocaleDateString()}</small></span>
              <button type="button" aria-label={"Remove "+item.title} disabled={!user||busy} onClick={()=>{setRemoveIndex(i);setConfirm(id);}}>Remove</button></div>)}</details>
              <button type="button" className={s.danger} disabled={!user||busy} onClick={()=>setConfirm(id)}>Clear {title}</button></>:<p>No titles yet.</p>}</div>;
          })}
          {page===3&&<>
            <div className={s.card}>{toggle("Reduce motion","Limit animations across MidSnack.","reduceMotion")}</div>
            {user&&<div className={s.card}><strong>Settings display</strong>{toggle("Larger text","Increase text size in this drawer.","large")}{toggle("High contrast","Brighten labels and borders.","contrast")}</div>}
          </>}
          {page===4&&user&&<>
            <div className={s.card}><strong>Signed in on this device</strong><p>{user.email}</p><button type="button" className={s.danger} onClick={()=>setConfirm("logout")}>Sign out</button></div>
            <div className={s.card}><strong>Download your data</strong><p>Get your saved profile, library and preferences in a JSON file.</p><button type="button" className={s.secondary} onClick={download}>Download copy</button></div>
          </>}
          {!user&&!error&&<p>Sign in to manage your account.</p>}
        </>}
      </section></form>
      {(dirty||message||error)&&<footer>
        {error?<p role="alert">{error}</p>:message&&!dirty?<p role="status">{message}</p>:null}
        {dirty&&<><button className={s.secondary} onClick={()=>{setProfile(saved);setMessage("");setError("");}}>Cancel</button>
        <button className={s.primary} disabled={busy} type="submit" form="viewer-profile">Save changes</button></>}
      </footer>}
    </div>
    {confirm&&<div className={s.confirm}><div role="alertdialog" aria-label={action}>
      <h3>{action}?</h3><p>{confirm==="logout"?"This ends your session on this device. Unsaved edits will be lost.":confirm==="discard"?"Your unsaved profile and display edits will be lost.":removeIndex!==null?"Remove this title from your collection?":"This removes all titles in this collection from your account and browser. You can’t undo this."}</p>
      <button autoFocus disabled={busy} className={s.secondary} onClick={()=>{setConfirm(null);setRemoveIndex(null);}}>Cancel</button>
      <button disabled={busy} className={s.danger} onClick={proceed}>{busy?"Working…":action}</button>
    </div></div>}
  </dialog></>;
}
