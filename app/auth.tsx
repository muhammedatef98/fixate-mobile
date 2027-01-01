import { Redirect } from 'expo-router';

/** Legacy route, kept only so an old link still lands on the current sign-in. */
export default function AuthRedirect() {
  return <Redirect href="/login-otp" />;
}
