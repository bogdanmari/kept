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
        backgroundColor: '#2F6B4F',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      permissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.SCHEDULE_EXACT_ALARM',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.CAMERA',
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
        'expo-location',
        { locationWhenInUsePermission: 'Kept ищет места рядом с тобой и показывает тебя на карте.' },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Kept сохраняет фото и скриншоты, которые ты выбираешь.',
          cameraPermission: 'Kept фотографирует то, что ты хочешь запомнить.',
        },
      ],
      './plugins/withProcessText',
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
