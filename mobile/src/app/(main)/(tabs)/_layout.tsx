import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Hop } from '@/components/motion';
import { useInbox } from '@/lib/inbox';
import { fonts, useColors } from '@/lib/theme';

function options(title: string, icon: IconName, badge = 0) {
  return {
    title,
    tabBarBadge: badge > 99 ? '99+' : badge || undefined,
    tabBarIcon: ({ focused, color }: { focused: boolean; color: ColorValue }) => (
      <Hop active={focused}>
        <Icon name={icon} color={String(color)} />
      </Hop>
    ),
  };
}

export default function TabsLayout() {
  const colors = useColors();
  const { chats, requests } = useInbox();
  const insets = useSafeAreaInsets();
  const unread = chats?.reduce((sum, chat) => sum + chat.unread, 0);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        sceneStyle: { backgroundColor: colors.background },
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.accentText,
        tabBarInactiveTintColor: colors.muted,
        tabBarItemStyle: { paddingVertical: 6 },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopWidth: 0,
          height: 70 + insets.bottom,
        },
        tabBarLabelStyle: { fontFamily: fonts.strong, fontSize: 13, lineHeight: 18 },
        tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.onAccent },
      }}
    >
      <Tabs.Screen name="index" options={options('Chats', 'chat', unread)} />
      <Tabs.Screen name="find" options={options('Find', 'search')} />
      <Tabs.Screen name="requests" options={options('Requests', 'person', requests?.length)} />
      <Tabs.Screen name="settings" options={options('Settings', 'settings')} />
    </Tabs>
  );
}
