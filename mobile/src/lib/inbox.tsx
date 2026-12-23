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

type Inbox = {
  /** Null until the first load finishes. */
  chats: Chat[] | null;
  requests: ChatRequest[] | null;
  failed: boolean;
  refresh: () => Promise<void>;
};

const InboxContext = createContext<Inbox | null>(null);

/** Chats and requests, shared by the tabs so the badge and the lists always agree. */
export function InboxProvider({ children }: PropsWithChildren) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [requests, setRequests] = useState<ChatRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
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

  // Until live updates arrive with messaging, refresh whenever the app comes back to the front.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const inbox = useMemo(
    () => ({ chats, requests, failed, refresh }),
    [chats, requests, failed, refresh],
  );
  return <InboxContext value={inbox}>{children}</InboxContext>;
}

export function useInbox(): Inbox {
  const inbox = use(InboxContext);
  if (!inbox) throw new Error('useInbox must be used inside InboxProvider');
  return inbox;
}
