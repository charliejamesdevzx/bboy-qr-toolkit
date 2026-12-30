/** @typedef {'WPA' | 'WEP' | 'nopass'} Security */

/** @param {string} text */
const escapeField = (text) => text.replace(/[\\;,:"]/g, '\\$&');

/**
 * Builds the text that phones recognize as a Wi-Fi network.
 * Error messages never include the password.
 * @param {{ ssid: string, password?: string, security?: Security, hidden?: boolean }} network
 *   `WPA` covers WPA, WPA2 and WPA3 personal networks
 */
export function wifiPayload({ ssid, password = '', security = 'WPA', hidden = false }) {
  if (typeof ssid !== 'string' || typeof password !== 'string') {
    throw new TypeError('Network name and password must be strings');
  }
  if (!['WPA', 'WEP', 'nopass'].includes(security)) {
    throw new RangeError('Security must be WPA, WEP or nopass');
  }
  const nameBytes = Buffer.byteLength(ssid);
  if (nameBytes < 1 || nameBytes > 32) throw new RangeError('Network name must be 1 to 32 bytes');
  if (/\p{Cc}/u.test(ssid + password)) {
    throw new RangeError('Network name and password cannot contain control characters');
  }
  if (security === 'nopass' && password !== '') {
    throw new RangeError('An open network (nopass) cannot have a password');
  }
  if (security === 'WEP' && password === '') throw new RangeError('Password is empty');
  if (security === 'WPA') {
    const bytes = Buffer.byteLength(password);
    if ((bytes < 8 || bytes > 63) && !/^[\da-f]{64}$/i.test(password)) {
      throw new RangeError('A WPA password must be 8 to 63 bytes, or a key of 64 hex digits');
    }
  }
  const secret = security === 'nopass' ? '' : `P:${escapeField(password)};`;
  return `WIFI:T:${security};S:${escapeField(ssid)};${secret}${hidden ? 'H:true;' : ''};`;
}

/**
 * Checks and normalizes a web address, so that a typo is caught before it is printed.
 * @param {string} text
 */
export function urlPayload(text) {
  /** @type {URL | undefined} */
  let url;
  try {
    url = new URL(text);
  } catch {
    // Reported below, without repeating the input.
  }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new RangeError('Not an http:// or https:// URL. Use the text command for other content');
  }
  return url.href;
}
