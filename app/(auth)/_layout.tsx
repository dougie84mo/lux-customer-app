import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useAuthRedirectHeld } from '@/lib/authRedirectHold';

export default function AuthLayout() {
  const { session, loading } = useAuth();
  // The password-reset screen is signed in before it is finished.
  const held = useAuthRedirectHeld();

  if (loading) return null;
  if (session && !held) return <Redirect href="/(app)" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
