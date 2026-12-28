// Runtime fingerprint for EAS Update: which changes need a new APK build.
// npm scripts do not change native code, so editing them must not cut installed apps off from updates.
// Keep the default skips and add the npm scripts to them.
/** @type {import('expo/fingerprint').Config} */
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require('expo/fingerprint');

module.exports = {
  sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll,
};
