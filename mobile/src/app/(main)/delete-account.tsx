import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { deleteAccount } from '@/lib/api';
import { useSession } from '@/lib/session';
import { deleteSignIn, signOut } from '@/lib/sign-in';
import { cleanUsername } from '@/lib/username';

export default function DeleteAccount() {
  const { state } = useSession();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (state.status !== 'ready') return null;
  const { username } = state.profile;

  async function remove() {
    setBusy(true);
    setError('');
    try {
      const { signInDeleted } = await deleteAccount();
      if (!signInDeleted && !(await deleteSignIn())) {
        Alert.alert(
          'Almost everything is deleted',
          'Your profile, chats and messages are gone. Your phone number or email is still held by the sign-in service.',
        );
      }
      await signOut();
    } catch {
      setError('Your account wasn’t deleted. Check your internet and try again.');
      setBusy(false);
    }
  }

  return (
    <Screen
      onBack={() => router.back()}
      footer={
        <Button
          label="Delete my account"
          kind="danger"
          onPress={() => void remove()}
          busy={busy}
          disabled={cleanUsername(typed) !== username}
        />
      }
    >
      <Title>Delete your account</Title>
      <Body>
        Your profile, photo, chats and messages are deleted right away, for you and for the people
        you chat with. This can’t be undone, and someone else could then take your username.
      </Body>
      <Body>Copies of messages other people reported are kept for up to 90 days.</Body>
      <Field
        label={`Type ${username} to confirm`}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
      />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
