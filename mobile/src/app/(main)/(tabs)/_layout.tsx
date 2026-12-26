import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect } from 'react';
import { type ColorValue, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Hop } from '@/components/motion';
import { useInbox } from '@/lib/inbox';
import { useInvite } from '@/lib/invite';
import { fonts, useColors } from '@/lib/theme';

/** Four labels must fit side by side, so with very large text they stop growing here. */
const MOST_LABEL_SCALE = 1.35;

function options(title: string, icon: IconName, badge = 0) {
  return {
    title,
    tabBarAccessibilityLabel: badge > 0 ? `${title}, ${badge} new` : title,
    tabBarLabel: ({ color }: { color: ColorValue }) => (
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MOST_LABEL_SCALE}
        style={{ fontFamily: fonts.strong, fontSize: 13, lineHeight: 18, color }}
      >
        {title}
      </Text>
    ),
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
  const { fontScale } = useWindowDimensions();
  const labelScale = Math.min(MOST_LABEL_SCALE, Math.max(1, fontScale));
  const invite = useInvite();

  // The Find screen takes it from there.
  useEffect(() => {
    if (invite) router.navigate('/find');
  }, [invite]);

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
          height: 52 + 18 * labelScale + insets.bottom,
        },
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
