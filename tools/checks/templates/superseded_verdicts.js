// Cases of manifest_verdicts.json / result_verdicts.json that the contract
// reverses: case name -> why. check_templates.js reads it.
'use strict';

const LIMITS = 'ids are 256 code points and links 2048 characters for every reader, a song up to 24 h';

module.exports = {
  manifest: {
    'webPage https://site.com/xxxxxxxxxxxxxxx': LIMITS,
  },
  results: {
    'resolve: resolve id #12': LIMITS,
  },
};
