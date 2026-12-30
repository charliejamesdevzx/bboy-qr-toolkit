import { createRequire } from 'node:module';

/** @type {typeof import('jsqr').default} */
const jsQR = createRequire(import.meta.url)('jsqr');

const PIXELS = 4;

/**
 * Paints a grid of modules and reads it with jsQR, which shares no code with the generator.
 * @param {number} side
 * @param {(x: number, y: number) => boolean} isDark
 */
function scan(side, isDark) {
  const width = side * PIXELS;
  const image = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      if (!isDark(Math.floor(x / PIXELS), Math.floor(y / PIXELS))) continue;
      image.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  const code = jsQR(image, width, width, { inversionAttempts: 'dontInvert' });
  if (!code) return undefined;
  return { text: Buffer.from(code.binaryData).toString('utf8'), version: code.version };
}

/** Reads the SVG by interpreting its path data. @param {string} svg */
export function scanSvg(svg) {
  const side = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);
  const dark = new Set();
  for (const [, x, y, width] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(width); i++) dark.add(`${Number(x) + i},${y}`);
  }
  return scan(side, (x, y) => dark.has(`${x},${y}`));
}

/**
 * Reads terminal output, where a drawn block shows the foreground color.
 * @param {string} output
 * @param {boolean} blocksAreDark
 */
export function scanTerminal(output, blocksAreDark) {
  const lines = output.trimEnd().split('\n');
  const side = lines[0]?.length ?? 0;
  return scan(side, (x, y) => {
    const char = lines[Math.floor(y / 2)]?.[x] ?? ' ';
    return (y % 2 === 0 ? '█▀' : '█▄').includes(char) === blocksAreDark;
  });
}
