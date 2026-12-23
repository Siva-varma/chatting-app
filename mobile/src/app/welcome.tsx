import { router } from 'expo-router';
import { useState } from 'react';

import { Body, Button, ErrorText, Screen, Title } from '@/components/ui';
import { signInErrorMessage, signInWithGoogle } from '@/lib/sign-in';

export default function Welcome() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function onGoogle() {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(signInErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Title>Chats that don’t stick around</Title>
      <Body>Messages disappear 24 hours after they’re seen.</Body>
      <ErrorText>{error}</ErrorText>
      <Button label="Continue with Google" onPress={() => void onGoogle()} busy={busy} />
      <Button
        label="Continue with phone number"
        kind="secondary"
        onPress={() => router.push('/phone')}
        disabled={busy}
      />
    </Screen>
  );
}
