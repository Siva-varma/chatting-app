import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListViewToken,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Avatar, Body, Button, ErrorText, IconButton, Screen, Title } from '@/components/ui';
import type { Message } from '@/lib/api';
import { useInbox } from '@/lib/inbox';
import { sendTyping } from '@/lib/live';
import { useLock } from '@/lib/lock';
import { type Outgoing, useMessages } from '@/lib/messages';
import { colors, fonts } from '@/lib/theme';
import { clockTime, lastSeen, shareLeft, timeLeft, useNow } from '@/lib/time';

type Item = { key: string; message: Message } | { key: string; outgoing: Outgoing };

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { chats, typing } = useInbox();
  const chat = chats?.find((c) => c.id === id && c.status === 'chatting');
  const { messages, outgoing, failed, gone, load, loadMore, send, resend, seen } = useMessages(id);
  const now = useNow();
  const focused = useIsFocused();
  const { visible } = useLock();
  const [text, setText] = useState('');
  const [onScreen, setOnScreen] = useState<ReadonlySet<string>>(new Set());
  const lastTyping = useRef(0);
  const reporting = useRef(new Set<string>());

  const items = useMemo<Item[]>(
    () => [
      ...outgoing.map((item) => ({ key: item.clientId, outgoing: item })),
      ...(messages ?? [])
        .filter((message) => Date.parse(message.expiresAt) > now)
        // A resent message can come back before its "sending" copy is cleared.
        .filter((message) => !outgoing.some((o) => o.clientId === message.clientId))
        .map((message) => ({ key: message.clientId, message })),
    ],
    [messages, outgoing, now],
  );

  // This is what "seen" means: really on the screen, with the app open and unlocked.
  useEffect(() => {
    if (!focused || !visible) return;
    const ids = (messages ?? [])
      .filter((m) => !m.mine && !m.seenAt && onScreen.has(m.clientId) && !reporting.current.has(m.id))
      .map((m) => m.id);
    if (ids.length === 0) return;
    for (const messageId of ids) reporting.current.add(messageId);
    // On failure they become unreported again, and `now` changing retries within seconds.
    seen(ids)
      .catch(() => undefined)
      .finally(() => ids.forEach((messageId) => reporting.current.delete(messageId)));
  }, [messages, onScreen, focused, visible, seen, now]);

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    setOnScreen(new Set(viewableItems.map((token) => (token.item as Item).key)));
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: Item }) =>
      'message' in item ? (
        <Bubble
          message={item.message}
          now={now}
          onReport={
            item.message.mine || !chat
              ? undefined
              : () =>
                  router.push({
                    pathname: '/report',
                    params: { username: chat.with.username, messageIds: item.message.id },
                  })
          }
        />
      ) : (
        <OutgoingBubble item={item.outgoing} onRetry={() => resend(item.outgoing)} />
      ),
    [now, chat, resend],
  );

  if (gone || (chats && !chat)) {
    return (
      <Screen onBack={goBack} footer={<Button label="Back to chats" onPress={goBack} />}>
        <Title>This chat is gone</Title>
        <Body>It was deleted, along with every message in it.</Body>
      </Screen>
    );
  }

  const isTyping = typing.has(id);
  const status = isTyping
    ? 'Typing…'
    : chat?.online
      ? 'Online'
      : chat?.lastSeenAt
        ? lastSeen(chat.lastSeenAt, now)
        : '';

  const submit = () => {
    if (!text.trim()) return;
    send(text.trim());
    setText('');
    lastTyping.current = 0;
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.screen} behavior="padding">
        <View style={styles.header}>
          <IconButton icon="back" label="Back" onPress={goBack} />
          {chat ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${chat.with.displayName}. ${status}. Open their profile`}
                onPress={() => router.push(`/person/${id}`)}
                style={styles.person}
              >
                <Avatar person={chat.with} size={44} />
                <View style={styles.names}>
                  <Text numberOfLines={1} style={styles.name}>
                    {chat.with.displayName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.status, (isTyping || chat.online) && styles.statusLive]}
                  >
                    {status}
                  </Text>
                </View>
              </Pressable>
              <IconButton
                icon="more"
                label="Chat options"
                onPress={() => router.push(`/person/${id}`)}
              />
            </>
          ) : null}
        </View>

        {messages && items.length > 0 ? (
          <FlatList
            inverted
            data={items}
            keyExtractor={(item) => item.key}
            renderItem={renderItem}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={0.5}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={VIEWABILITY}
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 80 }}
          />
        ) : (
          <View style={styles.middle}>
            {messages ? (
              <>
                <Text style={styles.emptyTitle}>All burned away</Text>
                <Text style={styles.emptyText}>
                  Say something new. It lasts 24 hours after it’s seen.
                </Text>
              </>
            ) : failed ? null : (
              <ActivityIndicator accessibilityLabel="Loading" color={colors.copper} />
            )}
          </View>
        )}

        {failed ? (
          <View style={styles.failed}>
            <ErrorText>Couldn’t load messages. Check your internet.</ErrorText>
            <Button label="Try again" kind="secondary" onPress={() => void load()} />
          </View>
        ) : null}

        <View style={styles.composer}>
          <TextInput
            accessibilityLabel="Message"
            value={text}
            onChangeText={(value) => {
              setText(value);
              if (value && Date.now() - lastTyping.current > 2500) {
                lastTyping.current = Date.now();
                sendTyping(id);
              }
            }}
            placeholder="Message"
            placeholderTextColor={colors.muted}
            selectionColor={colors.copper}
            multiline
            maxLength={2000}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !text.trim() }}
            disabled={!text.trim()}
            onPress={submit}
            style={({ pressed }) => [styles.send, (pressed || !text.trim()) && styles.dimmed]}
          >
            <Icon name="send" color={colors.onCopper} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// A message counts once most of it has been on screen for a moment, not while scrolling past.
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 300 };

const Bubble = memo(function Bubble({
  message,
  now,
  onReport,
}: {
  message: Message;
  now: number;
  onReport?: () => void;
}) {
  const { mine, seenAt, deliveredAt, expiresAt } = message;
  const left = seenAt ? `${timeLeft(expiresAt, now)} left` : null;
  const tick = seenAt ? 'Seen' : deliveredAt ? 'Delivered' : 'Sent';
  const label = [
    mine ? 'You' : 'Them',
    message.text,
    clockTime(message.sentAt),
    mine ? tick : null,
    left,
  ];
  return (
    <Pressable
      accessible
      accessibilityLabel={label.filter(Boolean).join('. ')}
      accessibilityHint={onReport ? 'Long press to report' : undefined}
      onLongPress={onReport}
      style={[styles.bubble, mine ? styles.mine : styles.theirs]}
    >
      <BubbleContent
        text={message.text}
        sentAt={message.sentAt}
        mine={mine}
        icon={mine ? (deliveredAt ? 'checks' : 'check') : null}
        iconColor={seenAt ? '#FFFFFF' : colors.onMineSoft}
        left={left}
        share={seenAt ? shareLeft(expiresAt, now) : null}
      />
    </Pressable>
  );
});

/** The same shape while sending, sent and seen, so a bubble never jumps when its state changes. */
function BubbleContent({
  text,
  sentAt,
  mine,
  icon,
  iconColor = colors.onMineSoft,
  left = null,
  share = null,
}: {
  text: string;
  sentAt: string;
  mine: boolean;
  icon: IconName | null;
  iconColor?: string;
  left?: string | null;
  /** The share of the 24 hours left, or null before the message is seen. */
  share?: number | null;
}) {
  const soft = { color: mine ? colors.onMineSoft : colors.muted };
  return (
    <>
      <Text style={styles.text}>{text}</Text>
      <View style={styles.meta}>
        {left ? (
          <Text numberOfLines={1} style={[styles.time, soft]}>
            {left}
          </Text>
        ) : null}
        {/* No `flex` here: Android would then ignore this width and squeeze the time in short bubbles. */}
        <View style={styles.metaEnd}>
          <Text numberOfLines={1} style={[styles.time, soft]}>
            {clockTime(sentAt)}
          </Text>
          {icon ? <Icon name={icon} size={17} color={iconColor} /> : null}
        </View>
      </View>
      <View style={[styles.fuse, share === null && styles.unlit]}>
        <View style={[styles.fuseLeft, { width: `${(share ?? 0) * 100}%` }]} />
      </View>
    </>
  );
}

function OutgoingBubble({ item, onRetry }: { item: Outgoing; onRetry: () => void }) {
  return (
    <View style={styles.outgoing}>
      <Pressable
        accessibilityRole={item.failed ? 'button' : undefined}
        accessibilityLabel={`You. ${item.text}. ${item.failed ? 'Not sent. Tap to try again' : 'Sending'}`}
        disabled={!item.failed}
        onPress={onRetry}
        style={[styles.bubble, styles.mine]}
      >
        <BubbleContent
          text={item.text}
          sentAt={item.sentAt}
          mine
          icon={item.failed ? 'warning' : 'clock'}
        />
      </Pressable>
      {item.failed ? <Text style={styles.notSent}>Not sent. Tap to try again.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.raised,
  },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  names: { flex: 1 },
  name: { fontFamily: fonts.strong, fontSize: 18, color: colors.text },
  status: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  statusLive: { color: colors.copperText },
  list: { padding: 14, gap: 10 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  emptyTitle: { fontFamily: fonts.title, fontSize: 24, color: colors.text },
  emptyText: { fontFamily: fonts.body, fontSize: 16, color: colors.muted, textAlign: 'center' },
  bubble: {
    maxWidth: '82%',
    minWidth: 100,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 9,
    gap: 4,
    overflow: 'hidden',
  },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.mine, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.raised, borderBottomLeftRadius: 6 },
  text: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.text },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  metaEnd: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  time: { fontFamily: fonts.body, fontSize: 13 },
  fuse: { height: 3, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.35)', marginTop: 2 },
  unlit: { opacity: 0 },
  fuseLeft: { height: 3, borderRadius: 2, backgroundColor: colors.copper },
  outgoing: { gap: 4 },
  notSent: { alignSelf: 'flex-end', fontFamily: fonts.strong, fontSize: 14, color: colors.error },
  failed: { paddingHorizontal: 16, paddingVertical: 8, gap: 10 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12 },
  input: {
    flex: 1,
    minHeight: 52,
    maxHeight: 140,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 18,
    paddingVertical: 13,
    fontFamily: fonts.body,
    fontSize: 17,
    color: colors.text,
  },
  send: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.copper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.5 },
});
