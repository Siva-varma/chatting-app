import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { AccentPicker } from '@/components/accent-picker';
import { ThemePicker } from '@/components/theme-picker';
import { Avatar, Button, Card, ErrorText, Row, TabScreen } from '@/components/ui';
import { useLock } from '@/lib/lock';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { fonts, themed, useColors } from '@/lib/theme';

export default function Settings() {
  const styles = useStyles();
  const colors = useColors();
  const { state } = useSession();
  const { enabled, setEnabled } = useLock();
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
          <Text selectable style={styles.username}>
            @{profile.username}
          </Text>
        </View>
      </View>
      <Card>
        <Row label="Edit profile" icon="person" onPress={() => router.push('/edit-profile')} />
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
    </TabScreen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    profile: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 4 },
    names: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.titleBold, fontSize: 22, color: colors.text },
    username: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  }),
);
