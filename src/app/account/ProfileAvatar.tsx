import Image from "next/image";
import { useEffect, useState } from "react";
import s from "./AccountSettingsPanel.module.css";

const tiles = [
  "linear-gradient(160deg, #1699ed, #0668c2)",
  "linear-gradient(160deg, #ffcf38, #f29909)",
  "linear-gradient(160deg, #6dc74a, #288936)",
  "linear-gradient(160deg, #fa4741, #bf151e)",
  "linear-gradient(160deg, #11676d, #07353e)",
];

export function profileKey(owner: string | undefined, id: string) {
  return "midsnack:account-profile:v2:" + owner + (id === "main" ? "" : ":" + id);
}

export function ProfileAvatar({ index, photo, large = false }: { index: number; photo?: string; large?: boolean }) {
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

export function useProfilePhotos(owner: string | undefined, profiles: {id: string}[]) {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!owner) return;
    function refresh() {
      const next: Record<string, string> = {};
      for (const { id } of profiles) {
        try {
          const saved = JSON.parse(localStorage.getItem(profileKey(owner, id)) || "{}");
          if (typeof saved?.avatar === "string") next[id] = saved.avatar;
        } catch { /* Use the default tile for unreadable local data. */ }
      }
      setPhotos(next);
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [owner, profiles]);
  return [photos, setPhotos] as const;
}
