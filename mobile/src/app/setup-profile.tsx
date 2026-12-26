import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Press } from '@/components/motion';
import { Avatar, Body, Button, Checkbox, ErrorText, Field, Screen, Title } from '@/components/ui';
import { LegalLink } from '@/components/legal-link';
import { deleteEverything } from '@/lib/account';
import { ApiError, createProfile, isUsernameAvailable } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { fonts, themed, useColors } from '@/lib/theme';
import { cleanUsername, isValidUsername } from '@/lib/username';

const RULES = '3–20 letters, numbers or underscores, starting with a letter.';

type Check = { username: string; result: 'available' | 'taken' | 'failed' };

export default function SetupProfile() {
  const styles = useStyles();
  const colors = useColors();
  const { setProfile, retry } = useSession();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const valid = isValidUsername(username);

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      let result: Check['result'];
      try {
        result = (await isUsernameAvailable(username)) ? 'available' : 'taken';
      } catch {
        result = 'failed';
      }
      if (!cancelled) setCheck({ username, result });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, valid]);

  // A result for a name that has since been edited doesn't count.
  const result = check?.username === username ? check.result : null;

  let hint = RULES;
  let hintColor = username && !valid ? colors.error : colors.muted;
  if (valid) {
    if (result === 'available')
      [hint, hintColor] = [`@${username} is yours if you want it`, colors.text];
    else if (result === 'taken') [hint, hintColor] = [`@${username} is taken`, colors.error];
    else if (result === 'failed') hint = 'Couldn’t check this name. You can still try it.';
    else hint = 'Checking…';
  }

  async function save() {
    if (!agreed) return;
    setBusy(true);
    setError('');
    try {
      setProfile(await createProfile({ username, displayName: displayName.trim(), adult: agreed }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'UNKNOWN';
      if (code === 'PROFILE_EXISTS') {
        // An earlier attempt was saved but its reply got lost.
        retry();
        return;
      }
      if (code === 'USERNAME_TAKEN') setCheck({ username, result: 'taken' });
      else setError(errorMessage(e, 'Could not save your profile. Please try again.'));
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <>
          <Button
            label="Start chatting"
            onPress={() => void save()}
            busy={busy}
            disabled={!valid || result === 'taken' || !displayName.trim() || !agreed}
          />
          <Button
            label="Use a different account"
            kind="secondary"
            onPress={() => void signOut()}
            disabled={busy}
          />
        </>
      }
    >
      <Title>Pick your username</Title>
      <Body>It’s the only way people can find you. Your number and email stay hidden.</Body>
      <View style={styles.avatar}>
        <Avatar person={{ displayName: displayName || username }} size={96} />
      </View>
      <Field
        label="Username"
        value={username}
        onChangeText={(text) => setUsername(cleanUsername(text))}
        hint={hint}
        hintColor={hintColor}
        trailing={result === 'available' ? <Icon name="check" /> : null}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        maxLength={20}
      />
      <Field
        label="Name"
        value={displayName}
        onChangeText={setDisplayName}
        hint="Shown in your chats"
        autoCapitalize="words"
        maxLength={40}
      />
      <View>
        <Checkbox
          label="I’m 18 or older and I agree to the Terms and Privacy Policy"
          checked={agreed}
          onChange={setAgreed}
        />
        <View style={styles.links}>
          <LegalLink page="terms" label="Terms" />
          <LegalLink page="privacy" label="Privacy Policy" />
        </View>
      </View>
      <ErrorText>{error}</ErrorText>
      <DeleteSignIn />
    </Screen>
  );
}

/** For someone who signed in but doesn't want to go on: nothing of them should stay behind. */
function DeleteSignIn() {
  const styles = useStyles();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await deleteEverything();
    } catch (e) {
      setError(errorMessage(e, 'Your sign-in wasn’t deleted. Please try again.'));
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <Press accessibilityRole="button" onPress={() => setConfirming(true)} style={styles.remove}>
        <Text style={styles.removeText}>Delete this sign-in</Text>
      </Press>
    );
  }
  return (
    <View style={styles.confirm}>
      <Text accessibilityRole="header" style={styles.question}>
        Delete this sign-in?
      </Text>
      <Body>Ashlet forgets your email or phone number. You can sign in again any time.</Body>
      <ErrorText>{error}</ErrorText>
      <Button label="Delete" kind="danger" onPress={() => void remove()} busy={busy} />
      <Button
        label="Cancel"
        kind="secondary"
        onPress={() => setConfirming(false)}
        disabled={busy}
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    avatar: { alignItems: 'center', paddingVertical: 12 },
    links: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, paddingLeft: 40 },
    remove: { minHeight: 48, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 12 },
    removeText: { fontFamily: fonts.strong, fontSize: 14, color: colors.muted },
    confirm: { gap: 12, padding: 18, borderRadius: 24, backgroundColor: colors.card },
    question: { fontFamily: fonts.titleBold, fontSize: 20, color: colors.text },
  }),
);
