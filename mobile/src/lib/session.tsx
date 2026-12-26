import { getAuth, onAuthStateChanged } from '@react-native-firebase/auth';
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

import { ApiError, getMyProfile, type Profile, setAccountProblemListener } from './api';

/** Only for a wait long enough to need an explanation. */
export type Slow = 'offline' | 'waking';

type SessionState =
  | { status: 'loading'; slow: Slow | null }
  | { status: 'signedOut' }
  | { status: 'needsProfile' }
  | { status: 'ready'; profile: Profile }
  | { status: 'suspended' }
  /** Still signed in on this phone, but the server no longer accepts it. */
  | { status: 'expired' }
  | { status: 'error' };

type Session = {
  state: SessionState;
  retry: () => void;
  setProfile: (profile: Profile) => void;
};

const SessionContext = createContext<Session | null>(null);

/** An answer usually takes less than this. After it, the server is probably still waking up. */
const SLOW_AFTER_MS = 4000;
const RETRY_AFTER_MS = 3000;

/** What the session becomes after an error, or null if trying again may help. */
function afterError(code: string): SessionState | null {
  if (code === 'NETWORK' || code === 'SERVER_ASLEEP') return null;
  if (code === 'ACCOUNT_SUSPENDED') return { status: 'suspended' };
  if (code === 'UNAUTHENTICATED') return { status: 'expired' };
  if (code === 'PROFILE_REQUIRED') return { status: 'needsProfile' };
  return { status: 'error' };
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<SessionState>({ status: 'loading', slow: null });
  // Goes up whenever the account changes, so a slow reply for an old account is ignored.
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const id = ++latestLoad.current;
    let slow: Slow | null = null;
    const show = (next: SessionState) => {
      if (id === latestLoad.current) setState(next);
    };
    show({ status: 'loading', slow });
    // It keeps trying until there is an answer: the server can need a minute to wake up.
    while (id === latestLoad.current) {
      const timer = setTimeout(() => {
        slow ??= 'waking';
        show({ status: 'loading', slow });
      }, SLOW_AFTER_MS);
      try {
        const profile = await getMyProfile();
        show(profile ? { status: 'ready', profile } : { status: 'needsProfile' });
        return;
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'UNKNOWN';
        const end = afterError(code);
        if (end) {
          show(end);
          return;
        }
        slow = code === 'NETWORK' ? 'offline' : 'waking';
        show({ status: 'loading', slow });
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    }
  }, []);

  useEffect(
    () =>
      onAuthStateChanged(getAuth(), (user) => {
        if (user) {
          void load();
        } else {
          latestLoad.current++;
          setState({ status: 'signedOut' });
        }
      }),
    [load],
  );

  useEffect(() => {
    // Any request can be the one that finds out, for example after deleting the account elsewhere.
    setAccountProblemListener((problem) => {
      const next = afterError(problem);
      setState((before) => (before.status === 'ready' && next ? next : before));
    });
    return () => setAccountProblemListener(null);
  }, []);

  const session = useMemo<Session>(
    () => ({
      state,
      retry: () => void load(),
      setProfile: (profile) => setState({ status: 'ready', profile }),
    }),
    [state, load],
  );

  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}
