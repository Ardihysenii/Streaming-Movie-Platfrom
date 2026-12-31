import { ProfileProvider } from "./ProfileProvider";
import type { ReactNode } from "react";
import styles from "./AccountRoute.module.css";

export default function AccountLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className={styles.accountRoute} data-account-route-shell="true">
      <ProfileProvider>{children}</ProfileProvider>
    </div>
  );
}
