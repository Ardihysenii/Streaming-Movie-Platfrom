import { Suspense } from "react";
import AccountSearchExperience from "./AccountSearchExperience";
import styles from "../AccountRoute.module.css";

export default function AccountSearchPage() {
  return (
    <Suspense
      fallback={
        <main className={styles.accountLoading} aria-live="polite">
          <img className={styles.loadingLogo} src="/account/midsnack-logo.png" alt="MidSnack" />
        </main>
      }
    >
      <AccountSearchExperience />
    </Suspense>
  );
}
