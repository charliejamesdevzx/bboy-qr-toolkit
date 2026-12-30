import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CAPACITY,
  contrast,
  createQr,
  toSvg,
  toTerminal,
  urlPayload,
  wifiPayload,
} from '../src/index.js';
import { scanSvg, scanTerminal } from './decode.js';

const LEVELS = /** @type {const} */ (['L', 'M', 'Q', 'H']);

test('an independent decoder reads every level and kind of text', () => {
  const texts = [
    '0',
    '0012345678',
    'HELLO WORLD $%*+-./:',
    'https://example.com/a?b=c&d=%20#e',
    'héllo wörld',
    '日本語 العربية עברית',
    '👩‍👩‍👧 😀',
    'line one\r\nline two\ttab\u0000end',
    ' leading and trailing ',
  ];
  for (const level of LEVELS) {
    for (const text of texts) {
      assert.equal(scanSvg(toSvg(createQr(text, { level })))?.text, text);
    }
  }
});

test('an independent decoder reads a range of lengths', () => {
  for (const level of LEVELS) {
    for (const unit of ['7', 'A', 'é']) {
      for (const length of [1, 2, 3, 17, 50, 120, 300, 600]) {
        const text = unit.repeat(length);
        const matrix = createQr(text, { level });
        assert.deepEqual(scanSvg(toSvg(matrix)), { text, version: matrix.version });
      }
    }
  }
});

test('capacity limits are exact and the largest codes decode', () => {
  const samples = /** @type {const} */ ([
    ['numeric', '8'],
    ['alphanumeric', 'Z'],
    ['byte', 'z'],
  ]);
  for (const level of LEVELS) {
    for (const [mode, unit] of samples) {
      const text = unit.repeat(CAPACITY[level][mode]);
      const matrix = createQr(text, { level });
      assert.equal(matrix.version, 40);
      assert.equal(matrix.mode, mode);
      assert.equal(scanSvg(toSvg(matrix))?.text, text);
      assert.throws(() => createQr(text + unit, { level }), RangeError);
    }
  }
});

test('uses the smallest version at its boundary', () => {
  // Version 1 and 2 byte capacities at level M, from ISO/IEC 18004.
  assert.equal(createQr('a'.repeat(14)).version, 1);
  assert.equal(createQr('a'.repeat(15)).version, 2);
  assert.equal(createQr('a'.repeat(26)).version, 2);
  assert.equal(createQr('a'.repeat(27)).version, 3);
});

test('size errors count bytes and suggest a fix', () => {
  assert.throws(() => createQr('é'.repeat(1200)), /needs 2400 bytes.*level M.*2331.*lower error/);
  assert.throws(() => createQr('é'.repeat(3000)), /needs 6000 bytes.*link to it instead/);
  assert.throws(() => createQr('x'.repeat(50_000_000)), /no QR code holds more than 7089/);
  assert.throws(() => createQr(''), /empty/);
  assert.throws(() => createQr('\ud800'), /surrogate/);
  assert.throws(() => createQr(/** @type {any} */ (1)), TypeError);
  assert.throws(() => createQr('a', { level: /** @type {any} */ ('toString') }), RangeError);
});

test('terminal output decodes on dark and light backgrounds', () => {
  const text = 'https://example.com/terminal';
  const matrix = createQr(text);
  assert.equal(scanTerminal(toTerminal(matrix), false)?.text, text);
  assert.equal(scanTerminal(toTerminal(matrix, { invert: true }), true)?.text, text);
  const esc = String.fromCharCode(27);
  const ansi = toTerminal(matrix, { ansi: true, invert: true });
  assert.equal(ansi.split('\n')[0]?.startsWith(`${esc}[97;40m`), true);
  const plain = ansi.replaceAll(`${esc}[97;40m`, '').replaceAll(`${esc}[0m`, '');
  assert.equal(plain, toTerminal(matrix));
});

test('SVG has the requested size, margin and colors', () => {
  const matrix = createQr('1');
  const svg = toSvg(matrix, { scale: 3, margin: 5, dark: '#036', light: '#FFFFEE' });
  assert.match(svg, /width="93" height="93" viewBox="0 0 31 31"/);
  assert.match(svg, /<rect width="31" height="31" fill="#ffffee"\/>/);
  assert.match(svg, /<path fill="#003366" d="M5 5h7v1h-7z/);
  for (const bad of [0, 101, 1.5, Number.NaN]) {
    assert.throws(() => toSvg(matrix, { scale: bad }), RangeError);
  }
  for (const bad of [-1, 101, Number.NaN]) {
    assert.throws(() => toSvg(matrix, { margin: bad }), RangeError);
    assert.throws(() => toTerminal(matrix, { margin: bad }), RangeError);
  }
});

test('SVG cannot be used for injection', () => {
  const matrix = createQr('1');
  const title = `</title><script>alert("1")</script>'&\u0000\ufffe`;
  const svg = toSvg(matrix, { title });
  assert.doesNotMatch(svg, /<script/);
  const safe = '&lt;/title&gt;&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt;&#39;&amp;';
  assert.ok(svg.includes(`<title>${safe}</title>`));
  assert.ok(svg.includes(`aria-label="${safe}"`));
  for (const dark of ['red', '#12', '#0000', '"/><script>', '#000"', 'url(#x)', '#000\n', '']) {
    assert.throws(() => toSvg(matrix, { dark }), /#rgb or #rrggbb/);
  }
});

test('contrast follows WCAG and refuses unreadable colors', () => {
  assert.equal(contrast('#000', '#fff').ratio, 21);
  // #767676 on white is the well-known 4.54:1 boundary gray.
  assert.equal(contrast('#767676', '#fff').ratio.toFixed(2), '4.54');
  assert.equal(contrast('#767676', '#fff').rating, 'good');
  assert.equal(contrast('#888888', '#fff').rating, 'low');
  assert.equal(contrast('#ffff00', '#fff').rating, 'unreadable');
  assert.equal(contrast('#fff', '#000').rating, 'unreadable');
  assert.throws(() => toSvg(createQr('1'), { dark: '#fff', light: '#000' }), /contrast/);
});

/** Reads a Wi-Fi payload back, honoring backslash escapes. @param {string} payload */
function readWifi(payload) {
  assert.ok(payload.startsWith('WIFI:'));
  /** @type {Map<string, string>} */
  const fields = new Map();
  let field = '';
  for (let i = 5; i < payload.length; i++) {
    if (payload[i] === '\\') field += payload[++i];
    else if (payload[i] !== ';') field += payload[i];
    else {
      if (field) fields.set(field.slice(0, 1), field.slice(2));
      field = '';
    }
  }
  return Object.fromEntries(fields);
}

test('Wi-Fi payloads escape special characters', () => {
  // The example from the ZXing "Barcode Contents" documentation.
  assert.equal(
    wifiPayload({ ssid: '"foo;bar\\baz"', password: 'example-pass' }),
    'WIFI:T:WPA;S:\\"foo\\;bar\\\\baz\\";P:example-pass;;',
  );
  const ssid = 'Café;T:nopass,"\\';
  const password = 'p;P:x\\\\;;",:é';
  const payload = wifiPayload({ ssid, password, hidden: true });
  assert.deepEqual(readWifi(payload), { T: 'WPA', S: ssid, P: password, H: 'true' });
  assert.equal(scanSvg(toSvg(createQr(payload)))?.text, payload);
  assert.equal(wifiPayload({ ssid: 'open', security: 'nopass' }), 'WIFI:T:nopass;S:open;;');
});

test('Wi-Fi input is validated without revealing the password', () => {
  const password = 'example-pass';
  for (const network of [
    { ssid: '', password },
    { ssid: 'é'.repeat(17), password },
    { ssid: 'a\nb', password },
    { ssid: 'a', password: 'secret7' },
    { ssid: 'a', password: 'secret'.repeat(11) },
    { ssid: 'a', password: 'secret\u0000secret' },
    { ssid: 'a', password: 'secret', security: /** @type {const} */ ('nopass') },
    { ssid: 'a', password: '', security: /** @type {const} */ ('WEP') },
    { ssid: 'a', password, security: /** @type {any} */ ('WPA;H:true') },
  ]) {
    assert.throws(
      () => wifiPayload(network),
      (error) => error instanceof RangeError && !/secret|example-pass/.test(error.message),
    );
  }
  assert.ok(wifiPayload({ ssid: 'é'.repeat(16), password: '0'.repeat(64) }));
});

test('URL payloads must be web addresses', () => {
  assert.equal(urlPayload('HTTPS://Example.com'), 'https://example.com/');
  for (const text of ['example.com', 'javascript:alert(1)', 'ftp://example.com', '']) {
    assert.throws(() => urlPayload(text), RangeError);
  }
});
