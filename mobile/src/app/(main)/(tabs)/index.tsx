import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { InboxStatus, useInboxRefresh } from '@/components/inbox-status';
import { Embers, Pop, Press, Pulse, RiseIn } from '@/components/motion';
import { Avatar, Body, Button, TabScreen, Title } from '@/components/ui';
import type { Chat } from '@/lib/api';
import { useInbox } from '@/lib/inbox';
import { fonts, themed } from '@/lib/theme';
import { shareLeft, timeLeft, useNow } from '@/lib/time';

export default function Chats() {
  const styles = useStyles();
  const { chats, failed, typing } = useInbox();
  const now = useNow(30_000);
  const refreshControl = useInboxRefresh();
  return (
    <TabScreen title="Chats" refreshControl={refreshControl}>
      <InboxStatus />
      {chats?.map((chat, i) => (
        <RiseIn key={chat.id} order={i}>
          <ChatRow chat={chat} now={now} typing={typing.has(chat.id)} />
        </RiseIn>
      ))}
      {chats?.length === 0 && !failed ? (
        <View style={styles.empty}>
          <Embers />
          <Title>Nothing here. Perfect.</Title>
          <Body>Share your username, or find a friend by theirs.</Body>
          <Button label="Find someone" onPress={() => router.navigate('/find')} />
        </View>
      ) : null}
    </TabScreen>
  );
}

function ChatRow({ chat, now, typing }: { chat: Chat; now: number; typing: boolean }) {
  const styles = useStyles();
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
    <Press
      accessibilityRole={waiting ? undefined : 'button'}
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
        <Text numberOfLines={1} style={[styles.detail, lively && styles.lively]}>
          {detail}
        </Text>
      </View>
      {chat.unread > 0 ? (
        <Pop when={chat.unread} style={styles.badge}>
          <Text style={styles.badgeText}>{chat.unread > 99 ? '99+' : chat.unread}</Text>
        </Pop>
      ) : null}
    </Press>
  );
}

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
      height: 26,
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
    empty: { flex: 1, justifyContent: 'center', gap: 14 },
  }),
);
