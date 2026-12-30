import qrcode from 'qrcode-generator';

export { urlPayload, wifiPayload } from './payload.js';
export { contrast, toSvg, toTerminal } from './render.js';

/**
 * @typedef {'L' | 'M' | 'Q' | 'H'} Level
 * @typedef {'numeric' | 'alphanumeric' | 'byte'} Mode
 * @typedef {{ size: number, version: number, level: Level, mode: Mode, modules: boolean[][] }} Matrix
 *   `modules[row][column]` is true for a dark module. The quiet zone is not included.
 */

/**
 * The most a version 40 symbol holds, from ISO/IEC 18004: digits, alphanumeric characters, bytes.
 * @type {Readonly<Record<Level, Readonly<Record<Mode, number>>>>}
 */
export const CAPACITY = Object.freeze({
  L: Object.freeze({ numeric: 7089, alphanumeric: 4296, byte: 2953 }),
  M: Object.freeze({ numeric: 5596, alphanumeric: 3391, byte: 2331 }),
  Q: Object.freeze({ numeric: 3993, alphanumeric: 2420, byte: 1663 }),
  H: Object.freeze({ numeric: 3057, alphanumeric: 1852, byte: 1273 }),
});

const LIBRARY_MODE = /** @type {const} */ ({
  numeric: 'Numeric',
  alphanumeric: 'Alphanumeric',
  byte: 'Byte',
});

/** @param {string} text @returns {Mode} the most compact mode that can hold the text */
function modeFor(text) {
  if (/^\d+$/.test(text)) return 'numeric';
  return /^[\dA-Z $%*+\-./:]+$/.test(text) ? 'alphanumeric' : 'byte';
}

/**
 * Creates a QR code. Text is stored as UTF-8 unless it fits a more compact mode.
 * @param {string} text
 * @param {{ level?: Level }} [options] error correction level (default M)
 * @returns {Matrix}
 */
export function createQr(text, { level = 'M' } = {}) {
  if (typeof text !== 'string') throw new TypeError('Text must be a string');
  if (!Object.hasOwn(CAPACITY, level)) throw new RangeError('Level must be L, M, Q or H');
  if (text === '') throw new RangeError('Text is empty');
  // Checked first so that a huge input is never copied or scanned.
  const most = CAPACITY.L.numeric;
  if (text.length > most) {
    throw new RangeError(`Text has ${text.length} characters; no QR code holds more than ${most}`);
  }
  if (/\p{Surrogate}/u.test(text)) throw new RangeError('Text contains an unpaired surrogate');

  const mode = modeFor(text);
  const data = mode === 'byte' ? Buffer.from(text, 'utf8').toString('latin1') : text;
  const limit = CAPACITY[level][mode];
  if (data.length > limit) {
    const unit = mode === 'byte' ? 'bytes' : 'characters';
    const hint =
      data.length <= CAPACITY.L[mode]
        ? 'Use a lower error correction level or shorten the text'
        : 'Shorten the text, or encode a link to it instead';
    throw new RangeError(
      `Text needs ${data.length} ${unit}, but level ${level} holds at most ${limit}. ${hint}`,
    );
  }
  // Version 0 picks the smallest size. In Byte mode the library keeps the low byte of each
  // character, so the Latin-1 string above passes the UTF-8 bytes through unchanged.
  const qr = qrcode(0, level);
  qr.addData(data, LIBRARY_MODE[mode]);
  qr.make();
  const size = qr.getModuleCount();
  const modules = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => qr.isDark(row, column)),
  );
  return { size, version: (size - 17) / 4, level, mode, modules };
}
