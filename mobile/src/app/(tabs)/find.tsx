import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Button, ErrorText, Field, TabScreen } from '@/components/ui';
import { ApiError, findUser, type FoundUser, sendRequest } from '@/lib/api';
import { colors, fonts } from '@/lib/theme';
import { cleanUsername, isValidUsername } from '@/lib/username';

function errorMessage(error: unknown): string {
  const code = error instanceof ApiError ? error.code : '';
  if (code === 'NETWORK') return 'No connection. Check your internet and try again.';
  if (code === 'TOO_MANY_REQUESTS') return 'That’s a lot of tries. Please wait a while.';
  return 'Something went wrong. Please try again.';
}

export default function Find() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundUser | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'search' | 'send' | null>(null);
  const [error, setError] = useState('');
  const latestSearch = useRef(0);

  const username = cleanUsername(query);

  function changeQuery(value: string) {
    // Typing makes any search that is still running out of date.
    latestSearch.current++;
    setQuery(value);
    setFound(null);
    setError('');
    setBusy(null);
  }

  async function search() {
    if (!isValidUsername(username)) {
      setError('Usernames have 3–20 letters, numbers or underscores.');
      return;
    }
    const id = ++latestSearch.current;
    setBusy('search');
    setError('');
    try {
      const user = await findUser(username);
      if (id !== latestSearch.current) return;
      setFound(user);
      setText('');
      if (!user) setError(`Nobody has the username @${username}.`);
    } catch (e) {
      if (id === latestSearch.current) setError(errorMessage(e));
    }
    if (id === latestSearch.current) setBusy(null);
  }

  async function send(user: FoundUser) {
    const id = latestSearch.current;
    setBusy('send');
    setError('');
    try {
      await sendRequest(user.username, text.trim());
      if (id === latestSearch.current) setFound({ ...user, relation: 'requested' });
    } catch (e) {
      if (id !== latestSearch.current) return;
      const code = e instanceof ApiError ? e.code : '';
      // Something changed since the search, for example they asked first: show where things stand now.
      if (['ALREADY_CHATTING', 'ALREADY_REQUESTED', 'INCOMING_REQUEST'].includes(code)) {
        await search();
        return;
      }
      setError(errorMessage(e));
    }
    if (id === latestSearch.current) setBusy(null);
  }

  return (
    <TabScreen title="Find someone" subtitle="Type their exact username">
      <Field
        label="Username"
        value={query}
        onChangeText={changeQuery}
        placeholder="@username"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="search"
        maxLength={24}
        onSubmitEditing={() => void search()}
      />
      {found ? null : (
        <Button
          label="Search"
          onPress={() => void search()}
          busy={busy === 'search'}
          disabled={!username}
        />
      )}
      <ErrorText>{error}</ErrorText>
      {found ? (
        <View style={styles.card}>
          <Avatar name={found.displayName} size={96} />
          <Text style={styles.name}>{found.displayName}</Text>
          <Body>@{found.username}</Body>
          <View style={styles.action}>
            {found.relation === 'none' ? (
              <>
                <Field
                  label="Your first message"
                  value={text}
                  onChangeText={setText}
                  placeholder="Say who you are"
                  maxLength={300}
                  multiline
                  style={styles.message}
                />
                <Button
                  label="Send chat request"
                  onPress={() => void send(found)}
                  busy={busy === 'send'}
                  disabled={!text.trim()}
                />
              </>
            ) : null}
            {found.relation === 'incoming' ? (
              <Button
                label="See their request to you"
                onPress={() => router.navigate('/requests')}
              />
            ) : null}
            {found.relation === 'requested' ? (
              <Text style={styles.note}>Request sent. It disappears after 7 days.</Text>
            ) : null}
            {found.relation === 'chatting' ? (
              <Text style={styles.note}>You’re already connected.</Text>
            ) : null}
            {found.relation === 'self' ? <Text style={styles.note}>That’s you.</Text> : null}
          </View>
        </View>
      ) : (
        <Body small>
          They need to accept before you can chat. People can’t browse or search by name, so share
          your own username with friends.
        </Body>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 28,
    padding: 20,
    paddingTop: 28,
    alignItems: 'center',
    gap: 8,
  },
  name: { fontFamily: fonts.title, fontSize: 24, color: colors.text, textAlign: 'center' },
  action: { alignSelf: 'stretch', gap: 14, paddingTop: 10 },
  message: { minHeight: 88, paddingVertical: 14, fontSize: 16, textAlignVertical: 'top' },
  note: { fontFamily: fonts.strong, fontSize: 16, color: colors.text, textAlign: 'center' },
});
