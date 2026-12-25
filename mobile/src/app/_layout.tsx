import {
  RedHatDisplay_700Bold,
  RedHatDisplay_800ExtraBold,
} from '@expo-google-fonts/red-hat-display';
import { RedHatText_400Regular, RedHatText_600SemiBold } from '@expo-google-fonts/red-hat-text';
import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Body, Button, Screen, Title } from '@/components/ui';
import { SessionProvider, useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { ThemeProvider, useColors, useTheme } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    RedHatDisplay_700Bold,
    RedHatDisplay_800ExtraBold,
    RedHatText_400Regular,
    RedHatText_600SemiBold,
  });
  const ready = loaded || error !== null;

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  // If the fonts fail to load, the app still works with the system font.
  if (!ready) return null;
  return (
    <ThemeProvider>
      <SessionProvider>
        <SystemBars />
        <Navigator />
      </SessionProvider>
    </ThemeProvider>
  );
}

/** The phone's own icons at the top and bottom: light on dark, and dark on light. */
function SystemBars() {
  const style = useTheme().scheme === 'dark' ? 'light' : 'dark';
  return (
    <>
      <StatusBar style={style} />
      <NavigationBar style={style} />
    </>
  );
}

function Navigator() {
  const colors = useColors();
  const { state, retry } = useSession();

  if (state.status === 'loading') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator accessibilityLabel="Loading" size="large" color={colors.accent} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <Screen
        footer={
          <>
            <Button label="Try again" onPress={retry} />
            <Button label="Log out" kind="secondary" onPress={() => void signOut()} />
          </>
        }
      >
        <Title>Can’t connect</Title>
        <Body>We couldn’t load your account. Check your internet and try again.</Body>
      </Screen>
    );
  }
  // Without this, the router falls back to the first allowed screen by file name, not by order here.
  const home =
    state.status === 'ready'
      ? '/'
      : state.status === 'needsProfile'
        ? '/setup-profile'
        : '/welcome';
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
    >
      <Stack.Protected guard={state.status === 'ready'} redirectTo={home}>
        <Stack.Screen name="(main)" />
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
