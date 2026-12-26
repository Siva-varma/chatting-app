import { type ComponentRef, memo, type PropsWithChildren, useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { type Message } from '@/lib/api';
import { type Outgoing } from '@/lib/outbox';
import { fonts, themed, useColors } from '@/lib/theme';
import { clockTime, shareLeft, timeLeft } from '@/lib/time';

import { Icon, type IconName } from './icon';
import { Burst, Fuse, Glow, Pop } from './motion';

/** Where a bubble is in the window. */
export type Rect = { x: number; y: number; width: number; height: number };
/** Opens the menu of the message with this `clientId`, or goes straight to unsending it. */
export type OpenMenu = (clientId: string, rect: Rect, unsend?: boolean) => void;

/** The parts of a bubble that change with time. They change rarely, so most updates cost nothing. */
type Countdown = { left: string | null; share: number | null; lastHour: boolean };

export function countdown({ seenAt, expiresAt }: Message, now: number): Countdown {
  if (!seenAt) return { left: null, share: null, lastHour: false };
  return {
    left: `${timeLeft(expiresAt, now)} left`,
    share: Math.ceil(shareLeft(expiresAt, now) * 200) / 200,
    lastHour: Date.parse(expiresAt) - now < 60 * 60 * 1000,
  };
}

/** What a reply answers. `who` is missing when that message can't be shown. */
export type QuoteProps = { quoteWho?: string; quoteText?: string };

type Handlers = {
  onMenu: OpenMenu;
  onReply: (clientId: string) => void;
  /** Shows the message with this `clientId`. */
  onJump: (clientId: string) => void;
  /** Reports the message with this ID. */
  onReport: (id: string) => void;
};

/** Only simple values and handlers that stay the same, so a bubble is rarely drawn again. */
export const Bubble = memo(function Bubble({
  message,
  left,
  share,
  lastHour,
  quoteWho,
  quoteText,
  lifted,
  lit,
  onMenu,
  onReply,
  onJump,
  onReport,
}: {
  message: Message;
  /** Its copy is shown in the menu, in the same place. */
  lifted: boolean;
  /** Pointed out for a moment. */
  lit: boolean;
} & Countdown &
  QuoteProps &
  Handlers) {
  const styles = useStyles();
  const bubble = useRef<ComponentRef<typeof View>>(null);
  const { id, clientId, mine, seenAt, deliveredAt, replyTo } = message;
  const reactions = message.reactions ?? { mine: null, theirs: null };

  const openMenu = (unsend = false) =>
    bubble.current?.measureInWindow((x, y, width, height) =>
      onMenu(clientId, { x, y, width, height }, unsend),
    );
  const jump = replyTo && quoteWho ? () => onJump(replyTo) : undefined;

  const actions: AccessibilityActionInfo[] = [
    { name: 'react', label: 'React' },
    { name: 'reply', label: 'Reply' },
    ...(jump ? [{ name: 'original', label: 'Go to the original message' }] : []),
    mine ? { name: 'unsend', label: 'Unsend' } : { name: 'report', label: 'Report' },
  ];
  const onAction = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (nativeEvent.actionName === 'react') openMenu();
    else if (nativeEvent.actionName === 'reply') onReply(clientId);
    else if (nativeEvent.actionName === 'original') jump?.();
    else if (nativeEvent.actionName === 'unsend') openMenu(true);
    else if (nativeEvent.actionName === 'report') onReport(id);
  };

  const tick = seenAt ? 'Seen' : deliveredAt ? 'Delivered' : 'Sent';
  const label = [
    mine ? 'You' : 'Them',
    quoteText && (quoteWho ? `Replying to ${quoteWho}: ${quoteText}` : `A reply. ${quoteText}`),
    message.text,
    clockTime(message.sentAt),
    mine ? tick : null,
    left,
    reactions.mine && `You reacted ${reactions.mine}`,
    reactions.theirs && `They reacted ${reactions.theirs}`,
  ];
  return (
    <SwipeToReply clientId={clientId} onReply={onReply}>
      <Pressable
        ref={bubble}
        accessible
        accessibilityLabel={label.filter(Boolean).join('. ')}
        accessibilityActions={actions}
        onAccessibilityAction={onAction}
        onLongPress={() => openMenu()}
        delayLongPress={350}
        style={[styles.bubble, mine ? styles.mine : styles.theirs, lifted && styles.lifted]}
      >
        {quoteText ? (
          <Pressable
            // Screen readers have an action for this on the bubble.
            accessible={false}
            disabled={!jump}
            onPress={jump}
            onLongPress={() => openMenu()}
            delayLongPress={350}
          >
            <Quote who={quoteWho} text={quoteText} mine={mine} />
          </Pressable>
        ) : null}
        <SentContent message={message} left={left} share={share} lastHour={lastHour} />
        {lit ? <Glow /> : null}
      </Pressable>
      <Reactions mine={reactions.mine} theirs={reactions.theirs} onMine={mine} hidden={lifted} />
    </SwipeToReply>
  );
});

/** A message that is not sent yet. It keeps the shape it will have once it is. */
export const OutgoingBubble = memo(function OutgoingBubble({
  item,
  quoteWho,
  quoteText,
  lifted,
  onRetry,
  onMenu,
}: {
  item: Outgoing;
  lifted: boolean;
  onRetry: (item: Outgoing) => void;
  onMenu: OpenMenu;
} & QuoteProps) {
  const styles = useStyles();
  const bubble = useRef<ComponentRef<typeof View>>(null);
  const openMenu = () =>
    bubble.current?.measureInWindow((x, y, width, height) =>
      onMenu(item.clientId, { x, y, width, height }),
    );
  return (
    <View style={styles.outgoing}>
      <Pressable
        ref={bubble}
        accessibilityRole={item.failed ? 'button' : undefined}
        accessibilityLabel={`You. ${item.text}. ${item.failed ? 'Not sent. Tap to try again' : 'Sending'}`}
        accessibilityActions={item.failed ? DELETE_ACTION : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'delete') openMenu();
          else if (nativeEvent.actionName === 'activate') onRetry(item);
        }}
        disabled={!item.failed}
        onPress={() => onRetry(item)}
        onLongPress={openMenu}
        delayLongPress={350}
        style={[styles.bubble, styles.mine, lifted && styles.lifted]}
      >
        {quoteText ? <Quote who={quoteWho} text={quoteText} mine /> : null}
        <Content
          text={item.text}
          sentAt={item.sentAt}
          mine
          icon={item.failed ? 'warning' : 'clock'}
        />
      </Pressable>
      {item.failed ? <Text style={styles.notSent}>Not sent. Tap to try again.</Text> : null}
    </View>
  );
});

const DELETE_ACTION = [{ name: 'activate' }, { name: 'delete', label: 'Delete' }];

/** The message as the menu shows it: the same bubble, with long text cut short. */
export function BubbleCopy({
  message,
  outgoing,
  now,
  width,
  quoteWho,
  quoteText,
}: {
  message?: Message;
  outgoing?: Outgoing;
  now: number;
  width: number;
} & QuoteProps) {
  const styles = useStyles();
  const mine = message ? message.mine : true;
  return (
    <View
      style={[
        styles.bubble,
        mine ? styles.mine : styles.theirs,
        { minWidth: width, maxWidth: width + 4 },
      ]}
    >
      {quoteText ? <Quote who={quoteWho} text={quoteText} mine={mine} /> : null}
      {message ? <SentContent message={message} {...countdown(message, now)} lines={5} /> : null}
      {outgoing ? (
        <Content text={outgoing.text} sentAt={outgoing.sentAt} mine icon="warning" lines={5} />
      ) : null}
    </View>
  );
}

function SentContent({ message, ...rest }: { message: Message; lines?: number } & Countdown) {
  const colors = useColors();
  const { text, sentAt, mine, deliveredAt, seenAt } = message;
  return (
    <Content
      text={text}
      sentAt={sentAt}
      mine={mine}
      icon={mine ? (deliveredAt ? 'checks' : 'check') : null}
      iconColor={seenAt ? colors.seen : colors.onMineSoft}
      {...rest}
    />
  );
}

/** The same shape while sending, sent and seen, so a bubble never jumps when its state changes. */
function Content({
  text,
  sentAt,
  mine,
  icon,
  iconColor,
  lines,
  left = null,
  share = null,
  lastHour = false,
}: {
  text: string;
  sentAt: string;
  mine: boolean;
  icon: IconName | null;
  iconColor?: string;
  /** The most lines of text to show. */
  lines?: number;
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
      <Text numberOfLines={lines} style={styles.text}>
        {text}
      </Text>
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

function Quote({ who, text, mine }: { who?: string; text: string; mine: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.quote, { borderLeftColor: mine ? colors.onMineSoft : colors.accentText }]}>
      {who ? (
        <Text
          numberOfLines={1}
          style={[styles.quoteWho, { color: mine ? colors.onMineSoft : colors.accentText }]}
        >
          {who}
        </Text>
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.quoteText,
          !who && styles.quoteGone,
          { color: mine ? colors.onMineSoft : colors.muted },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

/** A small chip on the bottom edge of the bubble. A new reaction pops in with a few sparks. */
function Reactions({
  mine,
  theirs,
  onMine,
  hidden,
}: {
  mine: string | null;
  theirs: string | null;
  /** The bubble is one of your own, so the chip goes on its other side. */
  onMine: boolean;
  hidden: boolean;
}) {
  const styles = useStyles();
  const [last, setLast] = useState({ mine, theirs });
  const [added, setAdded] = useState(0);
  // Only for a change while it is on the screen, not when scrolling back to an old reaction.
  if (last.mine !== mine || last.theirs !== theirs) {
    setLast({ mine, theirs });
    if ((mine && mine !== last.mine) || (theirs && theirs !== last.theirs)) setAdded(added + 1);
  }
  if (!mine && !theirs) return null;
  const chip = (
    <View style={styles.chip}>
      {[theirs, mine].map((emoji, i) =>
        emoji ? (
          <Text key={i} maxFontSizeMultiplier={1.5} style={styles.chipEmoji}>
            {emoji}
          </Text>
        ) : null,
      )}
    </View>
  );
  return (
    // The bubble's own label already says all of this.
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        styles.chipPlace,
        onMine ? styles.chipLeft : styles.chipRight,
        hidden && styles.lifted,
      ]}
    >
      {added > 0 ? (
        <>
          <Burst key={added} count={9} reach={54} />
          <Pop when={added}>{chip}</Pop>
        </>
      ) : (
        chip
      )}
    </View>
  );
}

/** How far to swipe before letting go replies. */
const REPLY_AT = 56;

/** Follows a swipe to the right, and leaves scrolling up and down to the list. */
function SwipeToReply({
  clientId,
  onReply,
  children,
}: PropsWithChildren<{ clientId: string; onReply: (clientId: string) => void }>) {
  const styles = useStyles();
  const colors = useColors();
  const pulled = useSharedValue(0);
  const swipe = usePanGesture({
    activeOffsetX: 16,
    failOffsetX: -12,
    failOffsetY: [-10, 10],
    onUpdate: ({ translationX }) => {
      'worklet';
      const x = Math.max(0, translationX - 16);
      // It gets heavy once it is far enough.
      pulled.set(Math.min(x, REPLY_AT) + Math.max(0, x - REPLY_AT) * 0.15);
    },
    onDeactivate: ({ canceled }) => {
      'worklet';
      if (!canceled && pulled.get() >= REPLY_AT) scheduleOnRN(onReply, clientId);
    },
    onFinalize: () => {
      'worklet';
      pulled.set(withSpring(0, { damping: 16, stiffness: 220, mass: 0.8 }));
    },
  });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: pulled.get() }] }));
  const hint = useAnimatedStyle(() => {
    const share = Math.min(1, Math.max(0, pulled.get() / REPLY_AT));
    return { opacity: share, transform: [{ scale: share < 1 ? 0.5 + share * 0.35 : 1.1 }] };
  });
  return (
    <GestureDetector gesture={swipe} touchAction="pan-y">
      <Animated.View style={row}>
        <Animated.View pointerEvents="none" style={[styles.replyHint, hint]}>
          <Icon name="reply" size={20} color={colors.accentText} />
        </Animated.View>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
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
    lifted: { opacity: 0 },
    text: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.text },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    metaEnd: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
    time: { fontFamily: fonts.body, fontSize: 13 },
    quote: {
      minHeight: 48,
      justifyContent: 'center',
      borderLeftWidth: 3,
      borderRadius: 3,
      paddingLeft: 10,
      marginBottom: 2,
    },
    quoteWho: { fontFamily: fonts.strong, fontSize: 14, lineHeight: 20 },
    quoteText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
    quoteGone: { fontStyle: 'italic' },
    chipPlace: { marginTop: -7, zIndex: 1 },
    chipLeft: { alignSelf: 'flex-start', marginLeft: 8 },
    chipRight: { alignSelf: 'flex-end', marginRight: 8 },
    chip: {
      flexDirection: 'row',
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: colors.background,
      backgroundColor: colors.raised,
    },
    chipEmoji: { fontSize: 15, lineHeight: 21, color: colors.text },
    replyHint: {
      position: 'absolute',
      left: -48,
      top: 0,
      bottom: 0,
      width: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    outgoing: { gap: 4 },
    notSent: { alignSelf: 'flex-end', fontFamily: fonts.strong, fontSize: 14, color: colors.error },
  }),
);
