// Two-step sign-in (an authenticator app) on a phone session.
//
// The phone apps do not set two-step sign-in up; an account gets it in the
// staff console. But Auth then refuses to change that account's password or
// email from a session that has not passed the second step, with the message
// "AAL2 session is required to update email or password when MFA is enabled."
// (hand test R4, 2026-12-20: Update password showed that sentence, and the
// password did not change). A password-reset code signs in at the first step
// only, so the reset screen hits the same rule.
//
// The answer is to ask for the 6-digit code, which raises this session to the
// second step, and then make the change. components/MfaCodeDialog.tsx is the
// prompt; these are the calls behind it.
//
// Copied, not packaged: keep identical in app/ and customer-app/.
import { supabase } from './supabase';

type AuthLikeError = { code?: string; message?: string } | null | undefined;

/** Auth wants the authenticator code before it will change a password or email. */
export function isMfaRequiredError(error: unknown): boolean {
  const e = error as AuthLikeError;
  return e?.code === 'insufficient_aal' || /\baal2\b/i.test(e?.message ?? '');
}

/** The code typed was wrong or too old (as opposed to offline or a server fault). */
export function isWrongMfaCodeError(error: unknown): boolean {
  const code = (error as AuthLikeError)?.code;
  return code === 'mfa_verification_failed' || code === 'mfa_challenge_expired';
}

/** The account's verified authenticator-app factor, or null when it has none. */
export async function findTotpFactorId(): Promise<string | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return data.totp[0]?.id ?? null;
}

/** Check a 6-digit code. On success this session has passed the second step. */
export async function verifyTotpCode(factorId: string, code: string): Promise<void> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw error;
}
