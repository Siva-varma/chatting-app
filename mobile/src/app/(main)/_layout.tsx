import { Stack } from 'expo-router';

import { InboxProvider } from '@/lib/inbox';
import { LockProvider } from '@/lib/lock';
import { useColors } from '@/lib/theme';

// Screens opened from anywhere still have the tabs behind them.
export const unstable_settings = { anchor: '(tabs)' };

export default function MainLayout() {
  const colors = useColors();
  return (
    <LockProvider>
      <InboxProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: colors.background },
          }}
        />
      </InboxProvider>
    </LockProvider>
  );
}
