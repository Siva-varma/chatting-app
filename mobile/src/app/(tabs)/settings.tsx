import { StyleSheet, Text, View } from 'react-native';

import { Avatar, Button, TabScreen } from '@/components/ui';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';
import { colors, fonts } from '@/lib/theme';

export default function Settings() {
  const { state } = useSession();
  if (state.status !== 'ready') return null;
  return (
    <TabScreen title="Settings">
      <View style={styles.card}>
        <Avatar name={state.profile.displayName} size={60} />
        <View style={styles.names}>
          <Text style={styles.name}>{state.profile.displayName}</Text>
          <Text selectable style={styles.username}>
            @{state.profile.username}
          </Text>
        </View>
      </View>
      <Button label="Log out" kind="secondary" onPress={() => void signOut()} />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: 22,
    padding: 16,
  },
  names: { flex: 1, gap: 2 },
  name: { fontFamily: fonts.strong, fontSize: 18, color: colors.text },
  username: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
});
