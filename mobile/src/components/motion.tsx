import { useIsFocused } from 'expo-router';
import { type PropsWithChildren, useEffect, useState } from 'react';
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { themed, useColors } from '@/lib/theme';

// Everything here is decoration. When the phone asks for less motion, Reanimated jumps straight to
// the end of each animation, and the embers are left out.

// `mass` is always given: Reanimated's own default is heavy, and wobbles for seconds.
const BOUNCY = { damping: 11, stiffness: 190, mass: 0.8 };
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A button that squashes under the finger and springs back. */
export function Press({
  style,
  squash = 0.94,
  onPressIn,
  onPressOut,
  ...props
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; squash?: number }) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <AnimatedPressable
      onPressIn={(event) => {
        scale.set(withTiming(squash, { duration: 90 }));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(withSpring(1, BOUNCY));
        onPressOut?.(event);
      }}
      style={[style, animated]}
      {...props}
    />
  );
}

/** Slides up into place when it first shows. A higher `order` starts a little later. */
export function RiseIn({
  order = 0,
  style,
  children,
}: PropsWithChildren<{ order?: number; style?: StyleProp<ViewStyle> }>) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(
      withDelay(Math.min(order, 8) * 70, withSpring(1, { damping: 15, stiffness: 140, mass: 1 })),
    );
    // Only when it first shows: a row that later moves in its list must not play again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const animated = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.get() * 1.4),
    transform: [{ translateY: (1 - progress.get()) * 46 }, { scale: 0.92 + progress.get() * 0.08 }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** Bursts out from nothing, and again each time `when` changes. A higher `order` starts later. */
export function Pop({
  when,
  order = 0,
  style,
  children,
}: PropsWithChildren<{
  when?: string | number;
  order?: number;
  style?: StyleProp<ViewStyle>;
}>) {
  const scale = useSharedValue(0);
  useEffect(() => {
    scale.set(
      withSequence(
        withTiming(order > 0 ? 0 : 0.2, { duration: 0 }),
        withDelay(order * 28, withSpring(1, { damping: 8, stiffness: 220, mass: 1 })),
      ),
    );
  }, [when, order, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** Hops and wiggles each time `active` turns on. */
export function Hop({ active, children }: PropsWithChildren<{ active: boolean }>) {
  const jump = useSharedValue(0);
  useEffect(() => {
    if (active) {
      jump.set(
        withSequence(
          withTiming(1, { duration: 130 }),
          withSpring(0, { damping: 6, stiffness: 210, mass: 1 }),
        ),
      );
    }
  }, [active, jump]);
  const animated = useAnimatedStyle(() => ({
    transform: [
      { translateY: jump.get() * -9 },
      { rotate: `${jump.get() * -14}deg` },
      { scale: 1 + jump.get() * 0.18 },
    ],
  }));
  return <Animated.View style={animated}>{children}</Animated.View>;
}

/** Three rings that spread out, for someone who is online. It stops, to spare the battery. */
export function Pulse({ size }: { size: number }) {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }), 3));
  }, [progress]);
  const animated = useAnimatedStyle(() => ({
    opacity: 0.8 * (1 - progress.get()),
    transform: [{ scale: 1 + progress.get() * 1.8 }],
  }));
  if (reducedMotion) return null;
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: size / 2, backgroundColor: colors.accentText },
        animated,
      ]}
    />
  );
}

type Ember = {
  x: number;
  y: number;
  size: number;
  time: number;
  wait: number;
  sway: number;
  hue: number;
};

const between = (low: number, high: number) => low + Math.random() * (high - low);

function makeEmbers(count: number): Ember[] {
  return Array.from({ length: count }, (_, i) => ({
    // Spread evenly with a little chance, so they never all start on one side.
    x: ((i + Math.random()) / count) * 100,
    y: Math.random(),
    size: between(3, 9),
    time: between(3800, 7600),
    wait: between(0, 1800),
    sway: between(-26, 26),
    hue: i % 3,
  }));
}

/** Embers that keep rising behind the content of an open screen. */
export function Embers({ count = 16, height = 420 }: { count?: number; height?: number }) {
  const [embers] = useState(() => makeEmbers(count));
  const reducedMotion = useReducedMotion();
  // Nothing should keep moving, and using the battery, on a screen nobody sees.
  const focused = useIsFocused();
  if (reducedMotion || !focused) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {embers.map((ember, i) => (
        <RisingEmber key={i} ember={ember} height={height} />
      ))}
    </View>
  );
}

function useEmberColor(hue: number): string {
  const colors = useColors();
  return [colors.accent, colors.accentText, colors.mine][hue] ?? colors.accent;
}

function RisingEmber({ ember, height }: { ember: Ember; height: number }) {
  const color = useEmberColor(ember.hue);
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(
      withDelay(
        ember.wait,
        withRepeat(withTiming(1, { duration: ember.time, easing: Easing.linear }), -1),
      ),
    );
  }, [ember, progress]);
  const animated = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.12, 0.65, 1], [0, 0.95, 0.7, 0]),
      transform: [
        { translateY: -p * height },
        { translateX: Math.sin(p * 7) * ember.sway },
        { scale: 1 - p * 0.6 },
      ],
    };
  });
  return (
    <Animated.View style={[dot(ember.size, color), { left: `${ember.x}%`, bottom: 0 }, animated]} />
  );
}

/** One burst of sparks from the middle of its parent. Change its `key` to fire it again. */
export function Burst({ count = 14, reach = 92 }: { count?: number; reach?: number }) {
  const [embers] = useState(() => makeEmbers(count));
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(1, { duration: 720, easing: Easing.out(Easing.cubic) }));
  }, [progress]);
  if (reducedMotion) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, layout.middle]}>
      {embers.map((ember, i) => (
        <Spark
          key={i}
          ember={ember}
          progress={progress}
          // A fan that opens upwards and to both sides.
          angle={Math.PI * (1.02 + (0.96 * i) / (count - 1))}
          reach={reach * (0.5 + ember.y * 0.5)}
        />
      ))}
    </View>
  );
}

function Spark({
  ember,
  progress,
  angle,
  reach,
}: {
  ember: Ember;
  progress: SharedValue<number>;
  angle: number;
  reach: number;
}) {
  // Not the colour of `mine`: it would not show against the page in the light theme.
  const color = useEmberColor(ember.hue % 2);
  const animated = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.05, 0.6, 1], [0, 1, 0.9, 0]),
      transform: [
        { translateX: Math.cos(angle) * reach * p },
        { translateY: Math.sin(angle) * reach * p + 26 * p * p },
        { scale: 1.2 - p },
      ],
    };
  });
  return <Animated.View style={[dot(ember.size, color), animated]} />;
}

/** Lights up its parent for a moment, to point it out. */
export function Glow() {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const light = useSharedValue(0.5);
  useEffect(() => {
    light.set(withDelay(350, withTiming(0, { duration: 1000, easing: Easing.out(Easing.quad) })));
  }, [light]);
  const animated = useAnimatedStyle(() => ({ opacity: light.get() }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: colors.accent },
        // Without motion it is simply lit until the parent takes it away.
        reducedMotion ? layout.lit : animated,
      ]}
    />
  );
}

/** Messages that already flew in, so scrolling back to them does not play it again. */
const flown = new Set<string>();
const BURN_MS = 950;

/**
 * How a message moves: it flies in if it was sent after `since`, and when `burning` turns on it
 * glows, breaks into embers and closes the space it took.
 */
export function MessageMotion({
  id,
  sentAt,
  since,
  mine,
  burning = false,
  gap,
  children,
}: PropsWithChildren<{
  id: string;
  sentAt: string;
  since: number;
  mine: boolean;
  burning?: boolean;
  /** The space between messages, which closes too. */
  gap: number;
}>) {
  const [fresh] = useState(() => Date.parse(sentAt) >= since && !flown.has(id));
  const [height, setHeight] = useState(0);
  const [width, setWidth] = useState(0);
  const arrive = useSharedValue(fresh ? 0 : 1);
  const burn = useSharedValue(0);
  const close = useSharedValue(0);

  useEffect(() => {
    if (!fresh) return;
    flown.add(id);
    arrive.set(withSpring(1, { damping: 12, stiffness: 170, mass: 0.9 }));
  }, [fresh, id, arrive]);

  useEffect(() => {
    if (!burning) return;
    burn.set(withTiming(1, { duration: BURN_MS, easing: Easing.inOut(Easing.quad) }));
    close.set(withDelay(BURN_MS - 150, withTiming(1, { duration: 280 })));
  }, [burning, burn, close]);

  const space = useAnimatedStyle(() =>
    close.get() > 0 && height > 0
      ? { height: height * (1 - close.get()), marginTop: -gap * close.get() }
      : {},
  );
  const body = useAnimatedStyle(() => {
    const away = 1 - arrive.get();
    const b = burn.get();
    return {
      opacity: Math.min(1, arrive.get() * 2.5) * interpolate(b, [0, 0.35, 1], [1, 1, 0]),
      transform: [
        { translateX: away * (mine ? 70 : -110) + Math.sin(b * 42) * 3 * (1 - b) },
        { translateY: away * (mine ? 74 : 18) - b * 10 },
        { rotate: `${away * (mine ? 9 : -9)}deg` },
        { scale: (1 - away * 0.45) * (1 - b * 0.12) },
      ],
    };
  });

  return (
    <Animated.View
      onLayout={(event) => {
        if (!burning) setHeight(event.nativeEvent.layout.height);
      }}
      importantForAccessibility={burning ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={burning}
      pointerEvents={burning ? 'none' : 'auto'}
      style={space}
    >
      <Animated.View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[layout.message, mine ? layout.mine : layout.theirs, body]}
      >
        {children}
      </Animated.View>
      {burning ? <BurnEmbers progress={burn} mine={mine} width={width} height={height} /> : null}
    </Animated.View>
  );
}

function BurnEmbers({
  progress,
  mine,
  width,
  height,
}: {
  progress: SharedValue<number>;
  mine: boolean;
  width: number;
  height: number;
}) {
  const [embers] = useState(() => makeEmbers(22));
  const reducedMotion = useReducedMotion();
  if (reducedMotion) return null;
  return (
    <View pointerEvents="none" style={[layout.burn, { width }, mine ? layout.right : layout.left]}>
      {embers.map((ember, i) => (
        <BurnEmber key={i} ember={ember} progress={progress} top={ember.y * height} />
      ))}
    </View>
  );
}

function BurnEmber({
  ember,
  progress,
  top,
}: {
  ember: Ember;
  progress: SharedValue<number>;
  top: number;
}) {
  const color = useEmberColor(ember.hue % 2);
  const animated = useAnimatedStyle(() => {
    // The left side catches fire first.
    const p = Math.min(1, Math.max(0, progress.get() * 1.5 - ember.x / 200));
    return {
      opacity: interpolate(p, [0, 0.15, 0.6, 1], [0, 1, 0.9, 0]),
      transform: [
        { translateX: ember.sway * p * 1.6 },
        { translateY: -100 * p * (0.5 + ember.y) },
        { scale: 1.4 - p },
      ],
    };
  });
  return <Animated.View style={[dot(ember.size, color), { left: `${ember.x}%`, top }, animated]} />;
}

/**
 * The countdown line of a message: a fuse with a spark at its end. It lights up when the message is
 * seen, and the spark flickers in the last hour. `share` is the time left from 0 to 1, or null.
 */
export function Fuse({ share, lastHour }: { share: number | null; lastHour: boolean }) {
  const styles = useStyles();
  const focused = useIsFocused();
  const lit = share !== null;
  const width = useSharedValue(share ?? 0);
  const flicker = useSharedValue(1);

  useEffect(() => {
    width.set(withTiming(share ?? 0, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [share, width]);
  useEffect(() => {
    if (!lastHour || !focused) return;
    flicker.set(
      withRepeat(
        withSequence(
          withTiming(1.7, { duration: 160 }),
          withTiming(0.8, { duration: 110 }),
          withTiming(1.3, { duration: 210 }),
          withTiming(1, { duration: 260 }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(flicker);
  }, [lastHour, focused, flicker]);

  const left = useAnimatedStyle(() => ({ width: `${width.get() * 100}%` }));
  const spark = useAnimatedStyle(() => ({ transform: [{ scale: flicker.get() }] }));
  return (
    <View style={[styles.fuse, !lit && styles.unlit]}>
      <Animated.View style={[styles.fuseLeft, left]}>
        <Animated.View style={[styles.spark, spark]} />
      </Animated.View>
    </View>
  );
}

/** A small bubble with three bouncing embers, while the other person types. */
export function TypingBubble() {
  const styles = useStyles();
  return (
    <Pop style={styles.typing}>
      {[0, 1, 2].map((i) => (
        <TypingDot key={i} order={i} />
      ))}
    </Pop>
  );
}

function TypingDot({ order }: { order: number }) {
  const styles = useStyles();
  const jump = useSharedValue(0);
  useEffect(() => {
    jump.set(
      withDelay(
        order * 130,
        withRepeat(
          withSequence(
            withTiming(1, { duration: 230, easing: Easing.out(Easing.quad) }),
            withTiming(0, { duration: 230, easing: Easing.in(Easing.quad) }),
            withTiming(0, { duration: 260 }),
          ),
          -1,
        ),
      ),
    );
  }, [order, jump]);
  const animated = useAnimatedStyle(() => ({
    opacity: 0.55 + jump.get() * 0.45,
    transform: [{ translateY: jump.get() * -8 }, { scale: 1 + jump.get() * 0.25 }],
  }));
  return <Animated.View style={[styles.typingDot, animated]} />;
}

/** Shoots its child up and out, then brings it back from below, each time `count` goes up. */
export function Launch({ count, children }: PropsWithChildren<{ count: number }>) {
  const y = useSharedValue(0);
  useEffect(() => {
    if (count === 0) return;
    y.set(
      withSequence(
        withTiming(-44, { duration: 170, easing: Easing.in(Easing.quad) }),
        withTiming(44, { duration: 0 }),
        withSpring(0, { damping: 12, stiffness: 200, mass: 1 }),
      ),
    );
  }, [count, y]);
  const animated = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return <Animated.View style={animated}>{children}</Animated.View>;
}

function dot(size: number, backgroundColor: string): ViewStyle {
  return {
    position: 'absolute',
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor,
  };
}

const layout = StyleSheet.create({
  lit: { opacity: 0.35 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  burn: { position: 'absolute', top: 0, bottom: 0 },
  message: { maxWidth: '82%' },
  mine: { alignSelf: 'flex-end', transformOrigin: 'right bottom' },
  theirs: { alignSelf: 'flex-start', transformOrigin: 'left bottom' },
  left: { left: 0 },
  right: { right: 0 },
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    fuse: { height: 3, borderRadius: 2, backgroundColor: colors.fuse, marginTop: 2 },
    unlit: { opacity: 0 },
    fuseLeft: { height: 3, borderRadius: 2, backgroundColor: colors.accentText },
    spark: {
      position: 'absolute',
      right: -2,
      top: -2,
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.accentText,
    },
    typing: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      gap: 6,
      marginLeft: 14,
      marginTop: 4,
      paddingHorizontal: 16,
      paddingVertical: 15,
      borderRadius: 20,
      borderBottomLeftRadius: 6,
      backgroundColor: colors.raised,
      transformOrigin: 'left bottom',
    },
    typingDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent },
  }),
);
