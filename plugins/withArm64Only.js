// Build Android for arm64-v8a only (every phone from ~2017 on). The default also ships
// armeabi-v7a, x86 and x86_64 copies of every native library, which tripled the APK size.
// Kept as a config plugin because `expo prebuild` regenerates android/gradle.properties.
const { withGradleProperties } = require('expo/config-plugins');

module.exports = function withArm64Only(config) {
  return withGradleProperties(config, (cfg) => {
    const key = 'reactNativeArchitectures';
    cfg.modResults = cfg.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    cfg.modResults.push({ type: 'property', key, value: 'arm64-v8a' });
    return cfg;
  });
};
