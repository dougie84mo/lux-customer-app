// Why the person is looking at the sign-in screen.
//
// A session can end without the person asking: the account signed out
// everywhere, the password changed, the account was removed, or the stored
// session went bad. The sign-in screen then says so once, instead of the app
// showing a raw server error ("unauthenticated") and carrying on as if signed
// in (seen 2026-12-12).
//
// No imports on purpose: lib/supabase.ts, lib/auth.tsx and the sign-in screen
// all read this file.

let expected = 0;
let pending = false;

/** Run a sign-out the person asked for, so it is not reported as a surprise. */
export async function expectedSignOut<T>(run: () => Promise<T>): Promise<T> {
  expected += 1;
  try {
    return await run();
  } finally {
    expected -= 1;
  }
}

/** Call for every SIGNED_OUT event from supabase-js. */
export function noteSignedOut(): void {
  if (expected === 0) pending = true;
}

/** Call when someone signs in: an old notice no longer applies. */
export function clearSessionEnded(): void {
  pending = false;
}

/** True once after a session ended on its own. Reading it clears it. */
export function takeSessionEnded(): boolean {
  const was = pending;
  pending = false;
  return was;
}
