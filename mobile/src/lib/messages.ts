import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ApiError,
  getMessages,
  markSeen,
  type Message,
  MESSAGES_PER_PAGE,
  serverNow,
  setReaction,
  unsendMessage,
} from './api';
import { onLive } from './live';
import { onSent, useOutgoing } from './outbox';

/** Burned messages don't stay in memory. The minute leaves time to show them burning. */
const BURNED_AFTER_MS = 60_000;
/** Unsent messages go sooner: just after the burning, which takes a little over a second. */
const UNSENT_AFTER_MS = 1400;

const isBurned = (message: Message) => Date.parse(message.expiresAt) <= serverNow();

/** True if `message` may replace `known`. Replies and events can arrive out of order. */
function isNewer(message: Message, known: Message): boolean {
  if (message.rev !== undefined && known.rev !== undefined && message.rev !== known.rev) {
    return message.rev > known.rev;
  }
  // Without `rev`: a seen message never becomes unseen again.
  if (known.seenAt && !message.seenAt) return false;
  return !known.deliveredAt || Boolean(message.deliveredAt);
}

/** `removed` has the IDs of unsent messages, which a late reply must not bring back. */
export function merge(
  before: Message[],
  changes: Message[],
  removed: ReadonlySet<string> = new Set(),
): Message[] {
  const byId = new Map(before.map((message) => [message.id, message]));
  for (const message of changes) {
    const known = byId.get(message.id);
    if (removed.has(message.id) || (known && !isNewer(message, known))) continue;
    byId.set(message.id, message);
  }
  const burned = serverNow() - BURNED_AFTER_MS;
  // IDs start with the time they were made, so this is newest first.
  return [...byId.values()]
    .filter((message) => Date.parse(message.expiresAt) > burned)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

type State = {
  messages: Message[] | null;
  /** IDs of unsent messages. They stay in `messages` for a moment, to burn away on the screen. */
  removed: ReadonlySet<string>;
  /** The `clientId`s of messages that are certainly gone, for the replies to them. */
  burned: ReadonlySet<string>;
  /** Reactions of mine that the server hasn't confirmed yet, by message ID. */
  reacting: ReadonlyMap<string, string | null>;
};

const EMPTY: State = {
  messages: null,
  removed: new Set(),
  burned: new Set(),
  reacting: new Map(),
};

function withBurned(burned: State['burned'], messages: Message[]): State['burned'] {
  const added = messages.filter((message) => !burned.has(message.clientId));
  if (added.length === 0) return burned;
  return new Set([...burned, ...added.map((message) => message.clientId)]);
}

function changed(state: State, changes: Message[]): State {
  // The same object, so that nothing is drawn or checked again for no reason.
  if (changes.length === 0 && state.messages) return state;
  const before = state.messages ?? [];
  return {
    ...state,
    messages: merge(before, changes, state.removed),
    burned: withBurned(state.burned, before.filter(isBurned)),
  };
}

/**
 * The newest page. `arrived` has the IDs of messages that came in while it loaded, so they may be
 * missing from it. Any other message that should be on the page but isn't was unsent.
 */
function loaded(state: State, page: Message[], arrived: ReadonlySet<string>): State {
  const before = state.messages ?? [];
  const oldest = page.length < MESSAGES_PER_PAGE ? '' : page.at(-1)!.id;
  const onPage = new Set(page.map((message) => message.id));
  const isGone = ({ id }: Message) =>
    id >= oldest && !onPage.has(id) && !arrived.has(id) && !state.removed.has(id);
  const gone = before.filter((message) => isGone(message) && !isBurned(message));
  // After a long time away there may be a gap, so start again from the newest page.
  const overlaps = before.some((message) => message.id === oldest);
  const kept = before.filter(
    (message) => !gone.includes(message) && (overlaps || message.id >= oldest),
  );
  return changed({ ...state, messages: kept, burned: withBurned(state.burned, gone) }, page);
}

export function useMessages(chatId: string) {
  const [state, setState] = useState(EMPTY);
  const outgoing = useOutgoing(chatId);
  const [failed, setFailed] = useState(false);
  const [chatGone, setChatGone] = useState(false);
  /** Null until it is known whether there are older messages. */
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const loadingMore = useRef(false);
  /** When each message came in live or was sent, by this phone's own clock. */
  const arrivals = useRef(new Map<string, number>());
  const { messages, removed, burned, reacting } = state;

  const load = useCallback(async () => {
    const startedAt = Date.now();
    try {
      const page = await getMessages(chatId);
      const arrived = new Set<string>();
      for (const [id, at] of arrivals.current) if (at >= startedAt) arrived.add(id);
      setState((before) => loaded(before, page, arrived));
      setHasMore(page.length === MESSAGES_PER_PAGE);
      setFailed(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CHAT_NOT_FOUND') setChatGone(true);
      else setFailed(true);
    }
  }, [chatId]);

  const remove = useCallback((ids: string[]) => {
    setState((before) => ({
      ...before,
      removed: new Set([...before.removed, ...ids]),
      burned: withBurned(before.burned, before.messages?.filter((m) => ids.includes(m.id)) ?? []),
    }));
    setTimeout(
      () =>
        setState((before) => ({
          ...before,
          messages: before.messages?.filter((message) => !ids.includes(message.id)) ?? null,
        })),
      UNSENT_AFTER_MS,
    );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only sets state after a reply
    void load();
    const arrive = (message: Message) => {
      arrivals.current.set(message.id, Date.now());
      setState((before) => changed(before, [message]));
    };
    const stop = [
      onLive('connect', () => void load()),
      onLive('message', (data) => {
        if (data.chatId === chatId) arrive(data.message);
      }),
      onLive('updated', (data) => {
        if (data.chatId !== chatId) return;
        // Not for older pages that aren't loaded yet: they load with the right ticks anyway.
        setState((before) => {
          const oldest = before.messages?.at(-1)?.id;
          return changed(
            before,
            data.messages.filter((message) => oldest && message.id >= oldest),
          );
        });
      }),
      onLive('removed', (data) => {
        if (data.chatId === chatId) remove(data.ids);
      }),
      onSent((sentIn, result) => {
        if (sentIn !== chatId) return;
        if ('gone' in result) setChatGone(true);
        else arrive(result.message);
      }),
    ];
    return () => stop.forEach((off) => off());
  }, [chatId, load, remove]);

  const loadMore = useCallback(async () => {
    const oldest = messages?.at(-1);
    if (!hasMore || !oldest || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await getMessages(chatId, oldest.id);
      setState((before) => changed(before, page));
      setHasMore(page.length === MESSAGES_PER_PAGE);
    } catch {
      // Scrolling up again tries again.
    }
    loadingMore.current = false;
  }, [chatId, hasMore, messages]);

  const seen = useCallback(
    async (ids: string[]) => {
      const now = await markSeen(chatId, ids);
      setState((before) => changed(before, now));
      // The server leaves out messages that are gone. Unless they go here too, they would be
      // reported as seen again and again.
      const gone = ids.filter((id) => !now.some((message) => message.id === id));
      if (gone.length > 0) remove(gone);
    },
    [chatId, remove],
  );

  /** What each message should get next, while an earlier choice for it is still being sent. */
  const nextReaction = useRef(new Map<string, string | null>());
  const sendingReaction = useRef(new Set<string>());

  /**
   * Shows at once, and goes back to what it was if it fails, which throws. One request at a time
   * for each message, so the last choice is also the last to arrive.
   */
  const react = useCallback(
    async (id: string, emoji: string | null) => {
      const next = nextReaction.current;
      const sending = sendingReaction.current;
      next.set(id, emoji);
      setState((before) => ({ ...before, reacting: new Map(before.reacting).set(id, emoji) }));
      if (sending.has(id)) return;
      sending.add(id);
      let problem: unknown = null;
      while (next.has(id)) {
        const wanted = next.get(id) as string | null;
        next.delete(id);
        try {
          const message = await setReaction(chatId, id, wanted);
          setState((before) => changed(before, [message]));
          problem = null;
        } catch (error) {
          problem = error;
        }
      }
      sending.delete(id);
      setState((before) => {
        const left = new Map(before.reacting);
        left.delete(id);
        return { ...before, reacting: left };
      });
      if (problem instanceof ApiError && problem.code === 'MESSAGE_NOT_FOUND') remove([id]);
      else if (problem) throw problem;
    },
    [chatId, remove],
  );

  const unsend = useCallback(
    async (id: string) => {
      await unsendMessage(chatId, id);
      remove([id]);
    },
    [chatId, remove],
  );

  const shown = useMemo(() => {
    if (!messages || reacting.size === 0) return messages;
    return messages.map((message) => {
      const mine = reacting.get(message.id);
      if (mine === undefined) return message;
      return { ...message, reactions: { theirs: message.reactions?.theirs ?? null, mine } };
    });
  }, [messages, reacting]);

  return {
    messages: shown,
    outgoing,
    failed,
    chatGone,
    removed,
    burned,
    /** Every message there is has been loaded, so any other one is gone. */
    complete: messages !== null && hasMore === false && !failed,
    load,
    loadMore,
    seen,
    react,
    unsend,
  };
}
