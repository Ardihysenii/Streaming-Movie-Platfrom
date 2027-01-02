"use client";

import Link from "next/link";
import Form from "next/form";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import s from "./actors.module.css";

type Person = { id: number; name: string; profile_path?: string; known_for_department?: string; adult?: boolean };
type Credit = {
  id: number; media_type: "tv" | "movie"; title?: string; name?: string;
  poster_path?: string; release_date?: string; first_air_date?: string;
  character?: string; job?: string; department?: string; adult?: boolean;
};
type Profile = Person & {
  birthday?: string; deathday?: string; place_of_birth?: string; biography?: string;
  combined_credits?: { cast: Credit[]; crew: Credit[] };
};
type Directory = { results: Person[]; total_pages: number };

function filmography(credits: NonNullable<Profile["combined_credits"]>) {
  const titles = new Map<string, { item: Credit; date: string; roles: Set<string> }>();
  function add(item: Credit, role: string) {
    if (item.adult || !item.id || !["movie","tv"].includes(item.media_type)) return;
    const key = item.media_type + item.id;
    const entry = titles.get(key) ?? {
      item, date: item.release_date || item.first_air_date || "", roles: new Set<string>(),
    };
    entry.roles.add(role);
    titles.set(key, entry);
  }
  for (const item of credits.cast) add(item, item.character ? "As " + item.character : "Cast");
  for (const item of credits.crew) add(item, item.job || item.department || "Crew");
  return [...titles.values()].sort((a,b) => b.date.localeCompare(a.date));
}

function Artwork({ path, name }: { path?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={s.art}>
    {path && !failed ? <img src={"https://image.tmdb.org/t/p/w500"+path} alt="" loading="lazy" onError={()=>setFailed(true)}/>
      : name.split(" ").slice(0,2).map(word=>word[0]).join("")}
  </span>;
}

function Biography({ person }: { person: Profile }) {
  const [filter, setFilter] = useState("All");
  const works = person.combined_credits && filmography(person.combined_credits);
  const visible = works?.filter(({item}) => filter === "All" || item.media_type === (filter === "Movies" ? "movie" : "tv"));
  return <>
    <section className={s.hero}>
      <Artwork path={person.profile_path} name={person.name}/>
      <div>
        <small>{person.known_for_department}</small>
        <h1>{person.name}</h1>
        <p>{[person.birthday && "Born "+person.birthday, person.place_of_birth, person.deathday && "Died "+person.deathday].filter(Boolean).join(" · ")}</p>
        <h2>Biography</h2>
        <div className={s.bio}>{person.biography || "No biography is available yet."}</div>
      </div>
    </section>
    <div className={s.row}>
      <h2>Filmography {works && <small>{works.length} titles</small>}</h2>
      <div>{["All","Movies","Series"].map(label=><button key={label} aria-pressed={filter===label} onClick={()=>setFilter(label)}>{label}</button>)}</div>
    </div>
    {!works ? <p>Credits are currently unavailable.</p> : !visible?.length ? <p>No matching credits.</p> :
      <div className={s.grid}>{visible.map(({item,date,roles})=>{
        const title = item.title || item.name || "Untitled";
        return <Link key={item.media_type+item.id} prefetch={false} href={`/account/watch/?id=${item.id}${item.media_type==="tv"?"&type=tv&season=1&episode=1":""}`}>
          <Artwork path={item.poster_path} name={title}/>
          <strong>{title}</strong>
          <small>{[date.slice(0,4),item.media_type==="tv"?"Series":"Movie"].filter(Boolean).join(" · ")}</small>
          <span>{[...roles].join(" · ")}</span>
        </Link>;
      })}</div>}
  </>;
}

function Results({ url, query, page }: { url:string; query:string; page:number }) {
  const [data,setData] = useState<Profile | Directory>();
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    fetch(url,{signal:controller.signal}).then(response=>{
      if (!response.ok) throw new Error();
      return response.json();
    }).then(result=>{ if (!controller.signal.aborted) setData(result); })
      .catch(()=>{ if (!controller.signal.aborted) setError(true); });
    return ()=>controller.abort();
  },[url]);
  if (error) return <p role="alert">Couldn’t load this page. <button onClick={()=>location.reload()}>Retry</button></p>;
  if (!data) return <p role="status">Loading…</p>;
  if (!("results" in data)) return <Biography person={data}/>;
  const people = data.results.filter(person=>!person.adult);
  const href = (n:number)=>"/account/actors/?q="+encodeURIComponent(query)+"&page="+n;
  return <>
    <h2>{query ? "Results for “"+query+"”" : "Popular right now"}</h2>
    {!people.length && <p>No people found.</p>}
    <div className={s.grid}>{people.map(person=><Link key={person.id} href={"/account/actors/?id="+person.id}>
      <Artwork path={person.profile_path} name={person.name}/>
      <strong>{person.name}</strong><small>{person.known_for_department}</small>
    </Link>)}</div>
    <div className={s.row}>
      {page>1 && <Link href={href(page-1)}>← Previous</Link>}
      {page<Math.min(500,data.total_pages) && <Link href={href(page+1)}>Next →</Link>}
    </div>
  </>;
}

function Actors() {
  const params = useSearchParams();
  const id = params.get("id");
  const query = params.get("q")?.trim() || "";
  const page = Math.min(500,Math.max(1,parseInt(params.get("page") || "1",10)||1));
  const path = id && /^[1-9]\d*$/.test(id) ? "person/"+id+"/?append_to_response=combined_credits"
    : (query ? "search/person/?query="+encodeURIComponent(query) : "person/popular/?include_adult=false")+"&page="+page;
  return <main className={s.page}>
    <Link href={id?"/account/actors/":"/account/"}>‹ {id?"All actors":"Home"}</Link>
    {!id && <div className={s.row}><h1>Actors</h1>
      <Form action="/account/actors/" key={query}>
        <input name="q" type="search" placeholder="Search actors and filmmakers" aria-label="Search actors and filmmakers" defaultValue={query} maxLength={120}/>
        <button>Search</button>
      </Form>
    </div>}
    <Results key={path} url={"/api/catalog/tmdb/"+path+"&language=en-US"} query={query} page={page}/>
  </main>;
}

export default function ActorsPage() {
  return <Suspense fallback={<p>Loading actors…</p>}><Actors/></Suspense>;
}
