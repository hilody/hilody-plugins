// The limits the app puts on a plugin's fetch, shared by the check harnesses.
const { localAddress, localHost, networkUrl } = require('../../skills/hilody-plugin/scripts/check.js');

const MAX_SENDS = 10;

/** An error as the app's fetch throws it. */
function appError(name, message) {
  return Object.assign(new Error(message), { name });
}

// Only the live curl transport supplies a resolver. Return a checked
// address to pin so a second DNS lookup cannot change the destination.
function checkUrl(url, resolve) {
  const u = networkUrl(url);
  if (u && u.protocol === 'https:') return;
  if (u) {
    if (typeof resolve !== 'function' && localHost(u.hostname)) return;
    const address = u.hostname.replace(/^\[|\]$/g, '');
    const ip = require('net').isIP(address);
    if (ip && localAddress(address)) return;
    if (!ip && typeof resolve === 'function') {
      const local = resolve(u.hostname).find(localAddress);
      if (local) return local;
    }
  }
  throw appError('BlockedHostError', 'expected http on a local address or https, without user info');
}

module.exports = { MAX_SENDS, appError, checkUrl };
