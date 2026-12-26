import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { useInbox } from '@/lib/inbox';
import { fonts, themed, useColors } from '@/lib/theme';

import { Button, ErrorText } from './ui';

/** Reloads the inbox each time the tab is opened, and returns a pull-to-refresh control. */
export function useInboxRefresh() {
  const colors = useColors();
  const { refresh } = useInbox();
  const [pulling, setPulling] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  return (
    <RefreshControl
      refreshing={pulling}
      onRefresh={async () => {
        setPulling(true);
        await refresh();
        setPulling(false);
      }}
      tintColor={colors.accent}
      colors={[colors.accent]}
      progressBackgroundColor={colors.raised}
    />
  );
}

/** Shows that the inbox is loading or could not be loaded. Shows nothing when all is well. */
export function InboxStatus() {
  const styles = useStyles();
  const colors = useColors();
  const { chats, problem, refresh } = useInbox();
  // These two pass by themselves: the inbox keeps trying.
  if (problem === 'NETWORK' || problem === 'SERVER_ASLEEP') {
    return (
      <View accessible accessibilityLiveRegion="polite" style={styles.waiting}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.text}>
          {problem === 'NETWORK'
            ? 'No connection. We’ll keep trying.'
            : 'Waking up… This can take up to a minute.'}
        </Text>
      </View>
    );
  }
  if (problem) {
    return (
      <>
        <ErrorText>Couldn’t refresh. Please try again.</ErrorText>
        <Button label="Try again" kind="secondary" onPress={() => void refresh()} />
      </>
    );
  }
  if (!chats) return <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />;
  return null;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    waiting: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      borderRadius: 16,
      backgroundColor: colors.card,
    },
    text: { flex: 1, fontFamily: fonts.strong, fontSize: 15, lineHeight: 21, color: colors.text },
  }),
);
