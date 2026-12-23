import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator } from 'react-native';

import { Body, Button, Screen, Title } from '@/components/ui';
import { SessionProvider, useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { colors } from '@/lib/theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Navigator />
    </SessionProvider>
  );
}

function Navigator() {
  const { state, retry } = useSession();

  if (state.status === 'loading') {
    return (
      <Screen>
        <ActivityIndicator accessibilityLabel="Loading" size="large" color={colors.primary} />
      </Screen>
    );
  }
  if (state.status === 'error') {
    return (
      <Screen>
        <Title>Can’t connect</Title>
        <Body>We couldn’t load your account. Check your internet and try again.</Body>
        <Button label="Try again" onPress={retry} />
        <Button label="Sign out" kind="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }
  // Without this, the router falls back to the first allowed screen by file name, not by order here.
  const home =
    state.status === 'ready' ? '/' : state.status === 'needsProfile' ? '/setup-profile' : '/welcome';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={state.status === 'ready'} redirectTo={home}>
        <Stack.Screen name="index" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === 'needsProfile'} redirectTo={home}>
        <Stack.Screen name="setup-profile" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === 'signedOut'} redirectTo={home}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="phone" />
      </Stack.Protected>
    </Stack>
  );
}
