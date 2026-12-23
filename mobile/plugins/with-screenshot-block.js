const { withMainActivity } = require('expo/config-plugins');

/**
 * Turns on Android's FLAG_SECURE before anything is drawn. Screenshots, screen recordings, screen
 * sharing and the recent-apps preview then show black. It is set natively rather than from
 * JavaScript so there is no moment, at launch or after a crash, when it is off.
 */
module.exports = function withScreenshotBlock(config) {
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== 'kt') throw new Error('MainActivity is not Kotlin');
    const code = mod.modResults.contents;
    if (code.includes('FLAG_SECURE')) return mod;
    const next = code.replace(
      /override fun onCreate\(savedInstanceState: Bundle\?\) \{\n/,
      (start) =>
        `${start}    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n`,
    );
    // Fail the build rather than ship an app that can be screenshotted.
    if (next === code) throw new Error('Could not add screenshot blocking to MainActivity');
    mod.modResults.contents = next;
    return mod;
  });
};
