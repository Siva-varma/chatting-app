import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { AccentPicker } from '@/components/accent-picker';
import { CopyUsername, shareInvite } from '@/components/invite';
import { ThemePicker } from '@/components/theme-picker';
import { Avatar, Button, Card, ErrorText, Row, TabScreen } from '@/components/ui';
import { useLock } from '@/lib/lock';
import { useNotifications } from '@/lib/notifications';
import { openPage } from '@/lib/pages';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { fonts, themed, useColors } from '@/lib/theme';

const NOTIFICATIONS = {
  on: 'On. They never say who or what',
  off: 'Off. You won’t know when someone writes',
  blocked: 'Off. Tap to open your phone’s settings',
  unknown: 'They never say who or what',
};

const app = Constants.expoConfig;

export default function Settings() {
  const styles = useStyles();
  const colors = useColors();
  const { state } = useSession();
  const { enabled, setEnabled } = useLock();
  const notifications = useNotifications();
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  if (state.status !== 'ready') return null;
  const { profile } = state;

  async function changeLock(next: boolean) {
    setError('');
    if (!(await setEnabled(next))) {
      setError('That didn’t change. Your phone needs its own fingerprint, face or PIN lock first.');
    }
  }

  return (
    <TabScreen title="Settings">
      <View style={styles.profile}>
        <Avatar person={profile} size={64} />
        <View style={styles.names}>
          <Text style={styles.name}>{profile.displayName}</Text>
        </View>
      </View>
      <CopyUsername username={profile.username} />
      <Card>
        <Row label="Edit profile" icon="person" onPress={() => router.push('/edit-profile')} />
        <Row
          label="Invite someone"
          icon="share"
          onPress={() => void shareInvite(profile.username)}
        />
        <Row
          label="Notifications"
          detail={NOTIFICATIONS[notifications.status ?? 'unknown']}
          icon="bell"
          onPress={() =>
            void (notifications.status === 'on'
              ? notifications.openPhoneSettings().catch(() => undefined)
              : notifications.turnOn())
          }
        />
        <Row
          label="App lock"
          detail="Ask for your fingerprint, face or PIN"
          icon="lock"
          trailing={
            <Switch
              accessibilityLabel="App lock"
              value={enabled}
              onValueChange={(next) => void changeLock(next)}
              trackColor={{ true: colors.accent, false: colors.border }}
              thumbColor="#FFFFFF"
            />
          }
        />
        <Row label="Blocked people" icon="flag" onPress={() => router.push('/blocked')} />
      </Card>
      <ErrorText>{error}</ErrorText>
      <ThemePicker />
      <AccentPicker />
      <Card>
        <Row label="Help and contact" onPress={() => void openPage('support')} />
        <Row label="Privacy Policy" onPress={() => void openPage('privacy')} />
        <Row label="Terms" onPress={() => void openPage('terms')} />
      </Card>
      <Button
        label="Log out"
        kind="secondary"
        busy={leaving}
        onPress={() => {
          setLeaving(true);
          void signOut().catch(() => setLeaving(false));
        }}
      />
      <Card>
        <Row label="Delete account" danger onPress={() => router.push('/delete-account')} />
      </Card>
      <Text style={styles.version}>
        Ashlet {app?.version} ({app?.android?.versionCode})
      </Text>
    </TabScreen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    profile: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 4 },
    names: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.titleBold, fontSize: 22, color: colors.text },
    version: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, textAlign: 'center' },
  }),
);
