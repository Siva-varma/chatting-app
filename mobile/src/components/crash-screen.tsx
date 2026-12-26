import type { ErrorBoundaryProps } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { fonts, savedColors } from '@/lib/theme';

/**
 * Shown in place of a screen that broke. It uses nothing else of the app, not even the theme,
 * because any of that may be the part that is broken.
 */
export function CrashScreen({ retry, error }: ErrorBoundaryProps) {
  const [colors] = useState(savedColors);
  if (__DEV__) console.warn(error);
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Something went wrong
      </Text>
      <Text style={[styles.body, { color: colors.muted }]}>
        That’s our mistake, not yours. If it keeps happening, close Ashlet and open it again.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={[styles.button, { backgroundColor: colors.accent }]}
      >
        <Text style={[styles.buttonText, { color: colors.onAccent }]}>Try again</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 14 },
  title: { fontFamily: fonts.title, fontSize: 32, lineHeight: 37 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23 },
  button: {
    minHeight: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    paddingHorizontal: 16,
  },
  buttonText: { fontFamily: fonts.strong, fontSize: 17 },
});
