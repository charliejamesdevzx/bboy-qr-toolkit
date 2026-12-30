# bboy-qr-toolkit

Generate QR codes as SVG or terminal text from the command line or JavaScript. Everything runs locally, so nothing you encode is sent to an online service. The only runtime dependency is [qrcode-generator](https://www.npmjs.com/package/qrcode-generator).

## Install

Requires Node.js 22 or later.

```bash
npm install --global github:charliejamesdevzx/bboy-qr-toolkit#v1.0.0
```

## Command line

```console
$ bboy-qr-toolkit text hi
█████████████████████████████
█████████████████████████████
████ ▄▄▄▄▄ ██  ▄ █ ▄▄▄▄▄ ████
████ █   █ █  █▄ █ █   █ ████
████ █▄▄▄█ █ ▀█▄ █ █▄▄▄█ ████
████▄▄▄▄▄▄▄█ █ ▀ █▄▄▄▄▄▄▄████
████▄▀  ▄ ▄▀██▀█ █▄ ▄▄▄█▀████
████▀▀ ▄▀█▄▄█ █▄█▄█▀ ▄ ▄█████
████▄▄▄█▄█▄█▀██ ▀ ▀█▄▀▄█ ████
████ ▄▄▄▄▄ █▀▀ ▀ ▀ ▄█▀█▄▀████
████ █   █ █ ▀▀█ ██ ██ ██████
████ █▄▄▄█ █▄▀▀▄█▄█▀ ▄ ██████
████▄▄▄▄▄▄▄█▄█▄▄█▄██▄▄▄▄█████
█████████████████████████████
▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
```

```bash
bboy-qr-toolkit url https://example.com -o link.svg
bboy-qr-toolkit text "Table 12" -o table.svg --level H --scale 12 --dark '#003366'
bboy-qr-toolkit text --format svg < note.txt > note.svg
bboy-qr-toolkit wifi --ssid Guest -o wifi.svg
```

`-o` never replaces an existing file unless you add `--force`. Run `bboy-qr-toolkit --help` for every option.

`wifi` asks for the password in a hidden prompt, or reads it from standard input when that is not a terminal. There is no password option, because arguments are visible to other processes and saved in shell history. The finished code contains the password in readable form, so treat the image like the password itself.

Terminal output sets black and white explicitly when it goes to a terminal. Uncolored output, used for files, pipes and when `NO_COLOR` is set, assumes a dark background; add `--invert` for a light one.

Exit codes are `0` for success, `1` when the content cannot be encoded, and `2` for a usage or file error.

## Library

```js
import { contrast, createQr, toSvg, toTerminal, urlPayload, wifiPayload } from 'bboy-qr-toolkit';

const code = createQr(urlPayload('https://example.com'), { level: 'Q' });
toSvg(code, { scale: 8, margin: 4, dark: '#003366', light: '#ffffff', title: 'Example site' });
toTerminal(code, { ansi: true });

wifiPayload({ ssid: 'Cafe; upstairs', password: 'example-pass' });
// 'WIFI:T:WPA;S:Cafe\\; upstairs;P:example-pass;;'
contrast('#888888', '#ffffff').rating; // 'low'
```

`createQr` also returns the raw `modules` grid, so you can draw the code yourself.

## Limits and security

- The most a code can hold depends on the error correction level. These are the limits for the largest size, but codes that full are hard to scan from paper or a screen:

  | Level | Digits | Alphanumeric | UTF-8 bytes |
  | ----- | ------ | ------------ | ----------- |
  | L     | 7089   | 4296         | 2953        |
  | M     | 5596   | 3391         | 2331        |
  | Q     | 3993   | 2420         | 1663        |
  | H     | 3057   | 1852         | 1273        |

  Alphanumeric means digits, capital A to Z, space and `$%*+-./:`.
- Colors must be `#rgb` or `#rrggbb`. A contrast ratio below 3:1, or a dark color lighter than the background, is an error. Below 4.5:1 the command line prints a warning, as it does for a margin under 4.
- Text is stored as UTF-8 without a marker saying so. Common readers detect this, but some older ones may show accented letters incorrectly.
- Wi-Fi codes follow the widely used `WIFI:` convention, which is not a formal standard. Some readers treat a network name or password made only of hexadecimal digits as raw bytes. Enterprise networks are not supported.
- `url` accepts only `http` and `https` and checks the form of the address, not whether it exists or is safe.
- The tests read generated codes back with a separate decoder, jsQR. Still, try a code with a real phone before printing it.

See [SECURITY.md](SECURITY.md) to report a vulnerability and [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

QR Code is a registered trademark of DENSO WAVE INCORPORATED.

## License

[MIT](LICENSE)
