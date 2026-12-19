import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { AppState } from 'react-native';
import { Session } from '@supabase/supabase-js';
import { checkSessionEnded, supabase } from './supabase';
import { queryClient } from './queryClient';
import { clearSessionEnded, noteSignedOut } from './sessionEnded';

type AuthState = {
  session: Session | null;
  loading: boolean;
};

const AuthContext = createContext<AuthState>({ session: null, loading: true });

// Cached server data belongs to ONE account. Many query keys carry no user id
// (['my-booking-requests'], ['notifications'] and so on), so without this the
// next person to sign in on the phone was shown the last person's bookings and
// account until each list happened to refetch. Seen 2026-11-28 with two Google
// accounts on one Android phone. A token refresh keeps the same user id and
// leaves the cache alone.
let cacheOwner: string | null | undefined; // undefined = not known yet
function dropCacheIfAccountChanged(userId: string | null): void {
  if (cacheOwner !== undefined && cacheOwner !== userId) queryClient.clear();
  cacheOwner = userId;
}

// A session ended on the server (signed out everywhere, password changed,
// account removed) keeps working on this phone until its access token expires,
// up to an hour, because PostgREST only reads the token. On 2026-12-19 a phone
// whose session had been deleted went on loading screens for 8 minutes. So
// while someone is signed in and the app is open, ask Auth whether the session
// is still there: when the app opens or comes back to the foreground, and once
// a minute after that. checkSessionEnded (lib/supabase.ts) clears a session
// that is gone, which arrives below as SIGNED_OUT and shows the sign-in
// notice. Offline or slow, it changes nothing.
const SESSION_WATCH_MS = 60_000;
// iOS reports "inactive" then "active" around a system sheet or the control
// centre; that is not worth a request each time.
const SESSION_WATCH_MIN_GAP_MS = 10_000;

function useSessionWatch(userId: string | null): void {
  useEffect(() => {
    if (!userId) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let lastCheck = 0;
    const check = () => {
      lastCheck = Date.now();
      checkSessionEnded().catch(() => {});
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const start = () => {
      stop();
      if (Date.now() - lastCheck >= SESSION_WATCH_MIN_GAP_MS) check();
      timer = setInterval(check, SESSION_WATCH_MS);
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') start();
      else stop();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [userId]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      dropCacheIfAccountChanged(data.session?.user.id ?? null);
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // Before the state change, so the sign-in screen finds the notice.
      if (event === 'SIGNED_OUT') noteSignedOut();
      else if (event === 'SIGNED_IN') clearSessionEnded();
      dropCacheIfAccountChanged(s?.user.id ?? null);
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useSessionWatch(session?.user.id ?? null);

  return <AuthContext.Provider value={{ session, loading }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
