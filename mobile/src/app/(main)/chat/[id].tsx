import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListViewToken,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import {
  Bubble,
  BubbleCopy,
  countdown,
  type OpenMenu,
  OutgoingBubble,
  type QuoteProps,
  type Rect,
} from '@/components/message-bubble';
import { MessageMenu } from '@/components/message-menu';
import {
  Burst,
  Embers,
  Launch,
  MessageMotion,
  Press,
  RiseIn,
  TypingBubble,
} from '@/components/motion';
import { Avatar, Body, Button, ErrorText, IconButton, Screen, Title } from '@/components/ui';
import { type Message, serverNow } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useInbox } from '@/lib/inbox';
import { sendTyping } from '@/lib/live';
import { useLock } from '@/lib/lock';
import { useMessages } from '@/lib/messages';
import { discard, type Outgoing, resend, send } from '@/lib/outbox';
import { fonts, themed, useColors } from '@/lib/theme';
import { lastSeen, useNow } from '@/lib/time';

const GAP = 10;
/**
 * How long a message stays after its time is up, to burn away on the screen. A little longer than
 * `useNow` waits between updates, so the moment is never missed.
 */
const BURN_WINDOW_MS = 10_500;
const LIT_MS = 1400;
const NOTICE_MS = 5000;

type Item = { key: string; message: Message } | { key: string; outgoing: Outgoing };

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function ChatScreen() {
  const styles = useStyles();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { chats, typing, problem } = useInbox();
  const chat = chats?.find((c) => c.id === id && c.status === 'chatting');
  const { username, displayName = 'them' } = chats?.find((c) => c.id === id)?.with ?? {};
  const {
    messages,
    outgoing,
    failed,
    chatGone,
    removed,
    burned,
    complete,
    load,
    loadMore,
    seen,
    react,
    unsend,
  } = useMessages(id);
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
  /** The `clientId` of the message being answered. */
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ key: string; rect: Rect; unsend: boolean } | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const screen = useRef<ComponentRef<typeof View>>(null);
  const list = useRef<FlatList<Item>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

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

  const byKey = useMemo(() => new Map(messages?.map((m) => [m.clientId, m])), [messages]);
  /** The message with this `clientId`, if it is loaded and hasn't burned away. */
  const find = useCallback(
    (key: string | null | undefined) => {
      const message = key ? byKey.get(key) : undefined;
      const there = message && !removed.has(message.id) && Date.parse(message.expiresAt) > now;
      return there ? message : undefined;
    },
    [byKey, removed, now],
  );

  /** The line above a reply. It is only ever looked up here: the text isn't stored or sent. */
  const quote = useCallback(
    (key: string | null | undefined): QuoteProps => {
      if (!key) return {};
      const original = find(key);
      if (original) {
        return {
          quoteWho: original.mine ? 'You' : displayName,
          quoteText: oneLine(original.text),
        };
      }
      const gone = complete || burned.has(key) || byKey.has(key);
      return { quoteText: gone ? 'Message burned away' : 'Earlier message' };
    },
    [find, displayName, complete, burned, byKey],
  );

  const answered = find(replyTo);
  const chosen = menu ? find(menu.key) : undefined;
  const unsent = menu ? outgoing.find((o) => o.clientId === menu.key && o.failed) : undefined;
  // The message was unsent or burned away meanwhile.
  if (replyTo && !answered) setReplyTo(null);
  if (menu && !chosen && !unsent) setMenu(null);

  // This is what "seen" means: really on the screen, with the app open and unlocked.
  useEffect(() => {
    if (!focused || !visible) return;
    const ids = (messages ?? [])
      .filter(
        (m) =>
          !m.mine &&
          !m.seenAt &&
          onScreen.has(m.clientId) &&
          !removed.has(m.id) &&
          !reporting.current.has(m.id),
      )
      .map((m) => m.id);
    if (ids.length === 0) return;
    for (const messageId of ids) reporting.current.add(messageId);
    // On failure they become unreported again, and `now` changing retries within seconds.
    seen(ids)
      .catch(() => undefined)
      .finally(() => ids.forEach((messageId) => reporting.current.delete(messageId)));
  }, [messages, removed, onScreen, focused, visible, seen, now]);

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    setOnScreen(new Set(viewableItems.map((token) => (token.item as Item).key)));
  }, []);

  useEffect(() => {
    if (!lit) return;
    const timer = setTimeout(() => setLit(null), LIT_MS);
    return () => clearTimeout(timer);
  }, [lit]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const openMenu = useCallback<OpenMenu>((key, rect, startWithUnsend = false) => {
    Keyboard.dismiss();
    screen.current?.measureInWindow((x, y) =>
      setMenu({ key, rect: { ...rect, x: rect.x - x, y: rect.y - y }, unsend: startWithUnsend }),
    );
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const startReply = useCallback((key: string) => {
    setMenu(null);
    setReplyTo(key);
    // After the menu is gone, which would otherwise take the keyboard with it.
    setTimeout(() => input.current?.focus(), 60);
  }, []);
  const reportMessage = useCallback(
    (messageId: string) => {
      setMenu(null);
      if (!username) return;
      router.push({ pathname: '/report', params: { username, messageIds: messageId } });
    },
    [username],
  );
  const deleteUnsent = (key: string) => {
    setMenu(null);
    discard(id, key);
  };
  const retry = useCallback((item: Outgoing) => resend(id, item), [id]);

  // Read when needed, so that new messages don't give every bubble a new handler.
  const latestItems = useRef(items);
  useEffect(() => {
    latestItems.current = items;
  }, [items]);
  const jumpTries = useRef(0);
  const jumpTo = useCallback((key: string) => {
    const index = latestItems.current.findIndex((item) => item.key === key);
    if (index < 0) return;
    jumpTries.current = 0;
    list.current?.scrollToIndex({ index, viewPosition: 0.5 });
    setLit(key);
  }, []);
  // Rows that were never drawn have no known place yet, so go near, let them draw and try again.
  const onJumpFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      if (++jumpTries.current > 8) return;
      const key = latestItems.current[index]?.key;
      setLit(null);
      list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
      setTimeout(() => {
        const now = latestItems.current.findIndex((item) => item.key === key);
        if (!key || now < 0) return;
        list.current?.scrollToIndex({ index: now, viewPosition: 0.5 });
        setLit(key);
      }, 120);
    },
    [],
  );

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      const mine = 'outgoing' in item || item.message.mine;
      const sentAt = 'outgoing' in item ? item.outgoing.sentAt : item.message.sentAt;
      const burning =
        'message' in item &&
        (removed.has(item.message.id) || Date.parse(item.message.expiresAt) <= now);
      const lifted = menu?.key === item.key;
      const bubble =
        'message' in item ? (
          <Bubble
            message={item.message}
            {...countdown(item.message, now)}
            {...quote(item.message.replyTo)}
            lifted={lifted}
            lit={lit === item.key}
            onMenu={openMenu}
            onReply={startReply}
            onJump={jumpTo}
            onReport={reportMessage}
          />
        ) : (
          <OutgoingBubble
            item={item.outgoing}
            {...quote(item.outgoing.replyTo)}
            lifted={lifted}
            onRetry={retry}
            onMenu={openMenu}
          />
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
    [
      now,
      openedAt,
      removed,
      menu?.key,
      lit,
      quote,
      openMenu,
      startReply,
      jumpTo,
      reportMessage,
      retry,
    ],
  );

  // When the list couldn't be loaded, it may be too old to know about this chat.
  if (chatGone || (chats && !chat && !problem)) {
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
    send(id, text.trim(), answered?.clientId);
    setText('');
    setReplyTo(null);
    setLaunches((count) => count + 1);
    lastTyping.current = 0;
  };

  const setMyReaction = (messageId: string, emoji: string | null) => {
    setMenu(null);
    setNotice('');
    react(messageId, emoji).catch((error: unknown) =>
      setNotice(errorMessage(error, 'Your reaction wasn’t saved. Please try again.')),
    );
  };

  return (
    <GestureHandlerRootView style={styles.screen}>
      <SafeAreaView ref={screen} style={styles.screen}>
        <KeyboardAvoidingView
          style={styles.screen}
          behavior="padding"
          importantForAccessibility={menu ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={menu !== null}
        >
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
              ref={list}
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
              onScrollToIndexFailed={onJumpFailed}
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

          {notice ? (
            <View style={styles.notice}>
              <ErrorText>{notice}</ErrorText>
            </View>
          ) : null}
          {answered ? (
            <ReplyBar
              key={answered.clientId}
              who={answered.mine ? 'yourself' : displayName}
              text={oneLine(answered.text)}
              onCancel={() => setReplyTo(null)}
            />
          ) : null}

          <View style={styles.composer}>
            <TextInput
              ref={input}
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

        {menu && (chosen || unsent) ? (
          <MessageMenu
            key={menu.key}
            rect={menu.rect}
            mine={chosen?.mine ?? true}
            reaction={chosen?.reactions?.mine}
            onReact={chosen && ((emoji) => setMyReaction(chosen.id, emoji))}
            onReply={chosen && (() => startReply(chosen.clientId))}
            onReport={chosen && !chosen.mine ? () => reportMessage(chosen.id) : undefined}
            onDelete={unsent && (() => deleteUnsent(unsent.clientId))}
            unsend={
              chosen?.mine
                ? { seen: chosen.seenAt !== null, run: () => unsend(chosen.id) }
                : undefined
            }
            startWithUnsend={menu.unsend}
            onClose={closeMenu}
          >
            <BubbleCopy
              message={chosen}
              outgoing={unsent}
              {...quote((chosen ?? unsent)?.replyTo)}
              now={now}
              width={menu.rect.width}
            />
          </MessageMenu>
        ) : null}
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}

// A message counts once most of it has been on screen for a moment, not while scrolling past.
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 300 };
// Constants, because a new object each time would draw the whole list again on every key press.
const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160);

function ReplyBar({ who, text, onCancel }: { who: string; text: string; onCancel: () => void }) {
  const styles = useStyles();
  return (
    <RiseIn style={styles.replyBar}>
      <View
        accessible
        accessibilityLabel={`Replying to ${who}: ${text}`}
        accessibilityLiveRegion="polite"
        style={styles.replyText}
      >
        <Text numberOfLines={1} style={styles.replyWho}>
          Replying to {who}
        </Text>
        <Text numberOfLines={1} style={styles.replyPreview}>
          {text}
        </Text>
      </View>
      <IconButton icon="close" label="Cancel reply" onPress={onCancel} />
    </RiseIn>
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
    replyBar: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: 12,
      marginTop: 6,
      paddingLeft: 14,
      borderRadius: 16,
      backgroundColor: colors.card,
    },
    replyText: {
      flex: 1,
      marginVertical: 8,
      paddingLeft: 10,
      borderLeftWidth: 3,
      borderLeftColor: colors.accentText,
    },
    replyWho: { fontFamily: fonts.strong, fontSize: 14, lineHeight: 20, color: colors.accentText },
    replyPreview: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.muted },
    notice: { paddingHorizontal: 16, paddingTop: 8 },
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
