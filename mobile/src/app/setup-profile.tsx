import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { ApiError, createProfile, isUsernameAvailable } from '@/lib/api';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { useColors } from '@/lib/theme';
import { cleanUsername, isValidUsername } from '@/lib/username';

const RULES = '3–20 letters, numbers or underscores, starting with a letter.';

type Check = { username: string; result: 'available' | 'taken' | 'failed' };

export default function SetupProfile() {
  const colors = useColors();
  const { setProfile, retry } = useSession();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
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
    setBusy(true);
    setError('');
    try {
      setProfile(await createProfile({ username, displayName: displayName.trim() }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'UNKNOWN';
      if (code === 'PROFILE_EXISTS') {
        // An earlier attempt was saved but its reply got lost.
        retry();
        return;
      }
      if (code === 'USERNAME_TAKEN') setCheck({ username, result: 'taken' });
      else if (code === 'NETWORK') setError('No connection. Check your internet and try again.');
      else setError('Could not save your profile. Please try again.');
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
            disabled={!valid || result === 'taken' || !displayName.trim()}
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
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

const styles = StyleSheet.create({ avatar: { alignItems: 'center', paddingVertical: 12 } });
