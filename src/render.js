/** @typedef {import('./index.js').Matrix} Matrix */

/** Quiet zone required by the QR standard, in modules. */
const QUIET_ZONE = 4;
/** Below this contrast ratio a code is refused. */
const MIN_CONTRAST = 3;
/** Below this contrast ratio a code is allowed but reported as low. */
const GOOD_CONTRAST = 4.5;

/** @param {string} name @param {number} value @param {number} min @param {number} max */
function assertWhole(name, value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}`);
  }
}

/** @param {string} color @returns {string} the color as #rrggbb */
function normalizeColor(color) {
  if (typeof color !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) {
    throw new RangeError('Colors must be written as #rgb or #rrggbb');
  }
  const hex = color.slice(1).toLowerCase();
  return `#${hex.length === 3 ? hex.replace(/./g, '$&$&') : hex}`;
}

/** Relative luminance as defined by WCAG 2. @param {string} color as #rrggbb */
function luminance(color) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Rates how easily a scanner can tell two colors apart, using the WCAG contrast ratio.
 * Codes whose "dark" color is the lighter one are unreadable to many scanners.
 * @param {string} dark
 * @param {string} light
 * @returns {{ ratio: number, rating: 'good' | 'low' | 'unreadable' }}
 */
export function contrast(dark, light) {
  const darkness = luminance(normalizeColor(dark));
  const lightness = luminance(normalizeColor(light));
  const ratio = (Math.max(darkness, lightness) + 0.05) / (Math.min(darkness, lightness) + 0.05);
  if (darkness >= lightness || ratio < MIN_CONTRAST) return { ratio, rating: 'unreadable' };
  return { ratio, rating: ratio < GOOD_CONTRAST ? 'low' : 'good' };
}

/** @type {Record<string, string>} */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes text for XML and drops characters that XML does not allow. @param {string} text */
const escapeXml = (text) =>
  text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"']/g, (char) => ENTITIES[char] ?? '');

/**
 * Draws a QR code as a standalone SVG document.
 * @param {Matrix} matrix
 * @param {{ scale?: number, margin?: number, dark?: string, light?: string, title?: string }} [options]
 *   scale is pixels per module, margin is the quiet zone in modules, and title is the text
 *   announced by screen readers
 */
export function toSvg(matrix, options = {}) {
  const { scale = 8, margin = QUIET_ZONE, title = 'QR code' } = options;
  assertWhole('Scale', scale, 1, 100);
  assertWhole('Margin', margin, 0, 100);
  const dark = normalizeColor(options.dark ?? '#000000');
  const light = normalizeColor(options.light ?? '#ffffff');
  const { ratio, rating } = contrast(dark, light);
  if (rating === 'unreadable') {
    throw new RangeError(
      `Scanners need a dark color on a clearly lighter one: contrast is ${ratio.toFixed(1)}:1, minimum ${MIN_CONTRAST}:1`,
    );
  }
  /** @type {string[]} */
  const path = [];
  matrix.modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x++;
      const width = x - start + 1;
      path.push(`M${start + margin} ${y + margin}h${width}v1h-${width}z`);
    }
  });
  const side = matrix.size + 2 * margin;
  const label = escapeXml(title);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side * scale}" height="${side * scale}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" role="img" aria-label="${label}">`,
    `<title>${label}</title>`,
    `<rect width="${side}" height="${side}" fill="${light}"/>`,
    `<path fill="${dark}" d="${path.join('')}"/>`,
    '</svg>',
    '',
  ].join('\n');
}

/**
 * Draws a QR code with half-block characters, two modules per character.
 * @param {Matrix} matrix
 * @param {{ margin?: number, ansi?: boolean, invert?: boolean }} [options]
 *   ansi sets black and white explicitly, so the terminal theme does not matter. Without it the
 *   blocks are the light modules, which suits a dark background; invert suits a light one.
 */
export function toTerminal(matrix, { margin = QUIET_ZONE, ansi = false, invert = false } = {}) {
  assertWhole('Margin', margin, 0, 100);
  const filled = !ansi && invert;
  /** @param {number} y @param {number} x whether a block is drawn at this position */
  const drawn = (y, x) => (matrix.modules[y]?.[x] ?? false) === filled;
  /** @type {string[]} */
  const lines = [];
  const end = matrix.size + margin;
  for (let y = -margin; y < end; y += 2) {
    let line = '';
    for (let x = -margin; x < end; x++) {
      const top = drawn(y, x);
      // The side is odd, so the last line has no lower half.
      const bottom = y + 1 < end && drawn(y + 1, x);
      line += top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ';
    }
    lines.push(ansi ? `\u001b[97;40m${line}\u001b[0m` : line);
  }
  return `${lines.join('\n')}\n`;
}
