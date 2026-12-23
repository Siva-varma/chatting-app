import { Body, Button, Screen, Title } from '@/components/ui';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/sign-in';

// Placeholder until the chat list is built.
export default function Home() {
  const { state } = useSession();
  if (state.status !== 'ready') return null;
  return (
    <Screen>
      <Title>Hi, {state.profile.displayName}</Title>
      <Body>You’re signed in as @{state.profile.username}. Your chats will appear here.</Body>
      <Button label="Sign out" kind="secondary" onPress={() => void signOut()} />
    </Screen>
  );
}
