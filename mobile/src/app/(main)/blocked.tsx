import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Button, ErrorText, Screen, Title } from '@/components/ui';
import { getBlocked, type Profile, setBlocked } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { fonts, themed, useColors } from '@/lib/theme';

export default function Blocked() {
  const styles = useStyles();
  const colors = useColors();
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setPeople(await getBlocked());
    } catch (e) {
      setError(errorMessage(e, 'Couldn’t load the list. Please try again.'));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function unblock(username: string) {
    setBusy(username);
    setError('');
    try {
      await setBlocked(username, false);
      setPeople((before) => before?.filter((person) => person.username !== username) ?? null);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(null);
  }

  return (
    <Screen onBack={() => router.back()}>
      <Title>Blocked people</Title>
      <ErrorText>{error}</ErrorText>
      {people?.map((person) => (
        <View key={person.username} style={styles.person}>
          <Avatar person={person} />
          <View style={styles.names}>
            <Text numberOfLines={1} style={styles.name}>
              {person.displayName}
            </Text>
            <Text style={styles.username}>@{person.username}</Text>
          </View>
          <Button
            label="Unblock"
            kind="secondary"
            onPress={() => void unblock(person.username)}
            busy={busy === person.username}
            disabled={busy !== null}
          />
        </View>
      ))}
      {people?.length === 0 ? <Body>You haven’t blocked anyone.</Body> : null}
      {!people && !error ? (
        <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />
      ) : null}
      {!people && error ? (
        <Button label="Try again" kind="secondary" onPress={() => void load()} />
      ) : null}
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    person: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68 },
    names: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.strong, fontSize: 17, color: colors.text },
    username: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  }),
);
