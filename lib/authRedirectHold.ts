// Lets the password-reset screen finish before the app moves on.
//
// The (auth) layout sends anyone with a session into the app. A reset code
// signs the person in the moment it is checked, which is before the new
// password is saved, and an account with two-step sign-in then still owes its
// authenticator code (lib/mfa.ts). Without a hold the reset screen is gone
// before it can ask for it.
//
// The screen that sets the hold must clear it on every way out, unmounting
// included: while it is set, a signed-in person stays on the sign-in screens.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { useSyncExternalStore } from 'react';

let held = false;
const listeners = new Set<() => void>();

export function holdAuthRedirect(on: boolean): void {
  if (held === on) return;
  held = on;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isHeld = () => held;

export function useAuthRedirectHeld(): boolean {
  return useSyncExternalStore(subscribe, isHeld, isHeld);
}
