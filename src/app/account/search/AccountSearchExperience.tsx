"use client";

import { useSearchParams } from "next/navigation";
import AccountExperience from "../AccountExperience";

export default function AccountSearchExperience() {
  const search = useSearchParams();
  return <AccountExperience initialSearch={search.get("q")?.trim() ?? ""} />;
}
