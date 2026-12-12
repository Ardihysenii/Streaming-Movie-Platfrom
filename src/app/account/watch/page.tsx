import { Suspense } from "react";
import AccountWatchExperience from "./AccountWatchExperience";

export default function AccountWatchPage() {
  return (
    <Suspense fallback={<main className="watch-page watch-page-cinema watch-page-immersive"><p role="status">Loading player…</p></main>}>
      <AccountWatchExperience />
    </Suspense>
  );
}
