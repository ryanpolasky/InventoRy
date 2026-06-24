// Extract the dominant accent color from a card's artwork (via node-vibrant) so
// each grid tile's hover outline/glow matches the card itself instead of the
// grade color. Uses the most-covering swatch, so a white card reads white and a
// blue card reads blue. Returns null only when the art can't be read
// (cross-origin), in which case the caller keeps the grade accent.

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

// Returns the card's dominant color as a visibility-adjusted hex accent, or null
// only if the image can't be read. node-vibrant is dynamically imported so it
// stays out of the main bundle and never runs during SSR.
export async function dominantColor(img: HTMLImageElement): Promise<string | null> {
  try {
    const { Vibrant } = await import("node-vibrant/browser");
    const palette = await Vibrant.from(img).getPalette();

    const swatches = Object.values(palette).filter(
      (s): s is NonNullable<typeof s> => s != null,
    );
    if (swatches.length === 0) return null;

    // the card's actual dominant color is the swatch covering the most pixels.
    // this is "the card color" we want: white for a white card, blue for a blue
    // card. we deliberately do NOT skip light/greyscale swatches, so a white
    // card reads white instead of falling back to the grade color (and a small
    // bright logo never beats the dominant field).
    let best = swatches[0];
    for (const sw of swatches) {
      if (sw.population > best.population) best = sw;
    }

    // keep the real hue + saturation; only lift/cap lightness so the accent
    // stays visible against the dark grid (dark colors) without blowing out to a
    // harsh pure white (very light colors).
    const [h, s, l] = best.hsl; // 0..1
    const vl = Math.min(0.85, Math.max(0.5, l));
    return hslToHex(h * 360, s, vl);
  } catch {
    return null; // cross-origin taint, decode failure, etc.
  }
}
