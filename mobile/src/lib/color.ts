// Colours are "#RRGGBB" in capitals everywhere.

export type Hsv = { h: number; s: number; v: number };

type Rgb = [number, number, number];

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;

const toHex = (parts: readonly number[]) =>
  `#${parts
    .map((p) =>
      Math.round(p * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();

/** Reads "#e08a62", "E08A62" or "#f80". Returns null for anything else. */
export function parseHex(text: string): string | null {
  const digits = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(digits)) return `#${digits.toUpperCase()}`;
  if (/^[0-9a-f]{3}$/i.test(digits)) return `#${digits.replace(/./g, '$&$&').toUpperCase()}`;
  return null;
}

/** `h` is from 0 to 360, `s` and `v` from 0 to 1. */
export function hsvToHex({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return toHex([part(5), part(3), part(1)]);
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = rgb(hex);
  const v = Math.max(r, g, b);
  const range = v - Math.min(r, g, b);
  let h = 0;
  if (range > 0) {
    if (v === r) h = ((g - b) / range + 6) % 6;
    else if (v === g) h = (b - r) / range + 2;
    else h = (r - g) / range + 4;
  }
  return { h: h * 60, s: v === 0 ? 0 : range / v, v };
}

/** `amount` 0 gives `from`, 1 gives `to`. */
export function mix(from: string, to: string, amount: number): string {
  const end = rgb(to);
  return toHex(rgb(from).map((p, i) => p + (end[i]! - p) * amount));
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((p) => (p <= 0.03928 ? p / 12.92 : ((p + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** From 1 to 21. Text needs at least 4.5 to be easy to read, and shapes at least 3. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

/** Moves `color` towards `towards`, only as far as needed to stand out from `against`. */
export function standOut(color: string, against: string, towards: string, least: number): string {
  for (let amount = 0; amount < 1; amount += 0.04) {
    const next = mix(color, towards, amount);
    if (contrast(next, against) >= least) return next;
  }
  return towards;
}
