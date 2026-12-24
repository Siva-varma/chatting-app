import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, getMessages, markSeen, type Message, MESSAGES_PER_PAGE, sendMessage, serverNow } from './api';
import { onLive } from './live';

/** A message still on its way, kept only in memory. */
export type Outgoing = { clientId: string; text: string; sentAt: string; failed: boolean };

function merge(before: Message[], changes: Message[]): Message[] {
  const byId = new Map(before.map((message) => [message.id, message]));
  for (const message of changes) {
    const known = byId.get(message.id);
    // Replies can arrive out of order. A seen message never becomes unseen again.
    if (known?.seenAt && !message.seenAt) continue;
    if (known?.deliveredAt && !message.deliveredAt) continue;
    byId.set(message.id, message);
  }
  // IDs start with the time they were made, so this is newest first.
  return [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
}

const newId = () =>
  Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');

export function useMessages(chatId: string) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const loadingMore = useRef(false);
  const queue = useRef(Promise.resolve());

  const load = useCallback(async () => {
    try {
      const page = await getMessages(chatId);
      setMessages((before) => {
        const overlaps = before?.some((message) => message.id === page.at(-1)?.id);
        // After a long time away there may be a gap, so start again from the newest page.
        return page.length < MESSAGES_PER_PAGE || !overlaps ? merge([], page) : merge(before!, page);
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

  const deliver = useCallback(
    ({ clientId, text }: { clientId: string; text: string }) => {
      // One at a time, so messages arrive in the order they were written.
      queue.current = queue.current.then(async () => {
        try {
          const message = await sendMessage(chatId, clientId, text);
          setMessages((before) => merge(before ?? [], [message]));
          setOutgoing((before) => before.filter((item) => item.clientId !== clientId));
        } catch (error) {
          if (error instanceof ApiError && error.code === 'CHAT_NOT_FOUND') setGone(true);
          setOutgoing((before) =>
            before.map((item) => (item.clientId === clientId ? { ...item, failed: true } : item)),
          );
        }
      });
    },
    [chatId],
  );

  const send = useCallback(
    (text: string) => {
      const sentAt = new Date(serverNow()).toISOString();
      const item = { clientId: newId(), text, sentAt, failed: false };
      setOutgoing((before) => [item, ...before]);
      deliver(item);
    },
    [deliver],
  );

  const resend = useCallback(
    (item: Outgoing) => {
      setOutgoing((before) =>
        before.map((o) => (o.clientId === item.clientId ? { ...o, failed: false } : o)),
      );
      deliver(item);
    },
    [deliver],
  );

  const seen = useCallback(
    async (ids: string[]) => {
      const changed = await markSeen(chatId, ids);
      setMessages((before) => merge(before ?? [], changed));
    },
    [chatId],
  );

  return { messages, outgoing, failed, gone, load, loadMore, send, resend, seen };
}
