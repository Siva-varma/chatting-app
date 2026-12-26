import { RedHatDisplay_700Bold } from '@expo-google-fonts/red-hat-display/700Bold';
import { RedHatDisplay_800ExtraBold } from '@expo-google-fonts/red-hat-display/800ExtraBold';
import { RedHatText_400Regular } from '@expo-google-fonts/red-hat-text/400Regular';
import { RedHatText_600SemiBold } from '@expo-google-fonts/red-hat-text/600SemiBold';
import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { type PropsWithChildren, useEffect } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';

import { CrashScreen } from '@/components/crash-screen';
import { Embers } from '@/components/motion';
import { Body, Button, Screen, Title } from '@/components/ui';
import { openPage } from '@/lib/pages';
import { SessionProvider, type Slow, useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { ThemeProvider, useColors, useTheme } from '@/lib/theme';
import { useRequiredUpdate } from '@/lib/update';

export { CrashScreen as ErrorBoundary };
// A screen that breaks is replaced by itself. The one above is for everything around the screens.
export const unstable_settings = { screenErrorBoundary: CrashScreen };

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // They are also built into the app (see app.json), so there is normally nothing to wait for.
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
      <SystemBars />
      <UpdateGate>
        <SessionProvider>
          <Navigator />
        </SessionProvider>
      </UpdateGate>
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

/** Replaces the app when this version is too old for the server. */
function UpdateGate({ children }: PropsWithChildren) {
  const url = useRequiredUpdate();
  if (!url) return children;
  return (
    <Screen
      footer={
        <Button
          label="Get the update"
          onPress={() => void Linking.openURL(url).catch(() => undefined)}
        />
      }
    >
      <View style={styles.middle}>
        <Title>Update Ashlet</Title>
        <Body>This version is too old to keep working. The new one takes a minute to install.</Body>
      </View>
    </Screen>
  );
}

function Navigator() {
  const colors = useColors();
  const { state, retry } = useSession();
  const logOut = () => void signOut().catch(() => undefined);

  if (state.status === 'loading') return <Loading slow={state.slow} />;
  if (state.status === 'suspended') {
    return (
      <Screen
        footer={
          <>
            <Button label="Contact us" onPress={() => void openPage('support')} />
            <Button label="Log out" kind="secondary" onPress={logOut} />
          </>
        }
      >
        <Title>Your account is suspended</Title>
        <Body>You can’t use Ashlet for now. If you think this is a mistake, contact us.</Body>
      </Screen>
    );
  }
  if (state.status === 'expired') {
    return (
      <Screen
        footer={
          <>
            <Button label="Sign in again" onPress={logOut} />
            <Button label="Try again" kind="secondary" onPress={retry} />
          </>
        }
      >
        <Title>Please sign in again</Title>
        <Body>We couldn’t check that it’s you. Signing in again usually fixes that.</Body>
      </Screen>
    );
  }
  if (state.status === 'error') {
    return (
      <Screen
        footer={
          <>
            <Button label="Try again" onPress={retry} />
            <Button label="Log out" kind="secondary" onPress={logOut} />
          </>
        }
      >
        <Title>Something went wrong</Title>
        <Body>
          We couldn’t load your account. The problem is on our side, so please try again soon.
        </Body>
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

/** Only a spinner at first. When it takes long, it says why, while it keeps trying. */
function Loading({ slow }: { slow: Slow | null }) {
  const colors = useColors();
  const { retry } = useSession();
  const offline = slow === 'offline';
  return (
    <Screen footer={offline ? <Button label="Try now" onPress={retry} /> : null}>
      <View accessibilityLiveRegion="polite" style={styles.middle}>
        {slow === 'waking' ? <Embers height={560} /> : null}
        <ActivityIndicator
          accessibilityLabel="Loading"
          size="large"
          color={colors.accent}
          style={slow && styles.start}
        />
        {offline ? (
          <>
            <Title>No connection</Title>
            <Body>Check your internet. We’ll keep trying.</Body>
          </>
        ) : null}
        {slow === 'waking' ? (
          <>
            <Title>Waking up…</Title>
            <Body>Ashlet sleeps when nobody is using it. This can take up to a minute.</Body>
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: 12 },
  start: { alignSelf: 'flex-start', marginBottom: 8 },
});
