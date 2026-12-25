import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl } from 'react-native';

import { useInbox } from '@/lib/inbox';
import { useColors } from '@/lib/theme';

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
  const colors = useColors();
  const { chats, failed, refresh } = useInbox();
  if (failed) {
    return (
      <>
        <ErrorText>Couldn’t refresh. Check your internet and try again.</ErrorText>
        <Button label="Try again" kind="secondary" onPress={() => void refresh()} />
      </>
    );
  }
  if (!chats) return <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />;
  return null;
}
