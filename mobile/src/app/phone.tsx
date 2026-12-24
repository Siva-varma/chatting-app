import type { ConfirmationResult } from '@react-native-firebase/auth';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { normalizePhone, sendPhoneCode, signInErrorMessage } from '@/lib/sign-in';
import { fonts, themed } from '@/lib/theme';

const RESEND_SECONDS = 60;
const CODE_LENGTH = 6;

export default function Phone() {
  const styles = useStyles();
  const [country, setCountry] = useState('+91');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(signInErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function sendCode() {
    const normalized = normalizePhone(`${country}${phone}`);
    if (!normalized) {
      setError('Check your country code and phone number.');
      return;
    }
    void run(async () => {
      setConfirmation(await sendPhoneCode(normalized));
      setCode('');
      setResendIn(RESEND_SECONDS);
    });
  }

  if (!confirmation) {
    return (
      <Screen
        onBack={() => router.back()}
        footer={
          <Button label="Send code" onPress={sendCode} busy={busy} disabled={!phone.trim()} />
        }
      >
        <Title>What’s your number?</Title>
        <Body>We’ll text you a 6-digit code. Nobody else ever sees your number.</Body>
        <View style={styles.number}>
          <View style={styles.country}>
            <Field
              label="Country"
              value={country}
              onChangeText={(text) => setCountry(`+${text.replace(/\D/g, '')}`)}
              keyboardType="phone-pad"
              maxLength={4}
            />
          </View>
          <View style={styles.rest}>
            <Field
              label="Phone number"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel-national"
              autoFocus
              onSubmitEditing={sendCode}
            />
          </View>
        </View>
        <ErrorText>{error}</ErrorText>
      </Screen>
    );
  }

  // Once the code is accepted, the session changes and the router leaves this screen by itself.
  const verify = () => void run(async () => void (await confirmation.confirm(code)));
  const changeNumber = () => {
    setConfirmation(null);
    setError('');
  };

  return (
    <Screen
      onBack={changeNumber}
      footer={
        <Button
          label="Verify"
          onPress={verify}
          busy={busy}
          disabled={code.length !== CODE_LENGTH}
        />
      }
    >
      <Title>Enter the code</Title>
      <Body>
        Sent to {country} {phone.trim()}
      </Body>
      <CodeInput value={code} onChange={setCode} />
      <ErrorText>{error}</ErrorText>
      <Button
        label={resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
        kind="secondary"
        onPress={sendCode}
        disabled={busy || resendIn > 0}
      />
    </Screen>
  );
}

/** Six boxes drawn under one invisible input, so pasting and SMS autofill work as usual. */
function CodeInput({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const styles = useStyles();
  return (
    <View style={styles.code}>
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <View key={i} style={[styles.digit, i === value.length && styles.current]}>
          <Text style={styles.digitText}>{value[i] ?? ''}</Text>
        </View>
      ))}
      <TextInput
        accessibilityLabel="Code"
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, ''))}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        maxLength={CODE_LENGTH}
        autoFocus
        caretHidden
        style={styles.hiddenInput}
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    number: { flexDirection: 'row', gap: 10, paddingTop: 12 },
    country: { width: 96 },
    rest: { flex: 1 },
    code: { flexDirection: 'row', gap: 8, paddingVertical: 12 },
    digit: {
      flex: 1,
      height: 64,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    current: { borderColor: colors.copper },
    digitText: { fontFamily: fonts.titleBold, fontSize: 28, color: colors.text },
    hiddenInput: { ...StyleSheet.absoluteFill, opacity: 0.02, color: 'transparent' },
  }),
);
