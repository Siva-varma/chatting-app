import * as SecureStore from 'expo-secure-store';
import * as SystemUI from 'expo-system-ui';
import {
  createContext,
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Appearance, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { contrast, mix, parseHex, standOut } from './color';

const dark = {
  background: '#000000',
  card: '#131312',
  raised: '#1F1E1D',
  border: '#383634',
  text: '#F7F5F2',
  muted: '#A8A4A0',
  accent: '#E08A62',
  /** The accent for text and icons on the background. */
  accentText: '#F0A582',
  onAccent: '#1C0D06',
  /** Loose bubbles of the logo. */
  pale: '#F0A582',
  deep: '#7A3E25',
  avatar: '#3D2115',
  /** The bubbles of your own messages. */
  mine: '#7A3E25',
  /** Small text on `mine`. */
  onMineSoft: '#F3D3C2',
  /** The ticks of a message that was seen. */
  seen: '#FFFFFF',
  /** The burned part of a message's countdown line. */
  fuse: 'rgba(0,0,0,0.35)',
  /** Only for errors and destructive actions. */
  error: '#FF6B6B',
  onError: '#1C0D06',
};

export type Colors = typeof dark;
export type Scheme = 'dark' | 'light';

const light: Colors = {
  background: '#FFFFFF',
  card: '#F7F3F0',
  raised: '#F0EAE6',
  border: '#D8CDC6',
  text: '#1D1410',
  muted: '#6A5F58',
  accent: '#B4532A',
  accentText: '#A0461F',
  onAccent: '#FFFFFF',
  pale: '#D98A64',
  deep: '#7A3E25',
  avatar: '#F5D9CB',
  mine: '#F7CDB8',
  onMineSoft: '#7A3E25',
  seen: '#1D1410',
  fuse: 'rgba(29,20,16,0.14)',
  error: '#C22F2F',
  onError: '#FFFFFF',
};

const BLACK = '#000000';
const WHITE = '#FFFFFF';

export const DEFAULT_ACCENT = dark.accent;

/**
 * All the colours for one theme around any accent. The accent and its shades are lightened or
 * darkened where needed, so that text and buttons stay readable whatever colour was picked.
 */
export function makeColors(scheme: Scheme, picked: string): Colors {
  const base = scheme === 'dark' ? dark : light;
  // The default colour has shades chosen by hand.
  if (picked === DEFAULT_ACCENT) return base;
  const isDark = scheme === 'dark';
  const strong = isDark ? WHITE : BLACK;
  const accent = standOut(picked, base.background, strong, 3.2);
  const mine = isDark
    ? standOut(mix(accent, BLACK, 0.45), base.text, BLACK, 6)
    : standOut(mix(accent, WHITE, 0.62), base.text, WHITE, 8);
  return {
    ...base,
    accent,
    accentText: standOut(isDark ? mix(accent, WHITE, 0.2) : accent, base.raised, strong, 4.6),
    onAccent: contrast(accent, BLACK) > contrast(accent, WHITE) ? BLACK : WHITE,
    pale: mix(accent, WHITE, 0.28),
    deep: mix(accent, BLACK, 0.4),
    avatar: isDark
      ? standOut(mix(accent, BLACK, 0.72), base.text, BLACK, 7)
      : standOut(mix(accent, WHITE, 0.75), base.text, WHITE, 8),
    mine,
    onMineSoft: standOut(mix(accent, strong, isDark ? 0.65 : 0.3), mine, strong, 4.6),
  };
}

/** For the few things outside the screens, such as the notification light. */
export const brandCopper = dark.accent;

export const fonts = {
  title: 'RedHatDisplay_800ExtraBold',
  titleBold: 'RedHatDisplay_700Bold',
  body: 'RedHatText_400Regular',
  strong: 'RedHatText_600SemiBold',
};

const KEY = 'theme';
const ACCENT_KEY = 'accent';
const OWN_ACCENTS_KEY = 'own-accents';
const MOST_OWN_ACCENTS = 6;

export const READY_ACCENTS = [
  { name: 'Copper', color: DEFAULT_ACCENT },
  { name: 'Gold', color: '#E5B53B' },
  { name: 'Green', color: '#58BD5E' },
  { name: 'Teal', color: '#22B8A8' },
  { name: 'Blue', color: '#4C8DFF' },
  { name: 'Violet', color: '#9B7BFF' },
  { name: 'Pink', color: '#EC5F9B' },
] as const;

export const THEME_CHOICES = ['dark', 'light', 'system'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

type Point = { x: number; y: number };

type Theme = {
  scheme: Scheme;
  choice: ThemeChoice;
  /** The new colours spread out from `from`, the point that was tapped. */
  setChoice: (choice: ThemeChoice, from: Point) => void;
  colors: Colors;
  /** The colour the person picked, before it is adjusted to be readable. */
  accent: string;
  /** Colours the person added themselves, newest first. */
  ownAccents: string[];
  /** A colour that is not a ready one is also added to `ownAccents`. */
  setAccent: (color: string, from: Point) => void;
};

const ThemeContext = createContext<Theme | null>(null);

function savedChoice(): ThemeChoice {
  const saved = SecureStore.getItem(KEY);
  return THEME_CHOICES.find((choice) => choice === saved) ?? 'dark';
}

function savedOwnAccents(): string[] {
  try {
    const saved: unknown = JSON.parse(SecureStore.getItem(OWN_ACCENTS_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.map((color) => parseHex(String(color))).filter((color) => color !== null);
  } catch {
    return [];
  }
}

const savedAccent = () => parseHex(SecureStore.getItem(ACCENT_KEY) ?? '') ?? DEFAULT_ACCENT;

/** The colours for a screen outside `ThemeProvider`. It never throws. */
export function savedColors(): Colors {
  try {
    const choice = savedChoice();
    const scheme = choice === 'system' ? Appearance.getColorScheme() : choice;
    return makeColors(scheme === 'light' ? 'light' : 'dark', savedAccent());
  } catch {
    return dark;
  }
}

/** Keeps the keyboard and the phone's own dialogs in the same theme as the app. */
function applyToPhone(choice: ThemeChoice) {
  Appearance.setColorScheme?.(choice === 'system' ? 'unspecified' : choice);
}

export function ThemeProvider({ children }: PropsWithChildren) {
  const [choice, setChoiceState] = useState(savedChoice);
  const phone = useColorScheme();
  const scheme: Scheme = choice === 'system' ? (phone === 'light' ? 'light' : 'dark') : choice;
  const [accent, setAccentState] = useState(savedAccent);
  const [ownAccents, setOwnAccents] = useState(savedOwnAccents);
  const colors = useMemo(() => makeColors(scheme, accent), [scheme, accent]);
  const [wipe, setWipe] = useState<(Point & { color: string; apply: () => void }) | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    applyToPhone(choice);
  }, [choice]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors]);

  const setChoice = useCallback(
    (next: ThemeChoice, from: Point) => {
      SecureStore.setItem(KEY, next);
      // What the phone itself uses is only known after the change, so that one is not animated.
      if (reducedMotion || next === 'system' || next === scheme) setChoiceState(next);
      else {
        const color = next === 'light' ? light.background : dark.background;
        setWipe({ ...from, color, apply: () => setChoiceState(next) });
      }
    },
    [reducedMotion, scheme],
  );

  const setAccent = useCallback(
    (color: string, from: Point) => {
      SecureStore.setItem(ACCENT_KEY, color);
      if (!READY_ACCENTS.some((ready) => ready.color === color) && !ownAccents.includes(color)) {
        const next = [color, ...ownAccents].slice(0, MOST_OWN_ACCENTS);
        SecureStore.setItem(OWN_ACCENTS_KEY, JSON.stringify(next));
        setOwnAccents(next);
      }
      if (reducedMotion || color === accent) setAccentState(color);
      else {
        setWipe({
          ...from,
          color: makeColors(scheme, color).accent,
          apply: () => setAccentState(color),
        });
      }
    },
    [reducedMotion, scheme, accent, ownAccents],
  );

  const theme = useMemo(
    () => ({ scheme, choice, setChoice, colors, accent, ownAccents, setAccent }),
    [scheme, choice, setChoice, colors, accent, ownAccents, setAccent],
  );
  return (
    <ThemeContext value={theme}>
      <View style={styles.fill}>
        {children}
        {wipe ? (
          <Wipe
            x={wipe.x}
            y={wipe.y}
            color={wipe.color}
            onCovered={wipe.apply}
            onDone={() => setWipe(null)}
          />
        ) : null}
      </View>
    </ThemeContext>
  );
}

/** A circle that grows until it covers the screen, then fades to show the new colours below. */
function Wipe({
  x,
  y,
  color,
  onCovered,
  onDone,
}: {
  x: number;
  y: number;
  color: string;
  onCovered: () => void;
  onDone: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 60;
  const grow = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    grow.set(
      withTiming(1, { duration: 480, easing: Easing.inOut(Easing.cubic) }, () => {
        scheduleOnRN(onCovered);
      }),
    );
    // Leaves a moment for the screens below to change before they show.
    const timer = setTimeout(() => {
      fade.set(withTiming(0, { duration: 320 }, () => scheduleOnRN(onDone)));
    }, 640);
    return () => clearTimeout(timer);
    // It runs once, from start to end.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const circle = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [{ scale: grow.get() }],
  }));
  return (
    // It takes touches, so nothing can be tapped halfway through.
    <View style={styles.wipe}>
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: x - radius,
            top: y - radius,
            width: radius * 2,
            height: radius * 2,
            borderRadius: radius,
            backgroundColor: color,
          },
          circle,
        ]}
      />
    </View>
  );
}

export function useTheme(): Theme {
  const theme = use(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside ThemeProvider');
  return theme;
}

export function useColors(): Colors {
  return useTheme().colors;
}

/** Styles that depend on the theme. They are made once for each set of colours, then reused. */
export function themed<T extends object>(make: (colors: Colors) => T): () => T {
  const made = new WeakMap<Colors, T>();
  return function useStyles() {
    const colors = useColors();
    let styles = made.get(colors);
    if (!styles) made.set(colors, (styles = make(colors)));
    return styles;
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wipe: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
});
