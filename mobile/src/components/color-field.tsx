import { useState } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { type Hsv, hsvToHex } from '@/lib/color';
import { themed } from '@/lib/theme';

const HUES = [0, 60, 120, 180, 240, 300, 360];
const HANDLE = 30;

/** A square for how strong and how bright, and a bar for the colour itself. Both follow the finger. */
export function ColorField({ value, onChange }: { value: Hsv; onChange: (value: Hsv) => void }) {
  const styles = useStyles();
  const { h, s, v } = value;
  const nudge = (by: number) => onChange({ ...value, h: Math.min(359, Math.max(0, h + by)) });
  const shade = (by: number) => onChange({ ...value, v: Math.min(1, Math.max(0, v + by)) });
  return (
    <View style={styles.box}>
      <Touch
        label="Shade"
        text={`${Math.round(v * 100)}% bright, ${Math.round(s * 100)}% strong`}
        onStep={(up) => shade(up ? 0.1 : -0.1)}
        height={210}
        x={s}
        y={1 - v}
        color={hsvToHex(value)}
        onMove={(x, y) => onChange({ h, s: x, v: 1 - y })}
      >
        <Defs>
          <LinearGradient id="strong" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="1" stopColor={hsvToHex({ h, s: 1, v: 1 })} />
          </LinearGradient>
          <LinearGradient id="bright" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#000000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000000" stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#strong)" />
        <Rect width="100%" height="100%" fill="url(#bright)" />
      </Touch>
      <Touch
        label="Colour"
        text={`${Math.round(h)} degrees`}
        onStep={(up) => nudge(up ? 15 : -15)}
        height={44}
        x={h / 360}
        y={0.5}
        color={hsvToHex({ h, s: 1, v: 1 })}
        // The far end is the same red as the start, so stop just before it.
        onMove={(x) => onChange({ h: Math.min(359, x * 360), s, v })}
      >
        <Defs>
          <LinearGradient id="hues" x1="0" y1="0" x2="1" y2="0">
            {HUES.map((hue) => (
              <Stop
                key={hue}
                offset={hue / 360}
                stopColor={hsvToHex({ h: hue % 360, s: 1, v: 1 })}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#hues)" />
      </Touch>
    </View>
  );
}

function Touch({
  label,
  text,
  onStep,
  height,
  x,
  y,
  color,
  onMove,
  children,
}: {
  label: string;
  text: string;
  /** For screen readers, which can't drag. */
  onStep: (up: boolean) => void;
  height: number;
  x: number;
  y: number;
  color: string;
  onMove: (x: number, y: number) => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const move = (event: GestureResponderEvent) => {
    if (width === 0) return;
    const { locationX, locationY } = event.nativeEvent;
    const share = (at: number, of: number) => Math.min(1, Math.max(0, at / of));
    onMove(share(locationX, width), share(locationY, height));
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => onStep(event.nativeEvent.actionName === 'increment')}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // Otherwise the page would scroll away under the finger.
      onResponderTerminationRequest={() => false}
      onResponderGrant={move}
      onResponderMove={move}
      style={{ height }}
    >
      {/* Without touches of their own, positions are always measured from the box above. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.picture]}>
        <Svg width="100%" height="100%">
          {children}
        </Svg>
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.handle,
          { left: x * width - HANDLE / 2, top: y * height - HANDLE / 2, backgroundColor: color },
        ]}
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { gap: 18 },
    picture: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
    handle: {
      position: 'absolute',
      width: HANDLE,
      height: HANDLE,
      borderRadius: HANDLE / 2,
      borderWidth: 3,
      borderColor: '#FFFFFF',
      boxShadow: '0 0 4px rgba(0,0,0,0.6)',
    },
  }),
);
