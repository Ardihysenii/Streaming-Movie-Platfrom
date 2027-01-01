"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AgentIcon, ArrowRightIcon, CloseIcon } from "./Icons";
import { NovaAgentPanel } from "./NovaAgentPanel";
import { useNovaSettings } from "./Providers";

export function SettingsPanel() {
  const { settingsOpen, setSettingsOpen } = useNovaSettings();
  const pathname = usePathname();
  const visible = settingsOpen && !pathname.startsWith("/account");
  const [agentOpen, setAgentOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const height = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      document.documentElement.style.setProperty("--settings-vv-height", `${height}px`);
      document.documentElement.style.setProperty("--settings-vv-offset", `${offset}px`);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setSettingsOpen(false); };
    updateViewport();
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [visible]);

  return (
    <>
      <div className={`settings-layer${visible ? " is-open" : ""}`} aria-hidden={!visible} inert={!visible}>
        <button className="settings-backdrop" aria-label="Close settings" onClick={() => setSettingsOpen(false)} tabIndex={visible ? 0 : -1} />
        <aside className="settings-panel settings-panel-minimal" aria-label="MidSnack settings">
          <header>
            <div><p className="eyebrow">Your cinema tools</p><h2>Settings</h2></div>
            <button className="icon-button" type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><CloseIcon /></button>
          </header>
          <nav className="settings-tools" aria-label="Cinema tools">
            <button className="settings-tool-card" type="button" onClick={() => { setSettingsOpen(false); setAgentOpen(true); }} aria-label="Open MidSnack AI" aria-haspopup="dialog" aria-expanded={agentOpen}>
              <span className="settings-tool-icon" aria-hidden="true"><AgentIcon /></span>
              <span className="settings-tool-copy"><strong>AI Agent</strong><small>Find your next great watch.</small></span>
              <span className="settings-tool-arrow" aria-hidden="true"><ArrowRightIcon /></span>
            </button>
            <Link className="settings-tool-card" href="/actors/" onClick={() => setSettingsOpen(false)}>
              <span className="settings-tool-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></svg></span>
              <span className="settings-tool-copy"><strong>Actors</strong><small>Explore the faces behind the films.</small></span>
              <span className="settings-tool-arrow" aria-hidden="true"><ArrowRightIcon /></span>
            </Link>
            <Link className="settings-tool-card" href="/sign-in/" onClick={() => setSettingsOpen(false)}>
              <span className="settings-tool-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 4h5v16h-5M3 12h12m-5-5 5 5-5 5" />
                </svg>
              </span>
              <span className="settings-tool-copy"><strong>Sign In</strong><small>Sync your progress or create an account.</small></span>
              <span className="settings-tool-arrow" aria-hidden="true"><ArrowRightIcon /></span>
            </Link>
          </nav>
        </aside>
      </div>
      <NovaAgentPanel open={agentOpen} onClose={() => setAgentOpen(false)} />
    </>
  );
}
