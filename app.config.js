// Конфигурация приложения Kept. Номер сборки приходит из CI.
const buildNumber = parseInt(process.env.BUILD_NUMBER || '1', 10);

module.exports = {
  expo: {
    name: 'Kept',
    slug: 'kept',
    scheme: 'kept',
    version: `0.1.${buildNumber}`,
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    android: {
      package: 'app.kept.proto',
      versionCode: buildNumber,
      adaptiveIcon: {
        backgroundColor: '#F4EFE6',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      permissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.SCHEDULE_EXACT_ALARM',
      ],
    },
    plugins: [
      [
        'expo-share-intent',
        {
          androidIntentFilters: ['text/*', 'image/*', 'audio/*'],
          androidMultiIntentFilters: ['image/*'],
          disableIOS: true,
        },
      ],
      'expo-sqlite',
      'expo-secure-store',
      [
        'expo-audio',
        { microphonePermission: 'Kept записывает голосовые заметки.' },
      ],
      ['expo-notifications', { color: '#2F6B4F' }],
      '@maplibre/maplibre-react-native',
      [
        'expo-build-properties',
        { android: { usesCleartextTraffic: false } },
      ],
    ],
    extra: {
      buildNumber,
      commit: process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : 'local',
    },
  },
};
