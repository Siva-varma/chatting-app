import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/lib/errors';
import { fonts, themed, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import type { Rect } from './message-bubble';
import { Pop, Press } from './motion';
import { Body, Button, ErrorText } from './ui';

/** The heart needs its second character: without it, it is a text symbol rather than an emoji. */
const QUICK = [
  ['\u2764\uFE0F', 'heart'],
  ['😂', 'laughing'],
  ['😮', 'surprised'],
  ['😢', 'sad'],
  ['🔥', 'fire'],
  ['👍', 'thumbs up'],
] as const;

const EDGE = 10;

/**
 * What can be done with one message, around a copy of it (`children`) in the place it has in the
 * list. It covers the screen itself rather than being a separate window, so the block on
 * screenshots and the app lock also count for it.
 */
export function MessageMenu({
  rect,
  mine,
  reaction,
  onReact,
  onReply,
  onReport,
  onDelete,
  unsend,
  startWithUnsend,
  onClose,
  children,
}: {
  /** Where the bubble is, measured from this menu's own top left corner. */
  rect: Rect;
  mine: boolean;
  /** My reaction now. */
  reaction?: string | null;
  /** Null takes the reaction away. Left out when the message can't have reactions. */
  onReact?: (emoji: string | null) => void;
  // Only what is given is offered.
  onReply?: () => void;
  onReport?: () => void;
  onDelete?: () => void;
  /** For my own messages. It asks first, and throws if it fails. */
  unsend?: { seen: boolean; run: () => Promise<void> };
  startWithUnsend: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState(startWithUnsend);
  const [screen, setScreen] = useState({ width: 0, height: 0 });
  const [height, setHeight] = useState(0);
  /** How far down the copy is in the menu. */
  const [copyAt, setCopyAt] = useState<number | null>(null);
  const card = useRef<ComponentRef<typeof View>>(null);

  const top = insets.top + EDGE;
  const room = screen.height - top - insets.bottom - EDGE;
  const ready = screen.height > 0 && height > 0 && copyAt !== null;
  const wanted = rect.y - (copyAt ?? 0);
  // Over the bubble, or as near as fits on the screen.
  const y = Math.max(top, Math.min(wanted, top + room - height));

  const shift = useSharedValue(0);
  const open = useSharedValue(0);
  useEffect(() => {
    if (!ready) return;
    shift.set(wanted - y);
    shift.set(withSpring(0, { damping: 18, stiffness: 210, mass: 0.8 }));
    open.set(withTiming(1, { duration: 160 }));
    if (card.current) AccessibilityInfo.sendAccessibilityEvent(card.current, 'focus');
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  const veil = useAnimatedStyle(() => ({ opacity: open.get() * 0.82 }));
  const place = useAnimatedStyle(() => ({ transform: [{ translateY: shift.get() }] }));
  const fade = useAnimatedStyle(() => ({ opacity: open.get() }));

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const side = mine ? styles.right : styles.left;
  return (
    <View
      accessibilityViewIsModal
      onLayout={({ nativeEvent }) => setScreen(nativeEvent.layout)}
      style={StyleSheet.absoluteFill}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.veil, veil]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
        overScrollMode="never"
        style={[styles.scroll, { top: y, maxHeight: Math.max(0, room) }, !ready && styles.waiting]}
        onContentSizeChange={(_, contentHeight) => setHeight(contentHeight)}
      >
        <Pressable accessible={false} onPress={onClose}>
          <Animated.View style={[styles.column, place]}>
            {onReact && !asking ? (
              <Animated.View style={[styles.emojis, side, fade]}>
                {QUICK.map(([emoji, name], i) => {
                  const chosen = reaction === emoji;
                  return (
                    <Pop key={emoji} order={i + 1}>
                      <Press
                        accessibilityRole="button"
                        accessibilityLabel={
                          chosen ? `Remove your ${name} reaction` : `React with ${name}`
                        }
                        accessibilityState={{ selected: chosen }}
                        onPress={() => onReact(chosen ? null : emoji)}
                        squash={0.75}
                        style={[styles.emoji, chosen && styles.chosen]}
                      >
                        <Text allowFontScaling={false} style={styles.emojiText}>
                          {emoji}
                        </Text>
                      </Press>
                    </Pop>
                  );
                })}
              </Animated.View>
            ) : null}
            <View
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              pointerEvents="none"
              onLayout={({ nativeEvent }) => setCopyAt(nativeEvent.layout.y)}
              style={
                mine
                  ? [side, { marginRight: screen.width - rect.x - rect.width - EDGE }]
                  : [side, { marginLeft: rect.x - EDGE }]
              }
            >
              {children}
            </View>
            <Animated.View ref={card} style={[styles.card, side, fade]}>
              {asking && unsend ? (
                <Unsend {...unsend} onCancel={onClose} />
              ) : (
                <>
                  <Action icon="reply" label="Reply" onPress={onReply} />
                  <Action icon="flag" label="Report" onPress={onReport} />
                  <Action icon="trash" label="Delete" danger onPress={onDelete} />
                  <Action
                    icon="flame"
                    label="Unsend"
                    danger
                    onPress={unsend && (() => setAsking(true))}
                  />
                </>
              )}
            </Animated.View>
          </Animated.View>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Action({
  icon,
  label,
  danger = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  danger?: boolean;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  if (!onPress) return null;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      squash={0.96}
      style={styles.action}
    >
      <Icon name={icon} size={22} color={danger ? colors.error : colors.text} />
      <Text style={[styles.actionText, danger && styles.danger]}>{label}</Text>
    </Press>
  );
}

function Unsend({
  seen,
  run,
  onCancel,
}: {
  seen: boolean;
  run: () => Promise<void>;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try {
      // The menu closes by itself once the message is gone.
      await run();
    } catch (e) {
      setError(errorMessage(e, 'It wasn’t unsent. Please try again.'));
      setBusy(false);
    }
  }
  return (
    <View style={styles.ask}>
      <Text accessibilityRole="header" style={styles.askTitle}>
        Unsend for both of you?
      </Text>
      <Body small>
        {seen
          ? 'It’s been seen, so they may have read it already. It burns away on both phones.'
          : 'It doesn’t look like they’ve seen it yet. It burns away on both phones.'}
      </Body>
      <ErrorText>{error}</ErrorText>
      <Button label="Unsend" kind="danger" onPress={() => void go()} busy={busy} />
      <Button label="Cancel" kind="secondary" onPress={onCancel} />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    veil: { backgroundColor: colors.background },
    scroll: { position: 'absolute', left: 0, right: 0 },
    waiting: { opacity: 0 },
    column: { paddingHorizontal: EDGE, paddingVertical: 8, gap: 8 },
    left: { alignSelf: 'flex-start' },
    right: { alignSelf: 'flex-end' },
    emojis: {
      flexDirection: 'row',
      padding: 4,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    emoji: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chosen: { backgroundColor: colors.mine, borderWidth: 2, borderColor: colors.accent },
    emojiText: { fontSize: 27, lineHeight: 34, color: colors.text },
    card: {
      minWidth: 200,
      maxWidth: 340,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: 'hidden',
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 52,
      paddingHorizontal: 18,
      paddingVertical: 8,
    },
    actionText: { flexShrink: 1, fontFamily: fonts.strong, fontSize: 16, color: colors.text },
    danger: { color: colors.error },
    ask: { padding: 18, gap: 10 },
    askTitle: { fontFamily: fonts.titleBold, fontSize: 20, lineHeight: 26, color: colors.text },
  }),
);
