import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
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
import { AppState, BackHandler, Keyboard, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Pop } from '@/components/motion';
import { Body, Button, Screen, Title } from '@/components/ui';

import { themed, useColors } from './theme';

const KEY = 'app-lock';
/** Long enough to answer a call or copy a code without unlocking again. */
const LOCK_AFTER_MS = 30_000;

type Lock = {
  enabled: boolean;
  /** Returns false if the phone has no screen lock, or the person didn't confirm. */
  setEnabled: (enabled: boolean) => Promise<boolean>;
  /** True only when the person can really see the app: in front, and unlocked. */
  visible: boolean;
};

const LockContext = createContext<Lock | null>(null);

export function LockProvider({ children }: PropsWithChildren) {
  const styles = useStyles();
  const colors = useColors();
  const [enabled, setEnabledState] = useState(() => SecureStore.getItem(KEY) === 'on');
  const [locked, setLocked] = useState(enabled);
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const asking = useRef(false);
  const leftAt = useRef<number | null>(null);

  const ask = useCallback(async () => {
    if (asking.current) return false;
    asking.current = true;
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock Ashlet',
      });
      return result.success;
    } catch {
      return false;
    } finally {
      asking.current = false;
    }
  }, []);

  const unlock = useCallback(async () => {
    const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => null);
    // Without a screen lock on the phone there is nothing left to ask for. Removing it already
    // took the phone's PIN, and staying locked would shut the person out for good.
    if (level === LocalAuthentication.SecurityLevel.NONE) {
      SecureStore.setItem(KEY, 'off');
      setEnabledState(false);
      setLocked(false);
    } else if (await ask()) setLocked(false);
  }, [ask]);

  useEffect(() => {
    if (!locked) return;
    // Otherwise "back" would move around in the hidden screens.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => subscription.remove();
  }, [locked]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
      if (state !== 'active') {
        leftAt.current ??= Date.now();
        return;
      }
      const away = leftAt.current === null ? 0 : Date.now() - leftAt.current;
      leftAt.current = null;
      // Entering the phone's PIN also counts as leaving the app, so ignore that.
      if (enabled && !asking.current && away > LOCK_AFTER_MS) {
        Keyboard.dismiss();
        setLocked(true);
      }
    });
    return () => subscription.remove();
  }, [enabled]);

  useEffect(() => {
    // Asking while in the background would fail, so wait until the app is in front.
    if (!locked || !active) return;
    const timer = setTimeout(() => void unlock(), 150);
    return () => clearTimeout(timer);
    // Only when it becomes locked: after a cancel, the person uses the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  const setEnabled = useCallback(
    async (next: boolean) => {
      if (!(await LocalAuthentication.isEnrolledAsync())) {
        const level = await LocalAuthentication.getEnrolledLevelAsync();
        if (level === LocalAuthentication.SecurityLevel.NONE) return false;
      }
      if (!(await ask())) return false;
      SecureStore.setItem(KEY, next ? 'on' : 'off');
      setEnabledState(next);
      return true;
    },
    [ask],
  );

  const lock = useMemo(
    () => ({ enabled, setEnabled, visible: active && !locked }),
    [enabled, setEnabled, active, locked],
  );

  return (
    <LockContext value={lock}>
      {/* The screens stay where they were, but hidden from sight, touch and screen readers. */}
      <View
        style={styles.fill}
        importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={locked}
      >
        {children}
      </View>
      {locked ? (
        <View style={styles.cover}>
          <Screen footer={<Button label="Unlock" onPress={() => void unlock()} />}>
            <View style={styles.middle}>
              <Pop>
                <Icon name="lock" size={56} color={colors.accentText} />
              </Pop>
              <Title>Ashlet is locked</Title>
              <Body>Use your fingerprint, face or phone PIN.</Body>
            </View>
          </Screen>
        </View>
      ) : null}
    </LockContext>
  );
}

export function useLock(): Lock {
  const lock = use(LockContext);
  if (!lock) throw new Error('useLock must be used inside LockProvider');
  return lock;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    cover: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
    middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  }),
);
