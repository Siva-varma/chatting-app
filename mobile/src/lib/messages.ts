import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, getMessages, markSeen, type Message, MESSAGES_PER_PAGE, serverNow } from './api';
import { onLive } from './live';
import { onSent, useOutgoing } from './outbox';

function merge(before: Message[], changes: Message[]): Message[] {
  const byId = new Map(before.map((message) => [message.id, message]));
  for (const message of changes) {
    const known = byId.get(message.id);
    // Replies can arrive out of order. A seen message never becomes unseen again.
    if (known?.seenAt && !message.seenAt) continue;
    if (known?.deliveredAt && !message.deliveredAt) continue;
    byId.set(message.id, message);
  }
  // Burned messages don't stay in memory. The minute leaves time to show them burning.
  const burned = serverNow() - 60_000;
  // IDs start with the time they were made, so this is newest first.
  return [...byId.values()]
    .filter((message) => Date.parse(message.expiresAt) > burned)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

export function useMessages(chatId: string) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const outgoing = useOutgoing(chatId);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const loadingMore = useRef(false);

  const load = useCallback(async () => {
    // A message that arrives during the load may be missing from the reply, so those are kept.
    const recent = serverNow() - 10_000;
    try {
      const page = await getMessages(chatId);
      setMessages((before) => {
        const arrived = before?.filter((message) => Date.parse(message.sentAt) > recent) ?? [];
        const overlaps = before?.some((message) => message.id === page.at(-1)?.id);
        // After a long time away there may be a gap, so start again from the newest page.
        const fresh = page.length < MESSAGES_PER_PAGE || !overlaps;
        return merge(fresh ? arrived : before!, page);
      });
      setHasMore(page.length === MESSAGES_PER_PAGE);
      setFailed(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CHAT_NOT_FOUND') setGone(true);
      else setFailed(true);
    }
  }, [chatId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only sets state after a reply
    void load();
    const stop = [
      onLive('connect', () => void load()),
      onLive('message', (data) => {
        if (data.chatId === chatId) setMessages((before) => merge(before ?? [], [data.message]));
      }),
      onLive('updated', (data) => {
        if (data.chatId !== chatId) return;
        // Only messages already on screen: older pages load with the right ticks anyway.
        setMessages((before) => {
          const known = new Set(before?.map((message) => message.id));
          return merge(
            before ?? [],
            data.messages.filter((message) => known.has(message.id)),
          );
        });
      }),
      onSent((sentIn, result) => {
        if (sentIn !== chatId) return;
        if ('gone' in result) setGone(true);
        else setMessages((before) => merge(before ?? [], [result.message]));
      }),
    ];
    return () => stop.forEach((off) => off());
  }, [chatId, load]);

  const loadMore = useCallback(async () => {
    const oldest = messages?.at(-1);
    if (!hasMore || !oldest || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await getMessages(chatId, oldest.id);
      setMessages((before) => merge(before ?? [], page));
      setHasMore(page.length === MESSAGES_PER_PAGE);
    } catch {
      // Scrolling up again tries again.
    }
    loadingMore.current = false;
  }, [chatId, hasMore, messages]);

  const seen = useCallback(
    async (ids: string[]) => {
      const changed = await markSeen(chatId, ids);
      setMessages((before) => merge(before ?? [], changed));
    },
    [chatId],
  );

  return { messages, outgoing, failed, gone, load, loadMore, seen };
}
