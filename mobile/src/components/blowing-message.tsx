import {
  Canvas,
  createPicture,
  PaintStyle,
  Picture,
  type SkCanvas,
  Skia,
  type SkPaint,
} from '@shopify/react-native-skia';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import {
  Easing,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useColors } from '@/lib/theme';

// The logo as small bubbles: they fly together into a full message, hold still for a moment, then
// blow away from the top right corner until nothing is left.

/** Seconds: one whole round, and a moment at which the message is complete. */
const ROUND = 6.6;
const COMPLETE = 1.7;
const BLOW_AT = 2.1;

const COLUMNS = 21;
const ROWS = 21;
const STEP_X = 13;
const STEP_Y = 11.3;
const RADIUS = 6.3;
/** The first and last column of each row of the tail. */
const TAIL = [
  [3, 5],
  [3, 4],
  [3, 3],
] as const;

type Bubble = {
  x: number;
  y: number;
  /** When it leaves, from 0 for the first to 1 for the last. */
  turn: number;
  /** 0 is copper, 1 a paler copper, 2 a deeper one. Only seen once it has let go. */
  tint: number;
  a: number;
  b: number;
  wait: number;
};

function makeBubbles(): Bubble[] {
  // Always the same "random" numbers, so the logo looks the same every time.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bubbles: Bubble[] = [];
  for (let row = 0; row < ROWS + TAIL.length; row++) {
    const shifted = row % 2;
    for (let column = 0; column < COLUMNS - shifted; column++) {
      if (row < ROWS) {
        // The two rows nearest the top and bottom are shorter, which rounds the corners.
        const edge = Math.min(row, ROWS - 1 - row);
        if (edge < 2 && (column < 2 - edge - shifted || column > COLUMNS - 3 + edge)) continue;
      } else {
        const [first, last] = TAIL[row - ROWS]!;
        if (column < first || column > last) continue;
      }
      const x = (column + shifted / 2) * STEP_X;
      const y = row * STEP_Y;
      const across = x / ((COLUMNS - 1) * STEP_X);
      const down = y / ((ROWS - 1) * STEP_Y);
      const turn = (1 - across) * 0.68 + down * 0.32 + (random() - 0.5) * 0.22;
      const kind = random();
      bubbles.push({
        x: x - ((COLUMNS - 1) * STEP_X) / 2,
        y: y - ((ROWS + 2) * STEP_Y) / 2,
        turn: Math.min(1, Math.max(0, turn)),
        tint: kind < 0.3 ? 1 : kind < 0.42 ? 2 : 0,
        a: random(),
        b: random(),
        wait: random() * 0.5,
      });
    }
  }
  return bubbles;
}

const BUBBLES = makeBubbles();

function clamp(value: number): number {
  'worklet';
  return Math.min(1, Math.max(0, value));
}

function drawMessage(canvas: SkCanvas, paints: SkPaint[], time: number) {
  'worklet';
  const copper = paints[0]!;
  for (const bubble of BUBBLES) {
    const { x, y, a, b } = bubble;
    const arrived = clamp((time - bubble.wait) / 0.75);
    if (arrived < 1) {
      // A little too far, then back into place.
      const back = arrived - 1;
      const away = -2.4 * back ** 3 - 1.4 * back ** 2;
      copper.setAlphaf(clamp(arrived * 3));
      canvas.drawCircle(
        x + (a - 0.5) * 330 * away,
        y + (120 + b * 190) * away,
        RADIUS * (1 + back ** 3),
        copper,
      );
      continue;
    }
    const gone = clamp((time - BLOW_AT - bubble.turn * 2.3) / 1.25);
    if (gone === 1) continue;
    const rise = gone * gone * (1.6 - 0.6 * gone);
    const paint = gone > 0.12 ? paints[bubble.tint]! : copper;
    paint.setAlphaf(1 - gone ** 4);
    canvas.drawCircle(
      x + (50 + a * 120) * rise + Math.sin(gone * 5 + a * 6) * 10 * gone,
      y - (60 + b * 170) * rise,
      RADIUS * (1 - gone) ** 0.8,
      paint,
    );
  }
}

/** Fills its parent. The message sits in the top `artHeight`, and its bubbles can fly outside it. */
export function BlowingMessage({ width, artHeight }: { width: number; artHeight: number }) {
  const colors = useColors();
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const time = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || !focused) {
      time.set(COMPLETE);
      return;
    }
    time.set(
      withSequence(
        withTiming(0, { duration: 0 }),
        withRepeat(withTiming(ROUND, { duration: ROUND * 1000, easing: Easing.linear }), -1),
      ),
    );
  }, [focused, reducedMotion, time]);

  const paints = useMemo(
    () =>
      [colors.copper, colors.pale, colors.deep].map((color) => {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setStyle(PaintStyle.Fill);
        paint.setColor(Skia.Color(color));
        return paint;
      }),
    [colors],
  );

  const scale = Math.min(width / 350, (artHeight - 24) / 300);
  const picture = useDerivedValue(() =>
    createPicture((canvas) => {
      canvas.translate(width / 2, artHeight / 2 + 10 * scale);
      canvas.scale(scale, scale);
      drawMessage(canvas, paints, time.get());
    }),
  );

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Picture picture={picture} />
    </Canvas>
  );
}
