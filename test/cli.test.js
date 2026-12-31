import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { scanSvg, scanTerminal } from './decode.js';

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'bboy-qr-'));
after(() => rmSync(directory, { recursive: true }));

/** @param {string[]} args @param {string | Buffer} [input] */
const run = (args, input = '') =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8', timeout: 10_000 });

test('writes terminal output by default and SVG on request', () => {
  assert.equal(scanTerminal(run(['text', 'hello']).stdout, false)?.text, 'hello');
  assert.equal(scanTerminal(run(['text', '--invert'], 'hello\n').stdout, true)?.text, 'hello');
  const svg = run(['url', '--format', 'svg', '--level', 'H', 'https://example.com']).stdout;
  assert.equal(scanSvg(svg)?.text, 'https://example.com/');
});

test('reads a Wi-Fi password from standard input only', () => {
  const args = ['wifi', '--ssid', 'Home;Net', '--format', 'svg'];
  const result = run(args, 'example;pass\n');
  assert.equal(scanSvg(result.stdout)?.text, 'WIFI:T:WPA;S:Home\\;Net;P:example\\;pass;;');
  assert.doesNotMatch(result.stdout + result.stderr, /example/);
  for (const attempt of [['--password=example-pass'], ['example-pass']]) {
    const refused = run([...args, ...attempt]);
    assert.equal(refused.status, 2);
    assert.doesNotMatch(refused.stdout + refused.stderr, /example-pass/);
  }
  assert.equal(run(args, 'short\n').status, 1);
  assert.equal(run(['wifi', '--ssid', 'Cafe', '--security', 'nopass']).status, 0);
});

test('does not replace a file without --force', () => {
  const file = join(directory, 'code.svg');
  writeFileSync(file, 'original');
  const refused = run(['text', 'hello', '-o', file]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /already exists/);
  assert.equal(readFileSync(file, 'utf8'), 'original');
  assert.equal(run(['text', 'hello', '-o', file, '--force']).status, 0);
  assert.equal(scanSvg(readFileSync(file, 'utf8'))?.text, 'hello');
});

test('warns about settings that hinder scanning', () => {
  assert.equal(run(['text', 'a']).stderr, '');
  assert.match(run(['text', 'a', '--margin', '1']).stderr, /margin below 4/);
  const low = run(['text', 'a', '--format', 'svg', '--dark', '#888888']);
  assert.equal(low.status, 0);
  assert.match(low.stderr, /contrast is only 3\.5:1/);
  assert.equal(run(['text', 'a', '--format', 'svg', '--dark', '#ffffff']).status, 2);
});

test('uses distinct exit codes', () => {
  assert.equal(run(['--help']).status, 0);
  assert.equal(run(['text'], 'x'.repeat(3000)).status, 1);
  assert.equal(run(['text']).status, 1);
  assert.equal(run(['url', 'nope']).status, 1);
  assert.equal(run([]).status, 2);
  assert.equal(run(['text', 'a', 'b']).status, 2);
  assert.equal(run(['wifi']).status, 2);
  assert.equal(run(['text', 'a', '--level', 'X']).status, 2);
  assert.equal(run(['text', 'a', '--margin', '']).status, 2);
  assert.equal(run(['text', 'a', '--format', 'png']).status, 2);
  assert.equal(run(['text', 'a', '-o', join(directory, 'missing', 'x.svg')]).status, 2);
});

test('refuses standard input that is not UTF-8 instead of encoding other text', () => {
  const password = Buffer.from('p\xe9ssword', 'latin1');
  for (const args of [['wifi', '--ssid', 'Home'], ['text'], ['url']]) {
    const result = run(args, password);
    assert.equal(result.status, 2, args[0]);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /not valid UTF-8/);
    assert.doesNotMatch(result.stderr, /ssword/);
  }
  assert.equal(scanSvg(run(['text', '--format', 'svg'], 'pé\n').stdout)?.text, 'pé');
});

test('a reader that closes the pipe early is not a failure', async () => {
  // A dense code makes the SVG larger than a pipe holds, so it is still being written.
  const child = spawn(process.execPath, [CLI, 'text', '--format', 'svg'], { timeout: 10_000 });
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', (text) => {
    errors += text;
  });
  child.stdout.once('data', () => child.stdout.destroy());
  child.stdin.end('a1B'.repeat(700));
  const [code] = await once(child, 'close');
  assert.equal(errors, '');
  assert.equal(code, 0);
});
