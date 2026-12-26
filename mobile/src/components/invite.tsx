import { useEffect, useState } from 'react';
import { AccessibilityInfo, Clipboard, Share, StyleSheet, Text } from 'react-native';

import { inviteMessage } from '@/lib/invite';
import { fonts, themed, useColors } from '@/lib/theme';

import { Icon } from './icon';
import { Press } from './motion';

/** Opens the phone's share sheet with an invitation. */
export async function shareInvite(username: string): Promise<void> {
  // It only fails if a share sheet is already open.
  await Share.share({ message: inviteMessage(username) }).catch(() => undefined);
}

/** The person's username, which is copied when tapped. */
export function CopyUsername({ username }: { username: string }) {
  const styles = useStyles();
  const colors = useColors();
  const [copied, setCopied] = useState(0);

  useEffect(() => {
    if (copied === 0) return;
    const timer = setTimeout(() => setCopied(0), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`Copy your username, @${username}`}
      onPress={() => {
        Clipboard.setString(`@${username}`);
        AccessibilityInfo.announceForAccessibility('Copied');
        setCopied((count) => count + 1);
      }}
      squash={0.96}
      style={styles.box}
    >
      <Text style={styles.username}>@{username}</Text>
      <Icon name={copied ? 'check' : 'copy'} size={20} color={colors.accentText} />
      <Text style={styles.action}>{copied ? 'Copied' : 'Copy'}</Text>
    </Press>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      minHeight: 54,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 16,
      backgroundColor: colors.card,
    },
    username: { flex: 1, fontFamily: fonts.strong, fontSize: 17, color: colors.text },
    action: { fontFamily: fonts.strong, fontSize: 15, color: colors.accentText },
  }),
);
