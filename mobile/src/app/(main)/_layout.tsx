import { router, Stack } from 'expo-router';
import { useCallback } from 'react';

import { InboxProvider, useInbox } from '@/lib/inbox';
import { LockProvider } from '@/lib/lock';
import { useNotificationTap } from '@/lib/notifications';
import { useColors } from '@/lib/theme';

// Screens opened from anywhere still have the tabs behind them.
export const unstable_settings = { anchor: '(tabs)' };

export default function MainLayout() {
  return (
    <LockProvider>
      <InboxProvider>
        <Screens />
      </InboxProvider>
    </LockProvider>
  );
}

function Screens() {
  const colors = useColors();
  const { refresh } = useInbox();

  // A notification doesn't say what is new, so show the list that has it. It never opens a chat by
  // itself: that would mark messages as seen, and start their 24 hours, before the person chose to.
  const showNew = useCallback(async () => {
    const inbox = await refresh();
    const unread = inbox?.chats.some((chat) => chat.unread > 0);
    if (inbox && !unread && inbox.requests.length > 0) router.navigate('/requests');
    else if (unread) router.navigate('/');
  }, [refresh]);
  useNotificationTap(() => void showNew());

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
