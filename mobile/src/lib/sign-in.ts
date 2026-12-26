import {
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPhoneNumber,
  signOut as firebaseSignOut,
} from '@react-native-firebase/auth';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

import { stopNotifications } from './notifications';

GoogleSignin.configure({ webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID });

/** Does nothing if the person closes the Google account picker. */
export async function signInWithGoogle(): Promise<void> {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (response.type !== 'success') return;
  if (!response.data.idToken) throw new Error('Google returned no ID token');
  await signInWithCredential(getAuth(), GoogleAuthProvider.credential(response.data.idToken));
}

export function sendPhoneCode(phoneNumber: string) {
  return signInWithPhoneNumber(getAuth(), phoneNumber);
}

/** Returns false if Firebase refuses, which it does when the last sign-in was a while ago. */
export async function deleteSignIn(): Promise<boolean> {
  const user = getAuth().currentUser;
  if (!user) return true;
  return deleteUser(user).then(
    () => true,
    () => false,
  );
}

export async function signOut(): Promise<void> {
  await stopNotifications();
  // Also forget the Google account, so the next sign-in shows the account picker again.
  await GoogleSignin.signOut().catch(() => undefined);
  if (getAuth().currentUser) await firebaseSignOut(getAuth());
}

/** Turns "+91 98765-43210" into "+919876543210", or returns null if it can't be a full number. */
export function normalizePhone(input: string): string | null {
  const phone = input.replace(/[\s().-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

const MESSAGES: Record<string, string> = {
  'auth/invalid-phone-number': 'That phone number is not valid.',
  'auth/invalid-verification-code': 'That code is not correct. Check it and try again.',
  'auth/session-expired': 'That code has expired. Request a new one.',
  'auth/code-expired': 'That code has expired. Request a new one.',
  'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.',
  'auth/quota-exceeded': 'We cannot send more codes right now. Please try again later.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/user-disabled': 'This account has been disabled.',
  [statusCodes.PLAY_SERVICES_NOT_AVAILABLE]: 'Signing in needs Google Play services on this phone.',
};

export function signInErrorMessage(error: unknown): string {
  if (__DEV__) console.warn('Sign-in failed', error);
  const code = (error as { code?: unknown } | null)?.code;
  return (typeof code === 'string' && MESSAGES[code]) || 'Could not sign in. Please try again.';
}
