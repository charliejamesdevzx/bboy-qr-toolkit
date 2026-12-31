#!/usr/bin/env node
import { isUtf8 } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { contrast, createQr, toSvg, toTerminal, urlPayload, wifiPayload } from '../src/index.js';

const HELP = `Usage: bboy-qr-toolkit <command> [options]

  text [text]            Encode text (standard input when no text is given)
  url [url]              Encode an http or https address, after checking it
  wifi --ssid <name>     Encode a Wi-Fi network. The password is read from a
                         hidden prompt or standard input, never from an option

  -o, --output <file>    Write to a file (SVG unless --format says otherwise)
  --force                Replace the output file if it exists
  --format <svg|terminal>  Output type (default terminal without -o)
  --level <L|M|Q|H>      Error correction, lowest to highest (default M)
  --margin <0-100>       Quiet zone in modules (default 4)

SVG:
  --scale <1-100>        Pixels per module (default 8)
  --dark <#rrggbb>       Module color (default #000000)
  --light <#rrggbb>      Background color (default #ffffff)
  --title <text>         Accessible title (default "QR code")

Terminal:
  --invert               Swap colors for a light background, in uncolored output

Wi-Fi:
  --security <WPA|WEP|nopass>  Default WPA, which includes WPA2 and WPA3
  --hidden               The network does not broadcast its name

  -h, --help             Show this help

Exit codes: 0 success, 1 content cannot be encoded, 2 usage or file error`;

/** @param {string} message @param {number} code */
function stop(message, code) {
  console.error(message);
  process.exitCode = code;
}

function readInput() {
  const bytes = readFileSync(0);
  // Decoding would replace invalid bytes, and the code would then hold a different password.
  if (!isUtf8(bytes)) throw new Error('Standard input is not valid UTF-8');
  return bytes.toString('utf8').replace(/\r?\n$/, '');
}

/** Asks for the password without showing it. @returns {Promise<string>} */
function promptPassword() {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: silent, terminal: true });
  process.stderr.write('Wi-Fi password (hidden): ');
  return new Promise((resolve, reject) => {
    reader.on('close', () => {
      process.stderr.write('\n');
      reject(new Error('Cancelled'));
    });
    reader.question('', (answer) => {
      resolve(answer);
      reader.close();
    });
  });
}

/** @template T @param {() => T} action @returns {T | undefined} */
function encodeOrReport(action) {
  try {
    return action();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    stop(`Error: ${error.message}`, 1);
    return undefined;
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      force: { type: 'boolean', default: false },
      format: { type: 'string' },
      level: { type: 'string', default: 'M' },
      margin: { type: 'string', default: '4' },
      scale: { type: 'string', default: '8' },
      dark: { type: 'string', default: '#000000' },
      light: { type: 'string', default: '#ffffff' },
      title: { type: 'string' },
      invert: { type: 'boolean', default: false },
      ssid: { type: 'string' },
      security: { type: 'string', default: 'WPA' },
      hidden: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) return console.log(HELP);
  const [command, argument, ...extra] = positionals;
  const format = values.format ?? (values.output === undefined ? 'terminal' : 'svg');
  if (
    !command ||
    !['text', 'url', 'wifi'].includes(command) ||
    extra.length > 0 ||
    !['svg', 'terminal'].includes(format)
  ) {
    return stop(HELP, 2);
  }
  if (command === 'wifi' && argument !== undefined) {
    return stop('Error: wifi takes no argument. Type the password at the prompt or pipe it in', 2);
  }
  if (command === 'wifi' && values.ssid === undefined) return stop('Error: --ssid is required', 2);
  if (!['L', 'M', 'Q', 'H'].includes(values.level)) {
    return stop('Error: Level must be L, M, Q or H', 2);
  }
  const level = /** @type {import('../src/index.js').Level} */ (values.level);
  const margin = Number(values.margin || Number.NaN);

  // Render a tiny code first so that a bad option is reported before a password is asked for.
  /** @param {import('../src/index.js').Matrix} matrix */
  const render = (matrix) =>
    format === 'svg'
      ? toSvg(matrix, {
          scale: Number(values.scale),
          margin,
          dark: values.dark,
          light: values.light,
          title: values.title,
        })
      : toTerminal(matrix, {
          margin,
          invert: values.invert,
          ansi: values.output === undefined && process.stdout.isTTY && !process.env.NO_COLOR,
        });
  render(createQr('1'));

  /** @type {string} */
  let input;
  if (command !== 'wifi') input = argument ?? readInput();
  else if (values.security === 'nopass') input = '';
  else input = process.stdin.isTTY ? await promptPassword() : readInput();

  const matrix = encodeOrReport(() => {
    if (command === 'text') return createQr(input, { level });
    if (command === 'url') return createQr(urlPayload(input), { level });
    const security = /** @type {import('../src/payload.js').Security} */ (values.security);
    const { ssid = '', hidden } = values;
    return createQr(wifiPayload({ ssid, password: input, security, hidden }), { level });
  });
  if (!matrix) return;

  if (margin < 4) console.error('Warning: a margin below 4 modules can prevent scanning');
  if (format === 'svg') {
    const { ratio, rating } = contrast(values.dark, values.light);
    if (rating === 'low') {
      console.error(`Warning: contrast is only ${ratio.toFixed(1)}:1, so some scanners may fail`);
    }
  }
  const result = render(matrix);
  if (values.output === undefined) {
    process.stdout.write(result);
    return;
  }
  try {
    // "wx" fails if anything exists at the path, with no gap between the check and the write.
    writeFileSync(values.output, result, { flag: values.force ? 'w' : 'wx' });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
    return stop(`Error: ${values.output} already exists. Use --force to replace it`, 2);
  }
}

// A reader such as head may close the pipe early.
process.stdout.on('error', (error) => {
  if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EPIPE') throw error;
});

main().catch((error) => {
  stop(`Error: ${error instanceof Error ? error.message : String(error)}`, 2);
});
