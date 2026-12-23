import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InboxStatus, useInboxRefresh } from '@/components/inbox-status';
import { Avatar, Body, Button, TabScreen, Title } from '@/components/ui';
import type { Chat } from '@/lib/api';
import { useInbox } from '@/lib/inbox';
import { colors, fonts } from '@/lib/theme';
import { shareLeft, timeLeft, useNow } from '@/lib/time';

export default function Chats() {
  const { chats, failed, typing } = useInbox();
  const now = useNow(30_000);
  const refreshControl = useInboxRefresh();
  return (
    <TabScreen title="Chats" refreshControl={refreshControl}>
      <InboxStatus />
      {chats?.map((chat) => (
        <ChatRow key={chat.id} chat={chat} now={now} typing={typing.has(chat.id)} />
      ))}
      {chats?.length === 0 && !failed ? (
        <View style={styles.empty}>
          <Title>Nothing here. Perfect.</Title>
          <Body>Share your username, or find a friend by theirs.</Body>
          <Button label="Find someone" onPress={() => router.navigate('/find')} />
        </View>
      ) : null}
    </TabScreen>
  );
}

function ChatRow({ chat, now, typing }: { chat: Chat; now: number; typing: boolean }) {
  const waiting = chat.status === 'requested';
  const burnsAt = chat.burnsAt && Date.parse(chat.burnsAt) > now ? chat.burnsAt : null;
  const detail = waiting
    ? 'Request sent'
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
  const lively = !waiting && (typing || chat.unread > 0);
  return (
    <Pressable
      accessibilityRole={waiting ? undefined : 'button'}
      accessibilityLabel={`${chat.with.displayName}. ${detail}${chat.online ? '. Online' : ''}`}
      disabled={waiting}
      onPress={() => router.push(`/chat/${chat.id}`)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View>
        <Avatar person={chat.with} size={60} ring={burnsAt ? shareLeft(burnsAt, now) : null} />
        {chat.online ? <View style={styles.online} /> : null}
      </View>
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.name}>
          {chat.with.displayName}
        </Text>
        <Text numberOfLines={1} style={[styles.detail, lively && styles.lively]}>
          {detail}
        </Text>
      </View>
      {chat.unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{chat.unread > 99 ? '99+' : chat.unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  pressed: { opacity: 0.6 },
  online: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: colors.background,
    backgroundColor: colors.copperText,
  },
  badge: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 7,
    backgroundColor: colors.copper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.strong, fontSize: 14, color: colors.onCopper },
  text: { flex: 1, gap: 3 },
  name: { fontFamily: fonts.strong, fontSize: 17, color: colors.text },
  detail: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  lively: { fontFamily: fonts.strong, color: colors.copperText },
  empty: { flex: 1, justifyContent: 'center', gap: 14 },
});
