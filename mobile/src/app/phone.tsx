import type { ConfirmationResult } from '@react-native-firebase/auth';
import { useEffect, useState } from 'react';

import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { normalizePhone, sendPhoneCode, signInErrorMessage } from '@/lib/sign-in';

const RESEND_SECONDS = 60;

export default function Phone() {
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
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError('Enter your full number, starting with + and your country code.');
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
      <Screen>
        <Title>Your phone number</Title>
        <Body>We’ll text you a code. Other people never see your number.</Body>
        <Field
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          placeholder="+91 98765 43210"
          hint="Include your country code."
          keyboardType="phone-pad"
          autoComplete="tel"
          autoFocus
          onSubmitEditing={sendCode}
        />
        <ErrorText>{error}</ErrorText>
        <Button label="Send code" onPress={sendCode} busy={busy} disabled={!phone.trim()} />
      </Screen>
    );
  }

  // Once the code is accepted, the session changes and the router leaves this screen by itself.
  const verify = () => void run(async () => void (await confirmation.confirm(code)));

  return (
    <Screen>
      <Title>Enter the code</Title>
      <Body>We sent a 6-digit code to {phone.trim()}.</Body>
      <Field
        key="code"
        label="Code"
        value={code}
        onChangeText={(text) => setCode(text.replace(/\D/g, ''))}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        maxLength={6}
        autoFocus
      />
      <ErrorText>{error}</ErrorText>
      <Button label="Verify" onPress={verify} busy={busy} disabled={code.length !== 6} />
      <Button
        label={resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
        kind="secondary"
        onPress={sendCode}
        disabled={busy || resendIn > 0}
      />
      <Button
        label="Change number"
        kind="secondary"
        onPress={() => {
          setConfirmation(null);
          setError('');
        }}
        disabled={busy}
      />
    </Screen>
  );
}
