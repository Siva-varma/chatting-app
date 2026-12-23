import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { InboxProvider, useInbox } from '@/lib/inbox';
import { colors, fonts } from '@/lib/theme';

export default function TabsLayout() {
  return (
    <InboxProvider>
      <TabBar />
    </InboxProvider>
  );
}

function options(title: string, icon: IconName, badge?: number) {
  return {
    title,
    tabBarBadge: badge || undefined,
    tabBarIcon: ({ focused }: { focused: boolean }) => (
      <Icon name={icon} color={focused ? colors.copperText : colors.muted} />
    ),
  };
}

function TabBar() {
  const { requests } = useInbox();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.copperText,
        tabBarInactiveTintColor: colors.muted,
        tabBarItemStyle: { paddingVertical: 6 },
        tabBarStyle: { backgroundColor: colors.card, borderTopWidth: 0, height: 64 + insets.bottom },
        tabBarLabelStyle: { fontFamily: fonts.strong, fontSize: 13, lineHeight: 18 },
        tabBarBadgeStyle: { backgroundColor: colors.copper, color: colors.onCopper },
      }}
    >
      <Tabs.Screen name="index" options={options('Chats', 'chat')} />
      <Tabs.Screen name="find" options={options('Find', 'search')} />
      <Tabs.Screen name="requests" options={options('Requests', 'person', requests?.length)} />
      <Tabs.Screen name="settings" options={options('Settings', 'settings')} />
    </Tabs>
  );
}
