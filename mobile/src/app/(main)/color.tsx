import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ColorField } from '@/components/color-field';
import { Icon } from '@/components/icon';
import { Body, Button, Field, Screen, Title } from '@/components/ui';
import { hexToHsv, hsvToHex, parseHex } from '@/lib/color';
import { fonts, makeColors, themed, useTheme } from '@/lib/theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

export default function Color() {
  const styles = useStyles();
  const { accent, setAccent } = useTheme();
  const { width, height } = useWindowDimensions();
  const [value, setValue] = useState(() => hexToHsv(accent));
  const [code, setCode] = useState(accent);
  const wrong = parseHex(code) === null;
  const color = parseHex(code) ?? hsvToHex(value);

  return (
    <Screen
      onBack={goBack}
      footer={
        <Button
          label="Use this colour"
          disabled={wrong}
          onPress={() => {
            // The new colour spreads from the bottom, where this button is.
            setAccent(color, { x: width / 2, y: height - 60 });
            goBack();
          }}
        />
      }
    >
      <Title>Your colour</Title>
      <Body>Pick any colour. Only you see it, on this phone.</Body>
      <Sample color={color} />
      <ColorField
        value={value}
        onChange={(next) => {
          setValue(next);
          setCode(hsvToHex(next));
        }}
      />
      <View style={styles.space} />
      <Field
        label="Colour code"
        value={code}
        onChangeText={(text) => {
          setCode(text);
          const typed = parseHex(text);
          if (typed) setValue(hexToHsv(typed));
        }}
        hint={wrong ? 'Type a code like #4C8DFF' : 'We adjust it a little if it’s hard to read'}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={7}
      />
    </Screen>
  );
}

/** What a chat looks like in this colour. */
function Sample({ color }: { color: string }) {
  const styles = useStyles();
  const shades = makeColors(useTheme().scheme, color);
  return (
    <View accessible accessibilityLabel="A sample chat in this colour" style={styles.sample}>
      <View style={[styles.bubble, styles.theirs]}>
        <Text style={styles.text}>How does it look?</Text>
      </View>
      <View style={styles.answer}>
        <View style={[styles.bubble, styles.mine, { backgroundColor: shades.mine }]}>
          <Text style={styles.text}>Love it</Text>
          <Text style={[styles.time, { color: shades.onMineSoft }]}>24h left</Text>
        </View>
        <View style={[styles.send, { backgroundColor: shades.accent }]}>
          <Icon name="send" size={22} color={shades.onAccent} />
        </View>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    space: { height: 4 },
    sample: { gap: 10, paddingVertical: 8 },
    answer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
    bubble: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
    theirs: {
      alignSelf: 'flex-start',
      backgroundColor: colors.raised,
      borderBottomLeftRadius: 6,
    },
    mine: { borderBottomRightRadius: 6 },
    text: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.text },
    time: { fontFamily: fonts.body, fontSize: 13 },
    send: {
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
