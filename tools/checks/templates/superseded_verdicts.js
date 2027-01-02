// Cases of manifest_verdicts.json / result_verdicts.json that the contract
// reverses: case name -> why. check_templates.js reads it.
'use strict';

const LIMITS = 'ids are 256 code points and links 2048 characters for every reader, a song up to 24 h';
const HOSTS = '"metadata.hosts" is gone: an unknown field is ignored';
const CONFIG = 'a song info plugin may have settings';

const each = (why, names) => Object.fromEntries(names.map((name) => [name, why]));

module.exports = {
  manifest: {
    ...each(HOSTS, [
      'host * 1', 'host *.a.com 7', 'host -a.com 6', 'host 127.0.0.0x1 11', 'host 127.0.0.1 9', 'host a.*.com 7',
      'host a..com 6', 'host a.com/x 7', 'host a.com:1 7', 'host a.example 9', 'host a.local 7', 'host a.test 6',
      'host a_b.com 7', 'host http://a.com 12', 'host localhost 9', 'host xxxxxxxxxxxxxxxxxxxx 68',
      'hosts 21 with repeats', 'hosts not an array', 'hosts x21', 'metadata wildcard', 'streaming host *.*.a.com',
      'streaming host *.co.uk', 'streaming host *.com', 'streaming host *.github.io', 'streaming host *.x.github.io',
      'wildcards x11',
    ]),
    'metadata config': CONFIG,
    'webPage https://site.com/xxxxxxxxxxxxxxx': LIMITS,
  },
  results: {
    'resolve: resolve id #12': LIMITS,
    'home: home page object': 'home answers with tabs only',
  },
};
