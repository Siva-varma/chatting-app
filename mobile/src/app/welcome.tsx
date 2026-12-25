// import { router } from 'expo-router';
import { useState } from 'react';
import { type LayoutRectangle, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BlowingMessage } from '@/components/blowing-message';
import { GoogleLogo /* , Icon */ } from '@/components/icon';
import { RiseIn } from '@/components/motion';
import { Body, Button, ErrorText, Title } from '@/components/ui';
import { signInErrorMessage, signInWithGoogle } from '@/lib/sign-in';
import { themed } from '@/lib/theme';

export default function Welcome() {
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [art, setArt] = useState<LayoutRectangle | null>(null);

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
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View onLayout={(event) => setArt(event.nativeEvent.layout)} style={styles.art} />
        {art ? <BlowingMessage width={art.width} artHeight={art.height} /> : null}
        <RiseIn style={styles.words}>
          <Title large>{'Say it.\nThen it’s gone.'}</Title>
          <Body>Every message burns away 24 hours after it’s seen.</Body>
          <ErrorText>{error}</ErrorText>
          <Button
            label="Continue with Google"
            icon={
              <View style={styles.google}>
                <GoogleLogo />
              </View>
            }
            onPress={() => void onGoogle()}
            busy={busy}
          />
          {/* Phone sign-in is hidden for now. To bring it back, uncomment this and the imports above.
          <Button
            label="Continue with phone number"
            kind="secondary"
            icon={<Icon name="phone" size={22} />}
            onPress={() => router.push('/phone')}
            disabled={busy}
          /> */}
        </RiseIn>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1 },
    art: { flex: 1, minHeight: 280 },
    words: { padding: 24, gap: 14 },
    google: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
