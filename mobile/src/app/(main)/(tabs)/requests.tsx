import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { InboxStatus, useInboxRefresh } from '@/components/inbox-status';
import { RiseIn } from '@/components/motion';
import { Avatar, Body, Button, ErrorText, IconButton, TabScreen } from '@/components/ui';
import { answerRequest, ApiError, type ChatRequest } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useInbox } from '@/lib/inbox';
import { fonts, themed } from '@/lib/theme';

export default function Requests() {
  const { requests, problem } = useInbox();
  const refreshControl = useInboxRefresh();
  return (
    <TabScreen
      title="Requests"
      subtitle="They won’t know you’ve read these until you accept"
      refreshControl={refreshControl}
    >
      <InboxStatus />
      {requests?.map((request, i) => (
        <RiseIn key={request.id} order={i}>
          <RequestCard request={request} />
        </RiseIn>
      ))}
      {requests?.length === 0 && !problem ? <Body>No requests right now.</Body> : null}
    </TabScreen>
  );
}

function RequestCard({ request }: { request: ChatRequest }) {
  const styles = useStyles();
  const { refresh } = useInbox();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState('');

  async function answer(choice: 'accept' | 'decline') {
    setBusy(choice);
    setError('');
    try {
      await answerRequest(request.id, choice);
    } catch (e) {
      // If the request is already gone, refreshing removes the card.
      if (!(e instanceof ApiError && e.code === 'REQUEST_NOT_FOUND')) {
        setError(errorMessage(e));
        setBusy(null);
        return;
      }
    }
    await refresh();
    setBusy(null);
    // The request and the chat share an ID.
    if (choice === 'accept') router.push(`/chat/${request.id}`);
  }

  return (
    <View style={styles.card}>
      <View style={styles.person}>
        <Avatar person={request.from} />
        <View style={styles.names}>
          <Text numberOfLines={1} style={styles.name}>
            {request.from.displayName}
          </Text>
          <Text style={styles.username}>@{request.from.username}</Text>
        </View>
        <IconButton
          icon="flag"
          label={`Report ${request.from.displayName}`}
          onPress={() =>
            router.push({
              pathname: '/report',
              params: { username: request.from.username, messageIds: request.messageId },
            })
          }
        />
      </View>
      <Text style={styles.message}>{request.text}</Text>
      <ErrorText>{error}</ErrorText>
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button
            label="Decline"
            kind="secondary"
            onPress={() => void answer('decline')}
            busy={busy === 'decline'}
            disabled={busy !== null}
          />
        </View>
        <View style={styles.action}>
          <Button
            label="Accept"
            onPress={() => void answer('accept')}
            busy={busy === 'accept'}
            disabled={busy !== null}
          />
        </View>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: { backgroundColor: colors.card, borderRadius: 24, padding: 18, gap: 14 },
    person: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    names: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.strong, fontSize: 17, color: colors.text },
    username: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
    message: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.text },
    actions: { flexDirection: 'row', gap: 10 },
    action: { flex: 1 },
  }),
);
