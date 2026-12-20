// Plain words for a new password that Auth would not save.
//
// Auth answers in English only ("New password should be different from the
// old password."), and a refusal on Reset password used to carry the person
// into the app signed in with the old password and nothing said (hand test
// R4, 2026-12-20). A screen shows this line under the New password field and
// lets the person try again.
//
// What Auth sends (supabase-js AuthError):
//   code 'same_password'  the new password is the one already in use
//   code 'weak_password'  with `reasons`: 'length' | 'characters' | 'pwned';
//                         the minimum length is only in the message
//   status 429            too many tries
// Anything else, a lost connection included, gets the general line. The
// authenticator-code refusal is not handled here: see lib/mfa.ts.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import i18n from '@/lib/i18n';

type AuthRefusal = { code?: unknown; message?: unknown; reasons?: unknown; status?: unknown };

export function passwordRefusalMessage(error: unknown): string {
  const e = (error ?? {}) as AuthRefusal;
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';

  if (code === 'same_password') return i18n.t('auth:passwordRefused.same');

  if (code === 'weak_password') {
    const reasons = Array.isArray(e.reasons) ? e.reasons : [];
    if (reasons.includes('pwned')) return i18n.t('auth:passwordRefused.guessable');
    const min = /at least (\d+) characters/i.exec(message)?.[1];
    if (min) return i18n.t('auth:passwordRefused.tooShort', { min });
    if (reasons.includes('characters')) return i18n.t('auth:passwordRefused.needsMix');
    return i18n.t('auth:passwordRefused.weak');
  }

  if (code === 'over_request_rate_limit' || e.status === 429) {
    return i18n.t('auth:passwordRefused.tooMany');
  }

  return i18n.t('auth:passwordRefused.failed');
}

/** True when the refusal means the session itself is gone, not the password. */
export function isSessionGoneError(error: unknown): boolean {
  const e = (error ?? {}) as { code?: unknown; name?: unknown };
  return e.name === 'AuthSessionMissingError' || e.code === 'session_not_found';
}
