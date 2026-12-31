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
  ["Account & data", "M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 12l3 3 5-6"],
] as const;
const blank = { firstName:"", lastName:"", displayName:"", country:"", birthDate:"", avatar:"", large:false, contrast:false };
type Library = Pick<AccountLibrary,"continueWatching"|"wishlist">;
type User = {id:string; email:string};
type Props = {open:boolean; onClose:()=>void; library:Library; onLibraryChange:(next:Library)=>void};
const profileKey = (user:User) => "midsnack:account-profile:v2:" + user.id;

function Icon({path}:{path:string}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path}/></svg>;
}

export function AccountSettingsPanel({open,onClose,library,onLibraryChange}:Props) {
  const {settings,updateSettings} = useNovaSettings();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [page,setPage] = useState(0);
  const [detail,setDetail] = useState(false);
  const [user,setUser] = useState<User>();
  const [saved,setSaved] = useState(blank);
  const [profile,setProfile] = useState(blank);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [confirm,setConfirm] = useState<"continueWatching"|"wishlist"|"logout"|"discard"|null>(null);
  const dirty = JSON.stringify(profile)!==JSON.stringify(saved);
  useEffect(()=>{
    if(!open) return;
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
      setLoading(true); setPage(0); setDetail(false); setConfirm(null);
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
        setSaved(value);setProfile(value);
      } catch(reason){if(!abort.signal.aborted)setError(reason instanceof Error?reason.message:"Could not load profile.");}
      finally{if(!abort.signal.aborted)setLoading(false);}
    }
    void load();
    return ()=>{
      abort.abort(); el.close(); document.body.style.overflow=previous;
      viewport?.removeEventListener("resize",resize);
      viewport?.removeEventListener("scroll",resize);
    };
  },[open]);

  function navigate(index:number,show=true){
    setPage(index);setDetail(show);setMessage("");setError("");setConfirm(null);
    if(content.current)content.current.scrollTop=0;
  }
  function close(){
    if(busy)return;
    if(confirm){setConfirm(null);return;}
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
      setProfile(next);setSaved(next);setError("");setMessage("Saved on this device.");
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
      const next={...library,[confirm]:[],settings};
      const res=await fetch("/api/account",{method:logout?"POST":"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(logout?{action:"logout"}:{library:next})});
      if(!res.ok)throw new Error("Account update failed. Please try again.");
      if(logout){window.location.reload();return;}
      onLibraryChange(next);
      try{writeAccountLibrary(next);setMessage("Library updated.");}
      catch{setError("Account updated, but browser storage could not be updated.");}
    }catch(reason){setError(reason instanceof Error?reason.message:"Request failed.");}
    finally{setBusy(false);setConfirm(null);}
  }
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify({profile:saved,library,settings},null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download="midsnack-library.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const name=profile.displayName.trim()||[profile.firstName,profile.lastName].join(" ").trim()||user?.email.split("@")[0]||"Viewer";
  function toggle(label:string,hint:string,key:"autoplayPlayer"|"reduceMotion"|"large"|"contrast"){
    const local=key==="large"||key==="contrast";
    const checked=local?profile[key]:settings[key];
    return <button type="button" role="switch" aria-checked={checked} className={s.row} onClick={()=>{
      if(local)setProfile({...profile,[key]:!checked});
      else updateSettings({[key]:!checked});
      setMessage("");
    }}><span>{label}<small>{hint}</small></span><i/></button>;
  }
  const lists={continueWatching:"Continue Watching",wishlist:"My List"};
  const action=confirm==="logout"?"Sign out":confirm==="discard"?"Discard changes":confirm?"Clear "+lists[confirm]:"";
  return <dialog ref={dialog} className={s.drawer} aria-label="Settings" data-large={profile.large} data-contrast={profile.contrast}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===dialog.current)close();}}>
    <div className={s.shell} data-detail={detail} inert={!!confirm}>
      <header><button className={s.back} onClick={()=>navigate(page,false)} aria-label="All settings"><Icon path="M15 5l-7 7 7 7"/></button>
        <h2>Settings</h2><button className={s.close} onClick={close} aria-label="Close settings"><Icon path="M6 6l12 12M18 6L6 18"/></button>
      </header>
      <nav aria-label="Settings categories">
        {pages.map(([title,path],index)=><button key={title} aria-current={index===page?"page":undefined} onClick={()=>navigate(index)}><Icon path={path}/>{title}<span>›</span></button>)}
      </nav>
      <form id="viewer-profile" onSubmit={save} style={{display:"contents"}}><section ref={content} key={page} className={s.content}>
        <h3>{pages[page][0]}</h3>
        {loading?<p role="status">Loading account…</p>:<>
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
          {page===1&&<div className={s.card}>{toggle("Autoplay video","Start playback when you open a title on supported players.","autoplayPlayer")}</div>}
          {page===2&&Object.entries(lists).map(([key,title])=>{
            const id=key as keyof typeof lists;
            const items=library[id];
            return <div className={s.card} key={key}><strong>{title} · {items.length}</strong>
              {items.length?<><details><summary>View titles</summary>{items.map((item,i)=><p key={i}>{item.title}</p>)}</details>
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
      <h3>{action}?</h3><p>{confirm==="logout"?"This ends your session on this device. Unsaved edits will be lost.":confirm==="discard"?"Your unsaved profile and display edits will be lost.":"This removes all titles in this collection from your account and browser. You can’t undo this."}</p>
      <button autoFocus disabled={busy} className={s.secondary} onClick={()=>setConfirm(null)}>Cancel</button>
      <button disabled={busy} className={s.danger} onClick={proceed}>{busy?"Working…":action}</button>
    </div></div>}
  </dialog>;
}
