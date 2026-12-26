import { Alert } from 'react-native';

import { ApiError, deleteAccount } from './api';
import { deleteSignIn, signOut } from './sign-in';

/** Deletes the profile, if there is one, and the sign-in itself. Throws if the server didn't. */
export async function deleteEverything(): Promise<void> {
  const { signInDeleted } = await deleteAccount().catch((error: unknown) => {
    // There is no profile, or an earlier attempt worked but its reply got lost.
    if (error instanceof ApiError && error.code === 'PROFILE_REQUIRED') {
      return { signInDeleted: false };
    }
    throw error;
  });
  if (!signInDeleted && !(await deleteSignIn())) {
    Alert.alert(
      'Almost everything is deleted',
      'Everything you had on Ashlet is gone. Your phone number or email is still held by the sign-in service.',
    );
  }
  await signOut();
}
