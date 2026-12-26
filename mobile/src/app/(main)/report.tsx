import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Icon } from '@/components/icon';
import { Body, Button, Card, ErrorText, Row, Screen, Title } from '@/components/ui';
import { report, type ReportReason } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useInbox } from '@/lib/inbox';
import { useColors } from '@/lib/theme';

const REASONS: [ReportReason, string][] = [
  ['child_safety', 'A child is at risk'],
  ['spam', 'Spam or a scam'],
  ['harassment', 'Harassment or threats'],
  ['illegal', 'Something illegal'],
  ['other', 'Something else'],
];

export default function Report() {
  const colors = useColors();
  const params = useLocalSearchParams<{ username: string; messageIds?: string }>();
  const messageIds = params.messageIds ? params.messageIds.split(',') : [];
  const { refresh } = useInbox();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    if (!reason) return;
    setBusy(true);
    setError('');
    try {
      await report(params.username, reason, messageIds);
      router.dismissTo('/');
      await refresh();
    } catch (e) {
      setError(errorMessage(e, 'The report wasn’t sent. Please try again.'));
      setBusy(false);
    }
  }

  const copies =
    messageIds.length === 0
      ? 'No messages are included.'
      : `A copy of ${messageIds.length === 1 ? '1 message' : `${messageIds.length} messages`} from them goes with it, and is kept for up to 90 days.`;

  return (
    <Screen
      onBack={() => router.back()}
      footer={
        <Button
          label="Report and block"
          kind="danger"
          onPress={() => void send()}
          busy={busy}
          disabled={!reason}
        />
      }
    >
      <Title>Report @{params.username}</Title>
      <Body>{copies} They aren’t told. The chat is then deleted for both of you.</Body>
      <Card>
        {REASONS.map(([value, label]) => (
          <Row
            key={value}
            label={label}
            onPress={() => setReason(value)}
            selected={reason === value}
            trailing={reason === value ? <Icon name="check" color={colors.accentText} /> : <></>}
          />
        ))}
      </Card>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
