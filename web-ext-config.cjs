// Config for `pnpm dev` (web-ext run). Launches LibreWolf with a dedicated, persistent
// dev profile so your X login survives restarts.
const os = require('node:os');
const path = require('node:path');

module.exports = {
  sourceDir: 'dist',
  artifactsDir: 'artifacts',
  run: {
    firefox: process.env.NEO_BROWSER || '/usr/bin/librewolf',
    firefoxProfile: process.env.NEO_PROFILE || path.join(os.homedir(), '.neotwitter-dev-profile'),
    profileCreateIfMissing: true,
    keepProfileChanges: true,
    startUrl: ['https://x.com/home'],
    browserConsole: false,
    // LibreWolf wipes cookies on shutdown by default; keep the X login in the dev profile.
    pref: [
      'privacy.sanitize.sanitizeOnShutdown=false',
      'privacy.clearOnShutdown.cookies=false',
      'privacy.clearOnShutdown_v2.cookiesAndStorage=false',
      'privacy.clearOnShutdown.offlineApps=false',
    ],
  },
  build: { overwriteDest: true },
};
