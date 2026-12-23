import { Stack } from 'expo-router';

import { InboxProvider } from '@/lib/inbox';
import { LockProvider } from '@/lib/lock';
import { colors } from '@/lib/theme';

// Screens opened from anywhere still have the tabs behind them.
export const unstable_settings = { anchor: '(tabs)' };

export default function MainLayout() {
  return (
    <LockProvider>
      <InboxProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        />
      </InboxProvider>
    </LockProvider>
  );
}
