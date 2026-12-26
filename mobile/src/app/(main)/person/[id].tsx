import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Button, Card, ErrorText, Row, Screen, Title } from '@/components/ui';
import { getMessages, setBlocked } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useInbox } from '@/lib/inbox';
import { fonts, themed } from '@/lib/theme';

/** How many of their latest messages go with a report made from here. */
const REPORTED_MESSAGES = 5;

/** The other person in a chat. `id` is the chat's ID. */
export default function Person() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { chats, refresh } = useInbox();
  const chat = chats?.find((c) => c.id === id);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!chat) {
    return (
      <Screen onBack={() => router.dismissTo('/')}>
        <Title>This chat is gone</Title>
      </Screen>
    );
  }
  const { username, displayName } = chat.with;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  const block = () =>
    run(async () => {
      await setBlocked(username, true);
      router.dismissTo('/');
      await refresh();
    });

  const report = () =>
    run(async () => {
      const theirs = (await getMessages(id)).filter((message) => !message.mine);
      const messageIds = theirs.slice(0, REPORTED_MESSAGES).map((message) => message.id);
      router.push({ pathname: '/report', params: { username, messageIds: messageIds.join(',') } });
    });

  return (
    <Screen onBack={() => router.back()}>
      <View style={styles.top}>
        <Avatar person={chat.with} size={120} />
        <Text style={styles.name}>{displayName}</Text>
        <Body>@{username}</Body>
      </View>
      <ErrorText>{error}</ErrorText>
      {confirming ? (
        <View style={styles.confirm}>
          <Text style={styles.question}>Block {displayName}?</Text>
          <Body>
            This chat is deleted for both of you, and they can’t find you or message you. They
            aren’t told.
          </Body>
          <Button label="Block" kind="danger" onPress={() => void block()} busy={busy} />
          <Button label="Cancel" kind="secondary" onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <Card>
          <Row label="Block" icon="lock" danger onPress={() => setConfirming(true)} />
          <Row
            label="Report"
            detail="Sends their latest messages for review"
            icon="flag"
            danger
            onPress={busy ? undefined : () => void report()}
          />
        </Card>
      )}
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    top: { alignItems: 'center', gap: 8, paddingBottom: 20 },
    name: { fontFamily: fonts.title, fontSize: 28, color: colors.text, textAlign: 'center' },
    confirm: { gap: 12 },
    question: { fontFamily: fonts.titleBold, fontSize: 22, color: colors.text },
  }),
);
