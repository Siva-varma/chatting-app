import { StyleSheet, Text, View } from 'react-native';

import { useInbox } from '@/lib/inbox';
import { useNotifications } from '@/lib/notifications';
import { fonts, themed } from '@/lib/theme';

import { RiseIn } from './motion';
import { Body, Button } from './ui';

/** Offers notifications once, when there is someone who can write. */
export function NotificationsCard() {
  const styles = useStyles();
  const { chats } = useInbox();
  const { status, asked, turnOn, dismiss } = useNotifications();
  if (status !== 'off' || asked || !chats?.length) return null;
  return (
    <RiseIn style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        Know when someone writes?
      </Text>
      <Body small>Notifications only say there’s something new. Never who, and never what.</Body>
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button label="Not now" kind="secondary" onPress={dismiss} />
        </View>
        <View style={styles.action}>
          <Button label="Turn on" onPress={() => void turnOn()} />
        </View>
      </View>
    </RiseIn>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: { backgroundColor: colors.card, borderRadius: 24, padding: 18, gap: 10 },
    title: { fontFamily: fonts.titleBold, fontSize: 20, color: colors.text },
    actions: { flexDirection: 'row', gap: 10, paddingTop: 4 },
    action: { flex: 1 },
  }),
);
