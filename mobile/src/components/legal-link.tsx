import { Pressable, StyleSheet, Text } from 'react-native';

import { openPage } from '@/lib/pages';
import { fonts, themed } from '@/lib/theme';

export function LegalLink({ page, label }: { page: 'terms' | 'privacy'; label: string }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint="Opens in your browser"
      onPress={() => void openPage(page)}
      style={styles.link}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    link: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
    text: {
      fontFamily: fonts.strong,
      fontSize: 14,
      lineHeight: 20,
      color: colors.text,
      textDecorationLine: 'underline',
    },
  }),
);
