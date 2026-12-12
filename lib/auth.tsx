import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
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

  return <AuthContext.Provider value={{ session, loading }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
