import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { InboxStatus, useInboxRefresh } from '@/components/inbox-status';
import { Avatar, Body, Button, TabScreen, Title } from '@/components/ui';
import { useInbox } from '@/lib/inbox';
import { colors, fonts } from '@/lib/theme';

export default function Chats() {
  const { chats, failed } = useInbox();
  const refreshControl = useInboxRefresh();
  return (
    <TabScreen title="Chats" refreshControl={refreshControl}>
      <InboxStatus />
      {chats?.map((chat) => (
        <View key={chat.id} accessible style={styles.row}>
          <Avatar name={chat.with.displayName} size={56} />
          <View style={styles.text}>
            <Text numberOfLines={1} style={styles.name}>
              {chat.with.displayName}
            </Text>
            <Text numberOfLines={1} style={styles.detail}>
              {chat.status === 'chatting' ? `Connected · @${chat.with.username}` : 'Request sent'}
            </Text>
          </View>
        </View>
      ))}
      {chats?.length === 0 && !failed ? (
        <View style={styles.empty}>
          <Title>Nothing here. Perfect.</Title>
          <Body>Share your username, or find a friend by theirs.</Body>
          <Button label="Find someone" onPress={() => router.navigate('/find')} />
        </View>
      ) : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  text: { flex: 1, gap: 3 },
  name: { fontFamily: fonts.strong, fontSize: 17, color: colors.text },
  detail: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  empty: { flex: 1, justifyContent: 'center', gap: 14 },
});
