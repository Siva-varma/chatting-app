import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { fonts, makeColors, READY_ACCENTS, themed, useTheme } from '@/lib/theme';

import { Icon } from './icon';
import { Pop, Press } from './motion';

export function AccentPicker() {
  const styles = useStyles();
  const { accent, ownAccents, scheme, setAccent, colors } = useTheme();
  const choices = [
    ...READY_ACCENTS,
    ...ownAccents.map((color) => ({ name: `Your colour ${color}`, color })),
  ];
  return (
    <View style={styles.box}>
      <Text style={styles.label}>Colour</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={styles.choices}>
        {choices.map(({ name, color }) => {
          const shown = makeColors(scheme, color);
          const picked = color === accent;
          return (
            <Press
              key={color}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: picked }}
              squash={0.8}
              onPress={(event) => {
                const { pageX, pageY } = event.nativeEvent;
                setAccent(color, { x: pageX || 0, y: pageY || 0 });
              }}
              style={[styles.choice, picked && { borderColor: shown.accent }]}
            >
              <View style={[styles.disc, { backgroundColor: shown.accent }]}>
                {picked ? (
                  <Pop>
                    <Icon name="check" size={22} color={shown.onAccent} />
                  </Pop>
                ) : null}
              </View>
            </Press>
          );
        })}
        <Press
          accessibilityRole="button"
          accessibilityLabel="Add your own colour"
          squash={0.8}
          onPress={() => router.push('/color')}
          style={styles.choice}
        >
          <View style={[styles.disc, styles.add]}>
            <Icon name="plus" size={22} color={colors.text} />
          </View>
        </Press>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { gap: 10 },
    label: { fontFamily: fonts.strong, fontSize: 16, color: colors.text },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    choice: {
      width: 52,
      height: 52,
      borderRadius: 26,
      borderWidth: 2.5,
      borderColor: 'transparent',
      padding: 3,
    },
    disc: { flex: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    add: { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.border },
  }),
);
