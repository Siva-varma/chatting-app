import {
  createContext,
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { type Chat, type ChatRequest, getChats, getRequests } from './api';
import { closeLive, onLive, openLive } from './live';
import { clearNotifications, setUpNotifications } from './notifications';

const TYPING_SHOWN_MS = 4000;

type Inbox = {
  /** Null until the first load finishes. */
  chats: Chat[] | null;
  requests: ChatRequest[] | null;
  failed: boolean;
  /** IDs of chats where the other person is typing now. */
  typing: ReadonlySet<string>;
  refresh: () => Promise<void>;
};

const InboxContext = createContext<Inbox | null>(null);

/** Chats and requests, shared by every screen so the badge, lists and chats always agree. */
export function InboxProvider({ children }: PropsWithChildren) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [requests, setRequests] = useState<ChatRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [typing, setTyping] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++latest.current;
    try {
      const [nextChats, nextRequests] = await Promise.all([getChats(), getRequests()]);
      if (id !== latest.current) return;
      setChats(nextChats);
      setRequests(nextRequests);
      setFailed(false);
    } catch {
      if (id === latest.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    // Several updates often arrive together. One reload covers them all.
    let soon: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      clearTimeout(soon);
      soon = setTimeout(() => void refresh(), 150);
    };
    const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const setTypingIn = (chatId: string, on: boolean) => {
      clearTimeout(typingTimers.get(chatId));
      if (on) typingTimers.set(chatId, setTimeout(() => setTypingIn(chatId, false), TYPING_SHOWN_MS));
      setTyping((before) => {
        if (before.has(chatId) === on) return before;
        const next = new Set(before);
        if (on) next.add(chatId);
        else next.delete(chatId);
        return next;
      });
    };

    const stop = [
      onLive('connect', refreshSoon),
      onLive('inbox', refreshSoon),
      onLive('updated', refreshSoon),
      onLive('message', ({ chatId }) => {
        setTypingIn(chatId, false);
        refreshSoon();
      }),
      onLive('typing', ({ chatId }) => setTypingIn(chatId, true)),
      onLive('presence', ({ chatId, online, lastSeenAt }) => {
        if (!online) setTypingIn(chatId, false);
        setChats(
          (before) =>
            before?.map((chat) => (chat.id === chatId ? { ...chat, online, lastSeenAt } : chat)) ??
            before,
        );
      }),
    ];

    // Going to the background ends the connection, so the server sends notifications instead.
    const onState = (state: typeof AppState.currentState) => {
      if (state === 'active') {
        openLive();
        refreshSoon();
        void clearNotifications();
      } else if (state === 'background') {
        closeLive();
      }
    };
    onState(AppState.currentState);
    const subscription = AppState.addEventListener('change', onState);
    return () => {
      clearTimeout(soon);
      for (const timer of typingTimers.values()) clearTimeout(timer);
      for (const off of stop) off();
      subscription.remove();
      closeLive();
    };
  }, [refresh]);

  // Ask about notifications only once there is something to be notified about.
  const hasPeople = Boolean(chats?.length || requests?.length);
  useEffect(() => {
    if (hasPeople) void setUpNotifications();
  }, [hasPeople]);

  const inbox = useMemo(
    () => ({ chats, requests, failed, typing, refresh }),
    [chats, requests, failed, typing, refresh],
  );
  return <InboxContext value={inbox}>{children}</InboxContext>;
}

export function useInbox(): Inbox {
  const inbox = use(InboxContext);
  if (!inbox) throw new Error('useInbox must be used inside InboxProvider');
  return inbox;
}
