import { router } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GoogleLogo, Icon } from '@/components/icon';
import { Embers, Float, RiseIn } from '@/components/motion';
import { Body, Button, ErrorText, Title } from '@/components/ui';
import { signInErrorMessage, signInWithGoogle } from '@/lib/sign-in';
import { themed } from '@/lib/theme';

export default function Welcome() {
  const styles = useStyles();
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
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Embers count={24} height={760} />
        <Float>
          <Image
            source={require('../../assets/welcome.png')}
            accessible={false}
            resizeMode="contain"
            style={styles.picture}
          />
        </Float>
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
          <Button
            label="Continue with phone number"
            kind="secondary"
            icon={<Icon name="phone" size={22} />}
            onPress={() => router.push('/phone')}
            disabled={busy}
          />
        </RiseIn>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'space-between' },
    picture: { width: '100%', height: undefined, aspectRatio: 390 / 400, maxHeight: 400 },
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
