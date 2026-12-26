import { Redirect } from 'expo-router';

/** An old or broken link just opens the app. */
export default function NotFound() {
  return <Redirect href="/" />;
}
