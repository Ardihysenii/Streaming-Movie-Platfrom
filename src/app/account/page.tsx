"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useState } from "react";
import { RibbonIntro } from "./RibbonIntro";
import AccountExperience from "./AccountExperience";
import styles from "./AccountRoute.module.css";

export default function AccountPage() {
  const [introHost, setIntroHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setIntroHost(document.body); }, []);
  const [introDone, setIntroDone] = useState(false);
  const [fading, setFading] = useState(false);
  const finishIntro = useCallback(() => setIntroDone(true), []);

  useEffect(() => {
    if (!introDone) return;
    const timer = window.setTimeout(() => setFading(true), 320);
    return () => window.clearTimeout(timer);
  }, [introDone]);

  return <>
    {!introHost && <div className={styles.intro} />}
    {!fading && introHost && createPortal(
      <div className={styles.intro} data-leaving={introDone}
        role="status" aria-label="Opening MidSnack">
        {!introDone && <RibbonIntro onFinish={finishIntro} />}
      </div>, introHost
    )}
    <AccountExperience showResume={fading} />
  </>;
}
