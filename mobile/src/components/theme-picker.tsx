import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { fonts, THEME_CHOICES, type ThemeChoice, themed, useTheme } from '@/lib/theme';

const LABELS: Record<ThemeChoice, string> = {
  dark: 'Dark',
  light: 'Light',
  system: 'Same as phone',
};

export function ThemePicker() {
  const styles = useStyles();
  const { choice, setChoice } = useTheme();
  const [width, setWidth] = useState(0);
  // Follows the tap at once, while the new colours are still spreading.
  const [picked, setPicked] = useState(choice);
  const position = useSharedValue(THEME_CHOICES.indexOf(choice));
  const each = width / THEME_CHOICES.length;

  useEffect(() => {
    position.set(
      withSpring(THEME_CHOICES.indexOf(picked), { damping: 14, stiffness: 180, mass: 1 }),
    );
  }, [picked, position]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: position.get() * each }] }));

  return (
    <View style={styles.box}>
      <Text style={styles.label}>Theme</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={styles.track}>
        <View style={styles.choices} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          <Animated.View style={[styles.thumb, { width: each }, thumb]} />
          {THEME_CHOICES.map((option) => (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityLabel={LABELS[option]}
              accessibilityState={{ checked: picked === option }}
              onPress={(event) => {
                setPicked(option);
                const { pageX, pageY } = event.nativeEvent;
                setChoice(option, { x: pageX || 0, y: pageY || 0 });
              }}
              style={styles.choice}
            >
              <Text style={[styles.choiceText, picked === option && styles.pickedText]}>
                {LABELS[option]}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { gap: 10 },
    label: { fontFamily: fonts.strong, fontSize: 16, color: colors.text },
    track: { backgroundColor: colors.card, borderRadius: 18, padding: 4 },
    choices: { flexDirection: 'row' },
    thumb: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      borderRadius: 14,
      backgroundColor: colors.accent,
    },
    choice: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 4 },
    choiceText: {
      fontFamily: fonts.strong,
      fontSize: 14,
      textAlign: 'center',
      color: colors.muted,
    },
    pickedText: { color: colors.onAccent },
  }),
);
