import { useEffect } from 'react';

/** The computer version signs out by itself after this long without any use. */
export const IDLE_LIMIT_MS = 30 * 60_000;
const KEY = 'fixate-admin-last-used';
const WRITE_EVERY_MS = 10_000;
const CHECK_EVERY_MS = 15_000;

export const isIdle = (lastUsed: string | null, now: number): boolean => {
  const at = Number(lastUsed);
  return !Number.isFinite(at) || at <= 0 || now - at > IDLE_LIMIT_MS;
};

/** Called at sign-in, so a time left from an older session does not end the new one. */
export const markUsed = () => window.localStorage.setItem(KEY, String(Date.now()));

/**
 * Ends an unused session. The time is kept in the browser, so it also counts
 * while the page is closed or the computer sleeps, and all tabs share it.
 */
export const useIdleSignOut = (isSignedIn: boolean, onIdle: () => void) => {
  useEffect(() => {
    if (!isSignedIn) return undefined;
    let hasEnded = false;
    let written = 0;

    const end = () => {
      if (hasEnded || !isIdle(window.localStorage.getItem(KEY), Date.now())) return hasEnded;
      hasEnded = true;
      onIdle();
      return true;
    };
    // Checked before it is recorded: the first move after a long break must not revive the session.
    const use = () => {
      if (end() || Date.now() - written < WRITE_EVERY_MS) return;
      written = Date.now();
      markUsed();
    };

    if (end()) return undefined;
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, use, { passive: true }));
    document.addEventListener('visibilitychange', end);
    const timer = setInterval(end, CHECK_EVERY_MS);
    return () => {
      events.forEach((e) => window.removeEventListener(e, use));
      document.removeEventListener('visibilitychange', end);
      clearInterval(timer);
    };
  }, [isSignedIn, onIdle]);
};
