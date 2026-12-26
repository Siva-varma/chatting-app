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
import {
  Burst,
  Embers,
  Fuse,
  Launch,
  MessageMotion,
  Press,
  TypingBubble,
} from '@/components/motion';
import { Avatar, Body, Button, ErrorText, IconButton, Screen, Title } from '@/components/ui';
import { type Message, serverNow } from '@/lib/api';
import { useInbox } from '@/lib/inbox';
import { sendTyping } from '@/lib/live';
import { useLock } from '@/lib/lock';
import { useMessages } from '@/lib/messages';
import { type Outgoing, resend, send } from '@/lib/outbox';
import { fonts, themed, useColors } from '@/lib/theme';
import { clockTime, lastSeen, shareLeft, timeLeft, useNow } from '@/lib/time';

const GAP = 10;
/**
 * How long a message stays after its time is up, to burn away on the screen. A little longer than
 * `useNow` waits between updates, so the moment is never missed.
 */
const BURN_WINDOW_MS = 10_500;

type Item = { key: string; message: Message } | { key: string; outgoing: Outgoing };

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function ChatScreen() {
  const styles = useStyles();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { chats, typing, problem } = useInbox();
  const chat = chats?.find((c) => c.id === id && c.status === 'chatting');
  const username = useMemo(() => chats?.find((c) => c.id === id)?.with.username, [chats, id]);
  const { messages, outgoing, failed, gone, load, loadMore, seen } = useMessages(id);
  const now = useNow();
  // Only messages from after this moment fly in, not the ones that were already here.
  const [openedAt] = useState(serverNow);
  const [launches, setLaunches] = useState(0);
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
        .filter((message) => Date.parse(message.expiresAt) > now - BURN_WINDOW_MS)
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
      .filter(
        (m) => !m.mine && !m.seenAt && onScreen.has(m.clientId) && !reporting.current.has(m.id),
      )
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
    ({ item }: { item: Item }) => {
      const mine = 'outgoing' in item || item.message.mine;
      const sentAt = 'outgoing' in item ? item.outgoing.sentAt : item.message.sentAt;
      const burning = 'message' in item && Date.parse(item.message.expiresAt) <= now;
      const bubble =
        'message' in item ? (
          <Bubble
            message={item.message}
            {...countdown(item.message, now)}
            reportTo={item.message.mine ? undefined : username}
          />
        ) : (
          <OutgoingBubble item={item.outgoing} onRetry={() => resend(id, item.outgoing)} />
        );
      return (
        <MessageMotion
          id={item.key}
          sentAt={sentAt}
          since={openedAt}
          mine={mine}
          burning={burning}
          gap={GAP}
        >
          {bubble}
        </MessageMotion>
      );
    },
    [now, username, id, openedAt],
  );

  // When the list couldn't be loaded, it may be too old to know about this chat.
  if (gone || (chats && !chat && !problem)) {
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
    send(id, text.trim());
    setText('');
    setLaunches((count) => count + 1);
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
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={VIEWABILITY}
            maintainVisibleContentPosition={KEEP_PLACE}
            windowSize={9}
          />
        ) : (
          <View style={styles.middle}>
            {messages ? (
              <>
                <Embers height={560} />
                <Text style={styles.emptyTitle}>All burned away</Text>
                <Text style={styles.emptyText}>
                  Say something new. It lasts 24 hours after it’s seen.
                </Text>
              </>
            ) : failed ? null : (
              <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />
            )}
          </View>
        )}

        {failed ? (
          <View style={styles.failed}>
            <ErrorText>Couldn’t load messages.</ErrorText>
            <Button label="Try again" kind="secondary" onPress={() => void load()} />
          </View>
        ) : null}

        {isTyping ? <TypingBubble /> : null}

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
            selectionColor={colors.accent}
            multiline
            maxLength={2000}
            style={styles.input}
          />
          <Press
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !text.trim() }}
            disabled={!text.trim()}
            onPress={submit}
            squash={0.8}
            style={styles.send}
          >
            {launches > 0 ? <Burst key={launches} /> : null}
            <View style={[styles.sendDisc, !text.trim() && styles.dimmed]}>
              <Launch count={launches}>
                <Icon name="send" color={colors.onAccent} />
              </Launch>
            </View>
          </Press>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// A message counts once most of it has been on screen for a moment, not while scrolling past.
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 300 };
// Constants, because a new object each time would draw the whole list again on every key press.
const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };

/** The parts of a bubble that change with time. They change rarely, so most updates cost nothing. */
function countdown({ seenAt, expiresAt }: Message, now: number) {
  if (!seenAt) return { left: null, share: null, lastHour: false };
  return {
    left: `${timeLeft(expiresAt, now)} left`,
    share: Math.ceil(shareLeft(expiresAt, now) * 200) / 200,
    lastHour: Date.parse(expiresAt) - now < 60 * 60 * 1000,
  };
}

const REPORT_ACTION = [{ name: 'longpress', label: 'Report' }];

const Bubble = memo(function Bubble({
  message,
  left,
  share,
  lastHour,
  reportTo,
}: {
  message: Message;
  /** The username of the sender, who can then be reported with a long press. */
  reportTo?: string;
} & ReturnType<typeof countdown>) {
  const styles = useStyles();
  const colors = useColors();
  const { mine, seenAt, deliveredAt } = message;
  const onLongPress = reportTo
    ? () =>
        router.push({
          pathname: '/report',
          params: { username: reportTo, messageIds: message.id },
        })
    : undefined;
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
      accessibilityActions={onLongPress && REPORT_ACTION}
      onAccessibilityAction={onLongPress}
      onLongPress={onLongPress}
      style={[styles.bubble, mine ? styles.mine : styles.theirs]}
    >
      <BubbleContent
        text={message.text}
        sentAt={message.sentAt}
        mine={mine}
        icon={mine ? (deliveredAt ? 'checks' : 'check') : null}
        iconColor={seenAt ? colors.seen : colors.onMineSoft}
        left={left}
        share={share}
        lastHour={lastHour}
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
  iconColor,
  left = null,
  share = null,
  lastHour = false,
}: {
  text: string;
  sentAt: string;
  mine: boolean;
  icon: IconName | null;
  iconColor?: string;
  left?: string | null;
  /** The share of the 24 hours left, or null before the message is seen. */
  share?: number | null;
  lastHour?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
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
          {icon ? <Icon name={icon} size={17} color={iconColor ?? colors.onMineSoft} /> : null}
        </View>
      </View>
      <Fuse share={share} lastHour={lastHour} />
    </>
  );
}

function OutgoingBubble({ item, onRetry }: { item: Outgoing; onRetry: () => void }) {
  const styles = useStyles();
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

const useStyles = themed((colors) =>
  StyleSheet.create({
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
    statusLive: { color: colors.accentText },
    list: { padding: 14, gap: GAP },
    middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
    emptyTitle: { fontFamily: fonts.title, fontSize: 24, color: colors.text },
    emptyText: { fontFamily: fonts.body, fontSize: 16, color: colors.muted, textAlign: 'center' },
    bubble: {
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
    send: { width: 52, height: 52 },
    sendDisc: {
      flex: 1,
      overflow: 'hidden',
      borderRadius: 26,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dimmed: { opacity: 0.5 },
  }),
);
