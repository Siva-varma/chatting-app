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

const dark = {
  background: '#000000',
  card: '#131312',
  raised: '#1F1E1D',
  border: '#383634',
  text: '#F7F5F2',
  muted: '#A8A4A0',
  copper: '#E08A62',
  /** Copper for text and icons on the background. */
  copperText: '#F0A582',
  onCopper: '#1C0D06',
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
type Scheme = 'dark' | 'light';

const light: Colors = {
  background: '#FFFFFF',
  card: '#F7F3F0',
  raised: '#F0EAE6',
  border: '#D8CDC6',
  text: '#1D1410',
  muted: '#6A5F58',
  copper: '#B4532A',
  copperText: '#A0461F',
  onCopper: '#FFFFFF',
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

const palettes: Record<Scheme, Colors> = { dark, light };

/** For the few things outside the screens, such as the notification light. */
export const brandCopper = dark.copper;

export const fonts = {
  title: 'RedHatDisplay_800ExtraBold',
  titleBold: 'RedHatDisplay_700Bold',
  body: 'RedHatText_400Regular',
  strong: 'RedHatText_600SemiBold',
};

const KEY = 'theme';
export const THEME_CHOICES = ['dark', 'light', 'system'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

type Theme = {
  scheme: Scheme;
  choice: ThemeChoice;
  /** The new colours spread out from `from`, the point that was tapped. */
  setChoice: (choice: ThemeChoice, from: { x: number; y: number }) => void;
};

const ThemeContext = createContext<Theme | null>(null);

function savedChoice(): ThemeChoice {
  const saved = SecureStore.getItem(KEY);
  return THEME_CHOICES.find((choice) => choice === saved) ?? 'dark';
}

/** Keeps the keyboard and the phone's own dialogs in the same theme as the app. */
function applyToPhone(choice: ThemeChoice) {
  Appearance.setColorScheme?.(choice === 'system' ? 'unspecified' : choice);
}

export function ThemeProvider({ children }: PropsWithChildren) {
  const [choice, setChoiceState] = useState(savedChoice);
  const phone = useColorScheme();
  const scheme: Scheme = choice === 'system' ? (phone === 'light' ? 'light' : 'dark') : choice;
  const [wipe, setWipe] = useState<{ x: number; y: number; next: ThemeChoice } | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    applyToPhone(choice);
  }, [choice]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palettes[scheme].background);
  }, [scheme]);

  const setChoice = useCallback(
    (next: ThemeChoice, from: { x: number; y: number }) => {
      SecureStore.setItem(KEY, next);
      // What the phone itself uses is only known after the change, so that one is not animated.
      if (reducedMotion || next === 'system' || next === scheme) setChoiceState(next);
      else setWipe({ ...from, next });
    },
    [reducedMotion, scheme],
  );

  const theme = useMemo(() => ({ scheme, choice, setChoice }), [scheme, choice, setChoice]);
  return (
    <ThemeContext value={theme}>
      <View style={styles.fill}>
        {children}
        {wipe ? (
          <Wipe
            x={wipe.x}
            y={wipe.y}
            color={wipe.next === 'light' ? light.background : dark.background}
            onCovered={() => setChoiceState(wipe.next)}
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
  return palettes[useTheme().scheme];
}

/** Styles that depend on the theme. Each theme's styles are made once, then reused. */
export function themed<T>(make: (colors: Colors) => T): () => T {
  const made: Partial<Record<Scheme, T>> = {};
  return function useStyles() {
    const { scheme } = useTheme();
    return (made[scheme] ??= make(palettes[scheme]));
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wipe: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
});
