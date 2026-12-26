import { router } from 'expo-router';
import { memo, useCallback } from 'react';
import { type ListRenderItemInfo, StyleSheet, Text, View } from 'react-native';

import { InboxStatus, useInboxRefresh } from '@/components/inbox-status';
import { CopyUsername, shareInvite } from '@/components/invite';
import { Embers, Pop, Press, Pulse, RiseIn } from '@/components/motion';
import { NotificationsCard } from '@/components/notifications-card';
import { Avatar, Body, Button, TabList, Title } from '@/components/ui';
import type { Chat } from '@/lib/api';
import { useInbox } from '@/lib/inbox';
import { useOutgoing } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fonts, themed } from '@/lib/theme';
import { shareLeft, timeLeft, useNow } from '@/lib/time';

const keyOf = (chat: Chat) => chat.id;

export default function Chats() {
  const { chats, problem, typing } = useInbox();
  const now = useNow(30_000);
  const refreshControl = useInboxRefresh();
  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<Chat>) => (
      <RiseIn order={index}>
        <ChatRow chat={item} now={now} typing={typing.has(item.id)} />
      </RiseIn>
    ),
    [now, typing],
  );
  return (
    <TabList
      title="Chats"
      data={chats ?? undefined}
      keyExtractor={keyOf}
      renderItem={renderItem}
      refreshControl={refreshControl}
      empty={chats && !problem ? <Empty /> : null}
    >
      <InboxStatus />
      <NotificationsCard />
    </TabList>
  );
}

/** For someone new: an app like this needs a second person first. */
function Empty() {
  const styles = useStyles();
  const { state } = useSession();
  if (state.status !== 'ready') return null;
  const { username } = state.profile;
  return (
    <View style={styles.empty}>
      <Embers />
      <Title>Nothing here. Perfect.</Title>
      <Body>Invite someone you want to talk to. Your link brings them straight to you.</Body>
      <CopyUsername username={username} />
      <Button label="Invite someone" onPress={() => void shareInvite(username)} />
      <Button label="Find someone" kind="secondary" onPress={() => router.navigate('/find')} />
    </View>
  );
}

const ChatRow = memo(function ChatRow({
  chat,
  now,
  typing,
}: {
  chat: Chat;
  now: number;
  typing: boolean;
}) {
  const styles = useStyles();
  const notSent = useOutgoing(chat.id).some((item) => item.failed);
  const waiting = chat.status === 'requested';
  const burnsAt = chat.burnsAt && Date.parse(chat.burnsAt) > now ? chat.burnsAt : null;
  const detail = waiting
    ? 'Request sent'
    : notSent
      ? 'A message wasn’t sent'
      : typing
        ? 'Typing…'
        : chat.unread > 0
          ? chat.unread === 1
            ? '1 new message'
            : `${chat.unread} new messages`
          : burnsAt
            ? `Empty in ${timeLeft(burnsAt, now)}`
            : chat.messages > 0 && !chat.burnsAt
              ? 'Not seen yet'
              : 'All burned away';
  const lively = !waiting && !notSent && (typing || chat.unread > 0);
  return (
    <Press
      accessibilityRole={waiting ? 'text' : 'button'}
      accessibilityLabel={`${chat.with.displayName}. ${detail}${chat.online ? '. Online' : ''}`}
      disabled={waiting}
      onPress={() => router.push(`/chat/${chat.id}`)}
      squash={0.96}
      style={styles.row}
    >
      <View>
        <Avatar person={chat.with} size={60} ring={burnsAt ? shareLeft(burnsAt, now) : null} />
        {chat.online ? (
          <View style={styles.online}>
            <Pulse size={16} />
            <View style={styles.onlineDot} />
          </View>
        ) : null}
      </View>
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.name}>
          {chat.with.displayName}
        </Text>
        <Text
          numberOfLines={2}
          style={[styles.detail, lively && styles.lively, notSent && styles.notSent]}
        >
          {detail}
        </Text>
      </View>
      {chat.unread > 0 ? (
        <Pop when={chat.unread} style={styles.badge}>
          <Text maxFontSizeMultiplier={1.4} style={styles.badgeText}>
            {chat.unread > 99 ? '99+' : chat.unread}
          </Text>
        </Pop>
      ) : null}
    </Press>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
    online: { position: 'absolute', right: 1, bottom: 1, width: 16, height: 16 },
    onlineDot: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 3,
      borderColor: colors.background,
      backgroundColor: colors.accentText,
    },
    badge: {
      minWidth: 26,
      minHeight: 26,
      borderRadius: 13,
      paddingHorizontal: 7,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { fontFamily: fonts.strong, fontSize: 14, color: colors.onAccent },
    text: { flex: 1, gap: 3 },
    name: { fontFamily: fonts.strong, fontSize: 17, color: colors.text },
    detail: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
    lively: { fontFamily: fonts.strong, color: colors.accentText },
    notSent: { color: colors.error },
    empty: { flex: 1, justifyContent: 'center', gap: 14 },
  }),
);
