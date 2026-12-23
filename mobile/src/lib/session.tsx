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

import { getMyProfile, type Profile } from './api';

type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'needsProfile' }
  | { status: 'ready'; profile: Profile }
  | { status: 'error' };

type Session = {
  state: SessionState;
  retry: () => void;
  setProfile: (profile: Profile) => void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  // Goes up whenever the account changes, so a slow reply for an old account is ignored.
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const id = ++latestLoad.current;
    setState({ status: 'loading' });
    let next: SessionState;
    try {
      const profile = await getMyProfile();
      next = profile ? { status: 'ready', profile } : { status: 'needsProfile' };
    } catch {
      next = { status: 'error' };
    }
    if (id === latestLoad.current) setState(next);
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
