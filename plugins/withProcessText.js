// Пункт «Kept» в системном меню выделения текста (Android ACTION_PROCESS_TEXT).
// Выделенный текст превращается в обычный «Поделиться» (ACTION_SEND), который уже умеет принимать expo-share-intent.
const { withAndroidManifest, withMainActivity } = require('@expo/config-plugins');

function withManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    const main = app.activity.find((a) => a.$['android:name'] === '.MainActivity');
    main['intent-filter'] = main['intent-filter'] || [];
    const exists = main['intent-filter'].some((f) => (f.action || []).some((a) => a.$['android:name'] === 'android.intent.action.PROCESS_TEXT'));
    if (!exists) {
      main['intent-filter'].push({
        $: { 'android:label': 'Kept' },
        action: [{ $: { 'android:name': 'android.intent.action.PROCESS_TEXT' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/plain' } }],
      });
    }
    return cfg;
  });
}

const HELPER = `
  private fun keptConvertProcessText(intent: android.content.Intent?) {
    if (intent?.action == android.content.Intent.ACTION_PROCESS_TEXT) {
      val text = intent.getCharSequenceExtra(android.content.Intent.EXTRA_PROCESS_TEXT)?.toString() ?: ""
      intent.action = android.content.Intent.ACTION_SEND
      intent.type = "text/plain"
      intent.putExtra(android.content.Intent.EXTRA_TEXT, text)
    }
  }

  override fun onNewIntent(intent: android.content.Intent) {
    keptConvertProcessText(intent)
    super.onNewIntent(intent)
  }
`;

function withActivity(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (!src.includes('keptConvertProcessText')) {
      src = src.replace(/super\.onCreate\((null|savedInstanceState)\)/, (m) => `keptConvertProcessText(intent)\n    ${m}`);
      src = src.replace(/class MainActivity : ReactActivity\(\) \{/, (m) => `${m}\n${HELPER}`);
    }
    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withProcessText(config) {
  return withActivity(withManifest(config));
};
