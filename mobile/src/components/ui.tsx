import { type PropsWithChildren, type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  type RefreshControlProps,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts } from '@/lib/theme';

import { Icon } from './icon';

/** A form-like screen. `footer` stays at the bottom, above the keyboard. */
export function Screen({
  children,
  footer,
  onBack,
}: PropsWithChildren<{ footer?: ReactNode; onBack?: () => void }>) {
  return (
    <SafeAreaView style={styles.fill}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            style={styles.back}
          >
            <Icon name="back" />
          </Pressable>
        ) : null}
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** One of the main tabs. */
export function TabScreen({
  title,
  subtitle,
  refreshControl,
  children,
}: PropsWithChildren<{
  title: string;
  subtitle?: string;
  refreshControl?: React.ReactElement<RefreshControlProps>;
}>) {
  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.tabContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
      >
        <View style={styles.tabHeader}>
          <Title>{title}</Title>
          {subtitle ? <Body small>{subtitle}</Body> : null}
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Title({ children, large = false }: PropsWithChildren<{ large?: boolean }>) {
  return (
    <Text accessibilityRole="header" style={[styles.title, large && styles.titleLarge]}>
      {children}
    </Text>
  );
}

export function Body({ children, small = false }: PropsWithChildren<{ small?: boolean }>) {
  return <Text style={[styles.body, small && styles.bodySmall]}>{children}</Text>;
}

export function ErrorText({ children }: PropsWithChildren) {
  return children ? (
    <View style={styles.errorRow}>
      <Icon name="warning" size={20} color={colors.error} />
      <Text accessibilityLiveRegion="polite" style={styles.error}>
        {children}
      </Text>
    </View>
  ) : null;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled = false,
  busy = false,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary';
  icon?: ReactNode;
  disabled?: boolean;
  busy?: boolean;
}) {
  const textColor = kind === 'primary' ? colors.onCopper : colors.text;
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' ? styles.primary : styles.secondary,
        (pressed || inactive) && styles.dimmed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <>
          {icon}
          <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  hintColor = colors.muted,
  trailing,
  onFocus,
  onBlur,
  style,
  ...input
}: TextInputProps & { label: string; hint?: string; hintColor?: string; trailing?: ReactNode }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          selectionColor={colors.copper}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, focused && styles.focused, style]}
          {...input}
        />
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>
      {hint ? (
        <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: hintColor }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Avatar({ name, size = 52 }: { name: string; size?: number }) {
  // Spreading keeps letters outside the basic range, and emoji, in one piece.
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.initial, { fontSize: size * 0.38 }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  back: { width: 48, height: 48, marginLeft: 12, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, padding: 24, gap: 12 },
  footer: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 20, gap: 12 },
  tabContent: { flexGrow: 1, padding: 20, gap: 16 },
  tabHeader: { gap: 6, paddingTop: 8 },
  title: {
    fontFamily: fonts.title,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.6,
    color: colors.text,
  },
  titleLarge: { fontSize: 42, lineHeight: 47 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.muted },
  bodySmall: { fontSize: 15, lineHeight: 22 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { flex: 1, fontFamily: fonts.strong, fontSize: 15, lineHeight: 21, color: colors.error },
  button: {
    minHeight: 54,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  primary: { backgroundColor: colors.copper },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  dimmed: { opacity: 0.55 },
  buttonText: { fontFamily: fonts.strong, fontSize: 17 },
  field: { gap: 8 },
  label: { fontFamily: fonts.strong, fontSize: 14, color: colors.text },
  hint: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  input: {
    minHeight: 56,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    fontFamily: fonts.body,
    fontSize: 18,
    color: colors.text,
  },
  focused: { borderColor: colors.copper },
  trailing: { position: 'absolute', right: 16, top: 16 },
  avatar: { backgroundColor: colors.avatar, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: fonts.title, color: colors.text },
});
