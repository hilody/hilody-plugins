// The limits the app puts on a plugin's fetch, shared by the check harnesses.
const { hostAllowed, publicHostProblem, urlFits } = require('../../skills/hilody-plugin/scripts/check.js');

const MAX_SENDS = 10;

/** An error as the app's fetch throws it. */
function appError(name, message) {
  return Object.assign(new Error(message), { name });
}

/**
 * Throws unless the app would send [url]: https, a public name, and either a
 * host in metadata.hosts without a port or the host of a saved `url` setting.
 */
function checkUrl(url, manifest, config, httpHosts = []) {
  const hosts = manifest.metadata.hosts || [];
  const saved = Object.entries(manifest.config || {})
    .filter(([, field]) => field.format === 'url')
    .flatMap(([key]) => [].concat(config[key] || []))
    .filter((value) => typeof value === 'string' && urlFits(value))
    .map((value) => new URL(value));
  const u = new URL(url);
  const name = u.hostname;
  if (u.protocol === 'http:' && httpHosts.includes(name)) return;
  const userUrl = saved.some((s) => s.hostname === name && (s.port || '443') === (u.port || '443'));
  const ip = /^\[|^\d+\.\d+\.\d+\.\d+$/.test(name);
  if (u.protocol !== 'https:' || u.username || u.password || ip || !name.includes('.')
    || publicHostProblem(name) === 'local name' || !(userUrl || (!u.port && hostAllowed(name, hosts)))) {
    throw appError('BlockedHostError', `host is not allowed: ${u.protocol}//${u.host}`);
  }
}

module.exports = { MAX_SENDS, appError, checkUrl };
