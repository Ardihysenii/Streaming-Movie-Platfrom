"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useNovaSettings } from "@/components/Providers";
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
const profileKey = (user:User) => "midsnack:account-profile:v2:" + user.id;

function Icon({path}:{path:string}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path}/></svg>;
}

export function AccountSettingsPanel({viewer,library,onLibraryChange}:Props) {
  const [entry,setEntry]=useState<number|null>(null);
  const onClose=()=>setEntry(null);
  const [expanded,setExpanded]=useState(false);
  const menu=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const delay=useRef<number|undefined>(undefined);
  const [identity,setIdentity]=useState(blank);
  useEffect(()=>{
    if(!viewer)return;
    const refresh=()=>{
      try { setIdentity({...blank,...JSON.parse(localStorage.getItem(profileKey(viewer))||"{}")}); }
      catch { setIdentity(blank); }
    };
    refresh();
    window.addEventListener("storage",refresh);
    return ()=>window.removeEventListener("storage",refresh);
  },[viewer]);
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
  const viewerName=identity.displayName||identity.firstName||viewer?.email.split("@")[0]||"Viewer";
  const avatar=<span className={s.thumb}>{identity.avatar?<Image width={36} height={36} unoptimized src={identity.avatar} alt=""/>:viewerName[0].toUpperCase()}</span>;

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
        const res=await fetch("/api/account",{cache:"no-store",signal:abort.signal});
        if(!res.ok) throw new Error(res.status===401?"Sign in again to manage this account.":"Could not load your account. Reopen settings to retry.");
        const {user}=await res.json() as {user:User};
        if(abort.signal.aborted)return;
        setUser(user);
        const key=profileKey(user);
        const legacy="midsnack:account-profile:v1";
        const data=localStorage.getItem(key);
        const old=data===null?localStorage.getItem(legacy):null;
        const value={...blank,...JSON.parse(data??old??"{}")};
        if(old){localStorage.setItem(key,JSON.stringify(value));localStorage.removeItem(legacy);}
        setSaved(value);setIdentity(value);setProfile(value);if(initial===7)setConfirm("logout");
      } catch(reason){if(!abort.signal.aborted)setError(reason instanceof Error?reason.message:"Could not load profile.");}
      finally{if(!abort.signal.aborted)setLoading(false);}
    }
    void load();
    return ()=>{
      abort.abort(); el.close(); document.body.style.overflow=previous;
      viewport?.removeEventListener("resize",resize);
      viewport?.removeEventListener("scroll",resize);
    };
  },[entry]);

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
  function save(event:FormEvent){
    event.preventDefault();
    if(!user)return;
    const next={...profile,displayName:profile.displayName.trim(),firstName:profile.firstName.trim(),lastName:profile.lastName.trim()};
    if(next.birthDate && next.birthDate>new Date().toLocaleDateString("sv-SE")){
      navigate(0);setError("Date of birth cannot be in the future.");return;
    }
    try{
      localStorage.setItem(profileKey(user),JSON.stringify(next));
      setProfile(next);setSaved(next);setIdentity(next);setError("");setMessage("Saved on this device.");
    }catch{setError("Could not save. Check browser storage or choose a smaller image.");}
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
      const res=await fetch("/api/account",{method:logout?"POST":"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(logout?{action:"logout"}:{library:next})});
      if(!res.ok)throw new Error("Account update failed. Please try again.");
      if(logout){window.location.reload();return;}
      onLibraryChange(next);
      try{writeAccountLibrary(next);setMessage("Library updated.");}
      catch{setError("Account updated, but browser storage could not be updated.");}
    }catch(reason){setError(reason instanceof Error?reason.message:"Request failed.");}
    finally{setBusy(false);setConfirm(null);setRemoveIndex(null);}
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
        <button onClick={()=>launch(0)}>{avatar}<strong>{viewerName}</strong></button>
        {([0,5,2,1,6] as const).map(index=><button key={index} onClick={()=>launch(index)}>
          <Icon path={pages[index][1]}/>{index===0?"Manage profile":index===5?"Account":pages[index][0]}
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
          {page===5&&<>
            <div className={s.banner}>{avatar}<div><strong>{viewerName}</strong><small>{user?.email}</small></div></div>
            <h4>Quick links</h4>
            <div className={s.links}>{[0,4,1,2,3,6].map(index=>
              <button type="button" key={index} onClick={()=>navigate(index)}>
                <Icon path={pages[index][1]}/><span>{["Edit profile","Playback settings","My library","Accessibility","Security & data","","Help Center"][index]}
                <small>{[ "Name, photo and personal details", "Autoplay and previews", library.continueWatching.length+" in progress · "+library.wishlist.length+" saved", "Motion, contrast and text size", "Sign-in details and data export", "", "Common questions"][index]}</small></span>
                <Icon path="M9 5l7 7-7 7"/>
              </button>)}</div>
            {user&&<button type="button" className={s.danger} onClick={()=>setConfirm("logout")}>Sign out of MidSnack</button>}
          </>}
          {page===6&&<div className={s.card}>
            <details><summary>How do I save a title?</summary><p>Select My List on a title. Find your saved titles in My Space.</p></details>
            <details><summary>Where is my profile saved?</summary><p>Your name, avatar and display preferences stay in this browser. Download a copy before clearing browser data.</p></details>
            <details><summary>How do I stop previews?</summary><p>Open Playback and turn off Autoplay previews. Your next desktop homepage visit will use still artwork.</p></details>
            <details><summary>How do I clear viewing activity?</summary><p>Open My library to remove a single title or clear Continue Watching.</p></details>
          </div>}
          {page===0&&user&&<div onChange={()=>{setMessage("");setError("");}}>
            <div className={s.identity}>
              <div className={s.avatar}>{profile.avatar?<Image width={68} height={68} unoptimized src={profile.avatar} alt="Profile"/>:name[0].toUpperCase()}</div>
              <div><strong>{name}</strong><small>{user.email}</small>
                <input hidden ref={upload} type="file" accept="image/*" onChange={e=>{void photo(e.target.files?.[0]);e.target.value="";}}/>
                <button type="button" onClick={()=>upload.current?.click()} disabled={busy}>Change photo</button>
                {profile.avatar&&<button type="button" onClick={()=>setProfile({...profile,avatar:""})}>Remove</button>}
              </div>
            </div>
            <div className={s.fields}>
              {([["displayName","Display name","nickname"],["firstName","First name","given-name"],["lastName","Surname","family-name"],["country","Country or region","country-name"],["birthDate","Date of birth","bday"]] as const).map(([key,label,auto])=>
                <label key={key}>{label}<input type={key==="birthDate"?"date":"text"} max={key==="birthDate"?new Date().toLocaleDateString("sv-SE"):undefined} placeholder={key==="displayName"?name:"Optional"} autoComplete={auto} maxLength={60} value={profile[key]} onChange={e=>setProfile({...profile,[key]:e.target.value})}/></label>)}
            </div>
            <p>Your profile and photo stay in this browser. Choose an image up to 2 MB.</p>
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
