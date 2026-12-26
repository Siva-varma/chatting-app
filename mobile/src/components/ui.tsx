import { type PropsWithChildren, type ReactNode, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  type FlatListProps,
  Image,
  KeyboardAvoidingView,
  type RefreshControlProps,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { API_URL } from '@/lib/api';
import { fonts, themed, useColors } from '@/lib/theme';

import { Icon, type IconName } from './icon';
import { Pop, Press } from './motion';

/** A form-like screen. `footer` stays at the bottom, above the keyboard. */
export function Screen({
  children,
  footer,
  onBack,
}: PropsWithChildren<{ footer?: ReactNode; onBack?: () => void }>) {
  const styles = useStyles();
  return (
    <SafeAreaView style={styles.fill}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        {onBack ? (
          <View style={styles.back}>
            <IconButton icon="back" label="Back" onPress={onBack} />
          </View>
        ) : null}
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      squash={0.8}
      style={styles.iconButton}
    >
      <Icon name={icon} />
    </Press>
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
  const styles = useStyles();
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

/** A main tab that is one long list. `children` go above it, and `empty` in its place. */
export function TabList<T>({
  title,
  children,
  empty,
  ...list
}: PropsWithChildren<{ title: string; empty: ReactNode }> &
  Pick<FlatListProps<T>, 'data' | 'keyExtractor' | 'renderItem' | 'extraData' | 'refreshControl'>) {
  const styles = useStyles();
  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <FlatList
        contentContainerStyle={styles.tabContent}
        ListHeaderComponent={
          <View style={styles.listTop}>
            <View style={styles.tabHeader}>
              <Title>{title}</Title>
            </View>
            {children}
          </View>
        }
        ListEmptyComponent={<View style={styles.empty}>{empty}</View>}
        initialNumToRender={12}
        windowSize={9}
        {...list}
      />
    </SafeAreaView>
  );
}

export function Title({ children, large = false }: PropsWithChildren<{ large?: boolean }>) {
  const styles = useStyles();
  return (
    // Titles are large already. Growing them without a limit would break words in two.
    <Text
      accessibilityRole="header"
      maxFontSizeMultiplier={large ? 1.3 : 1.6}
      style={[styles.title, large && styles.titleLarge]}
    >
      {children}
    </Text>
  );
}

export function Body({ children, small = false }: PropsWithChildren<{ small?: boolean }>) {
  const styles = useStyles();
  return <Text style={[styles.body, small && styles.bodySmall]}>{children}</Text>;
}

export function ErrorText({ children }: PropsWithChildren) {
  const styles = useStyles();
  const colors = useColors();
  // A live region is only read out when it changes, not when it first appears.
  const message = typeof children === 'string' ? children : '';
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return children ? (
    <View style={styles.errorRow}>
      <Icon name="warning" size={20} color={colors.error} />
      <Text style={styles.error}>{children}</Text>
    </View>
  ) : null;
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Press
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      squash={0.97}
      style={styles.checkbox}
    >
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked ? (
          <Pop>
            <Icon name="check" size={20} color={colors.onAccent} />
          </Pop>
        ) : null}
      </View>
      <Text style={styles.checkboxText}>{label}</Text>
    </Press>
  );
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
  kind?: 'primary' | 'secondary' | 'danger';
  icon?: ReactNode;
  disabled?: boolean;
  busy?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const textColor =
    kind === 'secondary' ? colors.text : kind === 'danger' ? colors.onError : colors.onAccent;
  const inactive = disabled || busy;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={[styles.button, styles[kind], inactive && styles.dimmed]}
    >
      {busy ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <>
          {icon}
          <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>
        </>
      )}
    </Press>
  );
}

export function Field({
  label,
  hint,
  hintColor,
  trailing,
  onFocus,
  onBlur,
  style,
  ...input
}: TextInputProps & { label: string; hint?: string; hintColor?: string; trailing?: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          selectionColor={colors.accent}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            focused && styles.focused,
            trailing != null && styles.besides,
            style,
          ]}
          {...input}
        />
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>
      {hint ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.hint, { color: hintColor ?? colors.muted }]}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** `ring` is the share of time left, from 0 to 1, drawn around the picture. */
export function Avatar({
  person,
  size = 52,
  ring,
}: {
  person: { displayName: string; photoUrl?: string | null };
  size?: number;
  ring?: number | null;
}) {
  const styles = useStyles();
  const colors = useColors();
  // Spreading keeps letters outside the basic range, and emoji, in one piece.
  const initial = [...person.displayName.trim()][0]?.toUpperCase() ?? '?';
  const inner = ring == null ? size : size - 10;
  const shape = { width: inner, height: inner, borderRadius: inner / 2 };
  const length = Math.PI * (size - 3);
  return (
    <View style={[styles.avatarBox, { width: size, height: size }]}>
      {/* The letter also shows while the photo loads, and if it can't be loaded. */}
      <View style={[styles.avatar, shape]}>
        <Text allowFontScaling={false} style={[styles.initial, { fontSize: inner * 0.38 }]}>
          {initial}
        </Text>
        {person.photoUrl ? (
          <Image
            accessible={false}
            source={{ uri: `${API_URL}${person.photoUrl}` }}
            style={[styles.photo, shape]}
          />
        ) : null}
      </View>
      {ring == null ? null : (
        <Svg width={size} height={size} style={styles.ring}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={(size - 3) / 2}
            stroke={colors.border}
            strokeWidth={3}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={(size - 3) / 2}
            stroke={colors.accent}
            strokeWidth={3}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={[length * ring, length]}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
      )}
    </View>
  );
}

/** A tappable line in a list of settings or actions. */
export function Row({
  label,
  detail,
  icon,
  danger = false,
  selected,
  trailing,
  onPress,
}: {
  label: string;
  detail?: string;
  icon?: IconName;
  danger?: boolean;
  /** For a row that is one choice of several. */
  selected?: boolean;
  trailing?: ReactNode;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const color = danger ? colors.error : colors.text;
  const content = (
    <>
      {icon ? <Icon name={icon} color={color} /> : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color }]}>{label}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {trailing ?? (onPress ? <Icon name="chevron" size={20} color={colors.muted} /> : null)}
    </>
  );
  // A row with its own control, such as a switch, must not be a button around it.
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Press
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityLabel={detail ? `${label}. ${detail}` : label}
      onPress={onPress}
      squash={0.97}
      style={styles.row}
    >
      {content}
    </Press>
  );
}

export function Card({ children }: PropsWithChildren) {
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    back: { flexDirection: 'row', paddingLeft: 12 },
    iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    content: { flexGrow: 1, padding: 24, gap: 12 },
    footer: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 20, gap: 12 },
    tabContent: { flexGrow: 1, padding: 20, gap: 16 },
    listTop: { gap: 16 },
    empty: { flex: 1 },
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
      paddingVertical: 8,
      borderRadius: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      paddingHorizontal: 16,
    },
    primary: { backgroundColor: colors.accent },
    secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
    dimmed: { opacity: 0.55 },
    buttonText: { flexShrink: 1, fontFamily: fonts.strong, fontSize: 17, textAlign: 'center' },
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
    focused: { borderColor: colors.accent },
    besides: { paddingRight: 52 },
    trailing: { position: 'absolute', right: 16, top: 0, bottom: 0, justifyContent: 'center' },
    checkbox: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
    box: {
      width: 28,
      height: 28,
      borderRadius: 9,
      borderWidth: 2,
      borderColor: colors.muted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkboxText: { flex: 1, fontFamily: fonts.strong, fontSize: 16, color: colors.text },
    avatarBox: { alignItems: 'center', justifyContent: 'center' },
    photo: { position: 'absolute' },
    ring: { position: 'absolute' },
    avatar: { backgroundColor: colors.avatar, alignItems: 'center', justifyContent: 'center' },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 60,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    rowText: { flex: 1, gap: 2 },
    rowLabel: { fontFamily: fonts.strong, fontSize: 16 },
    rowDetail: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.muted },
    card: { backgroundColor: colors.card, borderRadius: 22, overflow: 'hidden' },
    danger: { backgroundColor: colors.error },
    initial: { fontFamily: fonts.title, color: colors.text },
  }),
);
